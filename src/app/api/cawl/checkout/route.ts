import { NextRequest, NextResponse } from "next/server";
import { referenceCommandeBureauSansEncaissement } from "@/lib/assistant-bureau-isolation";
import { cawlSdk, CAWL_PSPID } from "@/lib/cawl";
import { adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { verifyAuth, isAdminToken } from "@/lib/api-auth";
import { auditPaymentPricing, logPricingAudit, evaluatePaymentEnforcement } from "@/lib/server-pricing";
import { bloquerSiReservationsFermees } from "@/lib/reservations-ouvertes";
import { echeancesAnterieuresDues, estEcheanceDeSerie, messageReglerDabord } from "@/lib/echeances-ordre";

export async function POST(req: NextRequest) {
  // 🔒 Auth obligatoire
  // `allowService` : la confirmation de stage différée (cron, file d'envoi)
  // crée le lien d'acompte sans session admin — cf. lib/api-auth.
  const auth = await verifyAuth(req, { allowService: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const {
      items, familyId, familyEmail, familyName,
      depositPercent: depositPercentDemande, paymentId, stageDate, totalTTC, adminInitiated, lienPaiement,
    } = body;
    // Réassignés plus bas si le serveur ramène le montant à l'acompte dû.
    let depositPercent: number = Number(depositPercentDemande) || 0;

    if (!items || items.length === 0) {
      return NextResponse.json({ error: "Panier vide" }, { status: 400 });
    }

    // Ce namespace est réservé au pilote sans encaissement. Aucun appel au PSP
    // et aucun audit de paiement ne doivent partir pour une telle référence.
    if (referenceCommandeBureauSansEncaissement(paymentId)) {
      return NextResponse.json({ error: "Règlement indisponible pour cette commande. Contacte le club.", code: "BUREAU_SANS_ENCAISSEMENT" }, { status: 409 });
    }

    // Verrou d'avant-ouverture. Exception : régler un solde déjà dû
    // (paymentId présent) reste possible, sans quoi une famille ayant versé
    // un acompte n'aurait plus aucun moyen de payer le reste.
    const verrou = await bloquerSiReservationsFermees(auth, { autoriser: !!paymentId });
    if (verrou) return verrou;

    if (!CAWL_PSPID) {
      return NextResponse.json({ error: "CAWL non configuré (CAWL_PSPID manquant)" }, { status: 500 });
    }

    // Calcul du montant total en centimes
    // Si totalTTC est fourni, c'est le montant exact à facturer (y compris pour les acomptes)
    // depositPercent sert uniquement pour le libellé et le suivi, pas pour recalculer le montant
    let isDeposit = depositPercent > 0 && depositPercent < 100;

    let totalCents: number;
    if (totalTTC && totalTTC > 0) {
      // Montant fourni directement — c'est le montant final (acompte ou total)
      totalCents = Math.round(totalTTC * 100);
    } else {
      // Calculer depuis les items
      const multiplier = isDeposit ? depositPercent / 100 : 1;
      totalCents = items.reduce((sum: number, item: any) => {
        const cents = item.priceInCents
          ? Math.round(item.priceInCents * multiplier)
          : item.priceTTC
            ? Math.round(item.priceTTC * 100 * multiplier)
            : item.priceHT
              ? Math.round(item.priceHT * 100 * 1.2 * multiplier)
              : 0;
        return sum + cents * (item.quantity || 1);
      }, 0);
    }

    if (totalCents <= 0) {
      return NextResponse.json({ error: "Montant invalide" }, { status: 400 });
    }

    // ── Acompte de stage : garde-fou SERVEUR ───────────────────────────────
    // Le panier pose `acompteAmount` sur la commande et ne réclame que
    // l'acompte. Mais plusieurs écrans savent relancer un paiement (reste à
    // régler de l'espace famille, liens, anciens onglets…) et chacun, tour à
    // tour, a renvoyé la famille payer la TOTALITÉ. Corriger écran par écran
    // ne tient pas : ici, quel que soit l'appelant, tant que rien n'est
    // encaissé et que l'acompte ne couvre pas tout, une famille ne peut payer
    // QUE l'acompte. Seul l'admin (lien de paiement) garde la main sur le
    // montant.
    if (paymentId && !isAdminToken(auth)) {
      try {
        const pSnap = await adminDb.collection("payments").doc(String(paymentId)).get();
        const p = pSnap.exists ? (pSnap.data() as any) : null;
        const acompte = p && typeof p.acompteAmount === "number" ? Math.round(p.acompteAmount * 100) : 0;
        const dejaPaye = p ? Math.round((p.paidAmount || 0) * 100) : 0;
        const totalCommande = p ? Math.round((p.totalTTC || 0) * 100) : 0;
        if (acompte > 0 && dejaPaye < 1 && totalCommande > acompte + 1 && totalCents > acompte + 1) {
          console.warn(
            `[checkout] montant ramené à l'acompte — commande ${paymentId} : ${totalCents / 100}€ demandés, acompte ${acompte / 100}€`,
          );
          totalCents = acompte;
          depositPercent = Math.min(99, Math.max(1, Math.round((acompte / totalCommande) * 100)));
          isDeposit = true;
        }
      } catch (e) {
        console.error("[checkout] lecture de la commande impossible, montant demandé conservé", paymentId, e);
      }
    }

    // ── Échéancier : l'échéance la plus ancienne d'abord ─────────────────
    // GAGNARD (11/2026) : la famille réglait depuis son espace la première
    // carte affichée, la 10/10, et la 1/10 restait due. L'espace famille trie
    // et bloque désormais ; ici, le même refus côté serveur, quel que soit
    // l'écran qui demande le paiement. L'admin (lien de paiement) garde la main.
    if (paymentId && !isAdminToken(auth)) {
      try {
        const pSnap = await adminDb.collection("payments").doc(String(paymentId)).get();
        const cmd = pSnap.exists ? { id: pSnap.id, ...(pSnap.data() as any) } : null;
        if (cmd && estEcheanceDeSerie(cmd) && cmd.familyId) {
          const famille = await adminDb.collection("payments").where("familyId", "==", cmd.familyId).get();
          const avant = echeancesAnterieuresDues(cmd, famille.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
          if (avant.length > 0) {
            return NextResponse.json({ error: messageReglerDabord(avant) }, { status: 409 });
          }
        }
      } catch (e) {
        console.error("[checkout] contrôle de l'ordre des échéances impossible, paiement laissé passer", paymentId, e);
      }
    }

    // Description pour la page de paiement
    const description = items.map((item: any) => {
      return isDeposit ? `Acompte ${depositPercent}% — ${item.name}` : item.name;
    }).join(", ");

    // Référence unique marchand
    const merchantRef = `CE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    // ── 🔍 Vérification serveur des prix ─────────────────────────────────
    // Recharge le tarif source des créneaux et borne le montant. Journalise
    // tout dans `pricing_audit`. Comportement selon CAWL_PRICING_ENFORCE :
    //   - absent/false → SHADOW : observe, ne bloque rien (totalCents inchangé)
    //   - "true"       → ENFORCE : refuse le paiement si sous-paiement sous la
    //                    borne basse autoritaire (uniquement si audit fiable)
    // (functions non-bloquantes : ne lèvent jamais)
    const ENFORCE = process.env.CAWL_PRICING_ENFORCE === "true";
    if (!ENFORCE) {
      // Visible dans les Function Logs Vercel : sans cette trace, le mode
      // silencieux est indétectable depuis l'application, et un sous-paiement
      // n'est découvert qu'en relisant `pricing_audit` à la main.
      console.warn(
        "⚠️ CAWL_PRICING_ENFORCE absent — le contrôle serveur des prix OBSERVE " +
        "sans bloquer. Un montant inférieur au tarif dû sera accepté. " +
        "Poser CAWL_PRICING_ENFORCE=true dans Vercel."
      );
    }
    if (paymentId) {
      const audit = await auditPaymentPricing({
        paymentId,
        chargeTTC: totalCents / 100,
        isDeposit: !!isDeposit,
      });
      if (audit) {
        // Déjà encaissé : le plancher porte sur le reste dû. Lien envoyé par
        // l'admin (appel serveur authentifié) : son montant est un choix.
        const pSnapAudit = await adminDb.collection("payments").doc(String(paymentId)).get().catch(() => null);
        const dejaPaye = Number((pSnapAudit?.data() as any)?.paidAmount) || 0;
        const decision = evaluatePaymentEnforcement(audit, {
          dejaPaye,
          montantChoisiParAdmin: !!lienPaiement && (auth as any)?.service === true,
        });
        const willBlock = ENFORCE && decision.block;
        await logPricingAudit(audit, {
          route: "cawl/checkout",
          familyId: familyId || null,
          merchantRef,
          enforceMode: ENFORCE,
          blocked: willBlock,
          blockReason: willBlock ? decision.reason : null,
          // Trace du verdict INDEPENDAMMENT du mode : permet de verifier en
          // amont qu'activer CAWL_PRICING_ENFORCE ne bloquera rien de legitime.
          wouldBlock: decision.block,
          wouldBlockReason: decision.block ? decision.reason : null,
        });
        if (willBlock) {
          return NextResponse.json(
            {
              error:
                "Le montant demandé est inférieur au tarif dû. Recharge ta page et recommence ; si le problème persiste, contacte le club.",
              code: "PRICING_MISMATCH",
            },
            { status: 400 }
          );
        }
      }
    }

    const origin = req.nextUrl.origin;

    // URL de retour — CAWL ajoute automatiquement HOSTEDCHECKOUTID et RETURNMAC
    const returnUrl = `${origin}/api/cawl/status?ref=${merchantRef}&paymentId=${paymentId || ""}&familyId=${familyId}&deposit=${isDeposit ? depositPercent : "0"}`;

    // Créer la session Hosted Checkout CAWL
    const checkoutRequest: any = {
      order: {
        amountOfMoney: {
          amount: totalCents,
          currencyCode: "EUR",
        },
        customer: {
          merchantCustomerId: familyId,
          contactDetails: {
            emailAddress: familyEmail,
          },
          personalInformation: {
            name: {
              firstName: familyName?.split(" ")[0] || "",
              surname: familyName?.split(" ").slice(1).join(" ") || familyName || "",
            },
          },
        },
        references: {
          merchantReference: merchantRef,
          descriptor: description.substring(0, 256),
        },
      },
      hostedCheckoutSpecificInput: {
        returnUrl,
        locale: "fr_FR",
        showResultPage: false,
        // Acompte : enregistrer la carte (Card On File) pour pouvoir prélever
        // le solde automatiquement plus tard (doc CAWL, Exemple B).
        ...(isDeposit ? { cardPaymentMethodSpecificInput: { tokenizationMode: "createWithConsent" } } : {}),
      },
      // ── Moyens de paiement par redirection (Chèque-Vacances Connect…) ──
      //
      // Même piège que pour la carte juste en dessous : sans ce paramètre,
      // CAWL applique son défaut (autorisation seule). La transaction resterait
      // « Autorisée » sans jamais être encaissée, et finirait par expirer.
      //
      // La documentation CAWL du Chèque-Vacances Connect l'impose d'ailleurs :
      // requiresApproval doit valoir false pour le paiement mixte
      // (chèques-vacances + complément carte), qui est la situation la plus
      // courante — une famille a rarement le montant exact en chèques.
      //
      // On n'envoie PAS de paymentProductId : la page de paiement continue
      // ainsi de proposer tous les moyens actifs sur le compte, au choix de la
      // famille, au lieu de la forcer vers un seul.
      redirectPaymentMethodSpecificInput: {
        requiresApproval: false,
      },
      cardPaymentMethodSpecificInput: {
        // SALE = autorisation + CAPTURE immédiate. Sans ce paramètre, CAWL
        // applique son défaut (autorisation seule) : les fonds sont bloqués
        // sur la carte mais JAMAIS encaissés, et l'autorisation finit par
        // expirer. C'est ce qui laissait toutes les transactions du checkout
        // en statut « Autorisé » alors que le prélèvement MIT — qui, lui,
        // envoie déjà SALE (cf. tokenize/finalize) — passait bien en
        // « Paiement demandé ».
        authorizationMode: "SALE",
        // Acompte : transaction initiale "carte en réserve" initiée par le
        // client (consentement). Indispensable pour réutiliser le token en
        // MIT (solde).
        ...(isDeposit ? {
          unscheduledCardOnFileRequestor: "cardholderInitiated",
          unscheduledCardOnFileSequenceIndicator: "first",
        } : {}),
      },
    };

    const response = await cawlSdk.hostedCheckout.createHostedCheckout(
      CAWL_PSPID,
      checkoutRequest,
      {}
    );

    // Log complet de la réponse pour débugger
    console.log("CAWL response.body:", JSON.stringify(response.body, null, 2));
    console.log("CAWL response.status:", response.status);

    const hostedCheckoutId = response.body.hostedCheckoutId || "";
    const partialRedirectUrl = response.body.partialRedirectUrl || "";
    const returnMac = response.body.RETURNMAC || "";

    if (!returnMac) {
      console.warn("CAWL: RETURNMAC absent de la réponse createHostedCheckout");
    }

    // L'URL CAWL preprod correcte selon la doc
    const baseUrl = process.env.CAWL_ENV === "production"
      ? "https://payment.ca.cawl-solutions.fr"
      : "https://payment.preprod.ca.cawl-solutions.fr";

    // Construire l'URL de redirection
    const redirectUrl = response.body.redirectUrl
      || (partialRedirectUrl ? `${baseUrl}/${partialRedirectUrl}` : null);

    if (!redirectUrl) {
      console.error("CAWL: pas d'URL de redirection dans la réponse:", response.body);
      return NextResponse.json({ error: "CAWL n'a pas retourné d'URL de paiement" }, { status: 500 });
    }

    // ── Stocker RETURNMAC + metadata pour vérification au retour ─────────
    // On stocke dans cawl_sessions (indépendant de payments, car certains
    // flows comme l'inscription annuelle ne créent pas de payment préalable)
    if (hostedCheckoutId) {
      try {
        await adminDb.collection("cawl_sessions").doc(hostedCheckoutId).set({
          hostedCheckoutId,
          returnMac,
          merchantRef,
          familyId: familyId || null,
          paymentId: paymentId || null,
          totalCents,
          // Marqueur acompte : permet au webhook (qui n'a pas accès aux query
          // params de l'URL de retour) de distinguer acompte / paiement total.
          isDeposit: !!isDeposit,
          depositPercent: isDeposit ? depositPercent : 0,
          createdAt: FieldValue.serverTimestamp(),
          // TTL : RETURNMAC a une durée de vie raisonnablement courte
          // (session CAWL = 2h, redirectUrl = 3h)
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h
        });
      } catch (e) {
        console.error("CAWL: impossible de stocker cawl_sessions:", e);
      }
    }

    // ── Sauvegarder la référence CAWL dans le payment Firestore ──────────
    if (paymentId) {
      try {
        await adminDb.collection("payments").doc(paymentId).update({
          cawlRef: merchantRef,
          cawlHostedCheckoutId: hostedCheckoutId,
          cawlInitiatedAt: FieldValue.serverTimestamp(),
        });
      } catch (e) {
        console.error("CAWL: impossible de sauvegarder cawlRef dans payments:", e);
      }
    }

    console.log(`CAWL checkout créé: ${merchantRef} — ${totalCents / 100}€ — paymentId=${paymentId}`);

    return NextResponse.json({
      url: redirectUrl,
      hostedCheckoutId,
      merchantRef,
    });
  } catch (error: any) {
    console.error("CAWL checkout error:", error);
    console.error("API error:", error);
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
  }
}
