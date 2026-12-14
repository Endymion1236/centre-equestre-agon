/**
 * /api/enroll — Inscription sécurisée d'un enfant dans un ou plusieurs créneaux.
 *
 * Objectif (audit P0 #3 + #7) : ne plus laisser le navigateur réécrire
 * directement le tableau `enrolled` d'un créneau (ce qui permettait de
 * supprimer les inscrits d'autres familles ou de dépasser la capacité).
 *
 * Garanties :
 *   - Auth obligatoire (verifyAuth), familyId forcé à auth.uid.
 *   - L'enfant doit appartenir à la famille connectée (sauf réservation liée
 *     explicite via sourceFamilyId — cas conservé pour ne rien casser).
 *   - Transaction par créneau : vérifie la capacité (maxPlaces) et les doublons.
 *   - Nom de l'enfant/famille pris depuis la fiche famille (pas depuis le client).
 *
 * Body : { enrollments: [{ childId, creneauIds: string[], sourceFamilyId?, childName?, cardId? }] }
 * Réponse : { ok, enrolled: string[], viaCarte: string[], full: string[], notOwned: string[] }
 */
import { NextRequest, NextResponse } from "next/server";
import { nomCompletCavalier } from "@/lib/nom-cavalier";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, isAdminToken } from "@/lib/api-auth";
import { bloquerSiReservationsFermees } from "@/lib/reservations-ouvertes";
import { dateExpirationHold } from "@/lib/places-tenues";
import { isForfaitActif } from "@/lib/forfaits";
import { champsFixationFormule, deciderInscriptionSurDemande, type FormuleSurDemande } from "@/lib/creneau-sur-demande";
import { deciderInscriptionNiveau, compatibiliteCavalier, LIBELLE_NIVEAU, estNiveauPromenade } from "@/lib/promenade-niveau";
import { carteCouvreCreneau, compterReservationsParCarte, libelleCarte, seancesDisponibles, type CarteLike } from "@/lib/cartes-seances";
import { toParisDateString } from "@/lib/date-local";
import { chevauche, creneauxEnConflit, libelleConflit } from "@/lib/conflit-horaire";
import { lireOccupationsBureau } from "@/lib/assistant-occupation-bureau";
import { offrePassages } from "@/lib/tarifs-passages";

interface EnrollItem {
  childId: string;
  creneauIds: string[];
  sourceFamilyId?: string;
  childName?: string;
  paymentSource?: string;      // ex. "forfait" pour une inscription annuelle
  forfaitId?: string | null;
  /** Carte de séances annoncée par la famille : vérifiée ici, jamais crue sur parole. */
  cardId?: string | null;
  pending?: boolean;           // place tenue mais non confirmée (paiement différé)
  holdUntil?: string;          // ISO — au-delà, la place tenue est purgée
  paymentMethod?: string;
  /** Promenade « niveau à définir » : niveau déclaré par la famille pour ce cavalier. */
  niveauPromenade?: string;
  /** Créneau « sur demande » : formule choisie par la famille (anniversaire, cours particulier). */
  formuleSurDemande?: string;
  /** Compétition au tarif par passages : nombre choisi au panier (1 à 3). */
  passages?: number;
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (auth instanceof NextResponse) return auth;
  // Verrou d'avant-ouverture (les admins passent toujours)
  const verrou = await bloquerSiReservationsFermees(auth);
  if (verrou) return verrou;
  const uid = auth.uid;
  // Le staff inscrit au nom du club : une inscription posée depuis le
  // back-office est ferme par construction (l'admin sait ce qu'il fait et
  // encaisse au comptoir). Une inscription posée par une FAMILLE, elle, ne
  // peut être qu'une place TENUE — voir plus bas.
  const estStaff = isAdminToken(auth) || auth.moniteur === true;

  try {
    const body = await req.json();
    const items: EnrollItem[] = Array.isArray(body.enrollments) ? body.enrollments : [];
    if (items.length === 0) {
      return NextResponse.json({ error: "Aucune inscription fournie" }, { status: 400 });
    }

    // Source d'autorité : la fiche famille (jamais le client).
    const famSnap = await adminDb.collection("families").doc(uid).get();
    if (!famSnap.exists) {
      return NextResponse.json({ error: "Famille introuvable" }, { status: 404 });
    }
    const family = famSnap.data() as any;
    // « Prénom Nom » : nom de l'enfant, sinon nom de la fiche famille. Le
    // prénom seul laissait des « Louis » anonymes au planning, et le nom
    // envoyé par le navigateur n'est pas une source (il pourrait être
    // n'importe quoi) : on le recompose ici, depuis la fiche.
    const childrenMap = new Map<string, string>();
    (family.children || []).forEach((c: any) => childrenMap.set(c.id, nomCompletCavalier(c, family)));
    // Enfants LIÉS : autorisés explicitement par l'admin (fiche famille → « Lier
    // des cavaliers »). Chaque entrée porte le childId + sa sourceFamilyId. C'est
    // la relation enregistrée qui autorise à réserver pour un enfant d'une autre
    // famille — connaître un sourceFamilyId ne suffit plus (audit).
    const linkedMap = new Map<string, { sourceFamilyId: string; childName: string }>();
    (family.linkedChildren || []).forEach((c: any) => {
      if (c?.childId) linkedMap.set(c.childId, { sourceFamilyId: c.sourceFamilyId || "", childName: c.childName || "" });
    });
    const familyName = family.parentName || "";

    const enrolled: string[] = [];
    /** Créneaux inscrits sur une carte de séances (place ferme, rien à payer). */
    const viaCarte: string[] = [];
    const full: string[] = [];
    const notOwned: string[] = [];
    const missing: string[] = [];

    for (const item of items) {
      if (!item?.childId || !Array.isArray(item.creneauIds)) continue;
      const creneauIds = item.creneauIds.filter(Boolean);
      if (creneauIds.length === 0) continue;

      // ── Autorisation de l'enfant (nom pris à la source, jamais du client) ──
      // - soit l'enfant appartient à la famille connectée ;
      // - soit c'est un enfant LIÉ, explicitement autorisé par l'admin, ET la
      //   sourceFamilyId annoncée correspond à celle enregistrée dans le lien.
      let childName: string;
      if (childrenMap.has(item.childId)) {
        childName = childrenMap.get(item.childId) || "";
      } else if (linkedMap.has(item.childId)) {
        const link = linkedMap.get(item.childId)!;
        // La sourceFamilyId annoncée doit correspondre au lien enregistré.
        if (item.sourceFamilyId && item.sourceFamilyId !== link.sourceFamilyId) {
          notOwned.push(item.childId); continue;
        }
        // Enfant d'une autre fiche : même règle, depuis SA fiche. Le nom
        // figé dans le lien ne sert que si la fiche source a disparu.
        childName = link.childName;
        if (link.sourceFamilyId) {
          try {
            const srcSnap = await adminDb.collection("families").doc(link.sourceFamilyId).get();
            const src = srcSnap.exists ? (srcSnap.data() as any) : null;
            const srcChild = (src?.children || []).find((c: any) => c?.id === item.childId);
            if (srcChild) childName = nomCompletCavalier(srcChild, src) || link.childName;
          } catch (e) { console.warn("[enroll] fiche source de l'enfant lié illisible", link.sourceFamilyId, e); }
        }
      } else {
        notOwned.push(item.childId);
        continue;
      }

      // ── Forfait annoncé : vérifié à la source ──────────────────────────
      // `paymentSource: "forfait"` et `forfaitId` venaient du client sans
      // contrôle : n'importe qui pouvait se déclarer couvert par un forfait
      // inexistant. On n'accepte l'identifiant que s'il désigne un forfait
      // réel, appartenant à la famille connectée et non clôturé. Sinon on
      // stocke null — l'inscription reste tenue et devra être payée.
      // Fiche de l'enfant (âge, galop) pour la compatibilité de niveau d'une
      // promenade. Un enfant lié vit dans une autre famille : pas de fiche
      // ici, la compatibilité n'est alors pas vérifiée côté serveur.
      const enfant: any = (family.children || []).find((c: any) => c.id === item.childId) || null;
      let forfaitIdValide: string | null = null;
      if (item.forfaitId) {
        try {
          const fSnap = await adminDb.collection("forfaits").doc(String(item.forfaitId)).get();
          const f = fSnap.exists ? (fSnap.data() as any) : null;
          const proprietaire = f?.familyId === uid
            || (item.sourceFamilyId && f?.familyId === item.sourceFamilyId && linkedMap.has(item.childId));
          if (f && proprietaire && f.childId === item.childId && isForfaitActif(f.status)) {
            forfaitIdValide = String(item.forfaitId);
          } else {
            console.warn(`/api/enroll — forfaitId ${item.forfaitId} refusé pour uid=${uid}, child=${item.childId}`);
          }
        } catch (e) {
          console.warn(`/api/enroll — vérification forfait ${item.forfaitId} impossible:`, e);
        }
      }

      // ── Carte de séances annoncée : vérifiée à la source ────────────────
      // Même principe que le forfait : la famille annonce `cardId`, le serveur
      // vérifie que la carte existe, lui appartient, est active, et qu'il lui
      // reste des séances NON ENCORE RÉSERVÉES (les inscrits à venir portant
      // cette carte comptent, même si le montoir ne les a pas décomptés).
      // Une carte valide rend l'inscription FERME sans paiement : la séance
      // est décomptée au montoir, à la présence constatée.
      let carteValide: CarteLike | null = null;
      if (item.cardId) {
        const cSnap = await adminDb.collection("cartes").doc(String(item.cardId)).get();
        const cd = cSnap.exists ? ({ id: cSnap.id, ...(cSnap.data() as any) } as CarteLike) : null;
        const proprietaire = !!cd && (cd.familyId === uid
          || (!!item.sourceFamilyId && cd.familyId === item.sourceFamilyId && linkedMap.has(item.childId)));
        if (!cd || !proprietaire || cd.status !== "active") {
          console.warn(`/api/enroll — cardId ${item.cardId} refusé pour uid=${uid}, child=${item.childId}`);
          return NextResponse.json(
            { error: "Cette carte de séances n'est pas utilisable pour cette réservation.", code: "CARTE_INVALIDE" },
            { status: 409 },
          );
        }
        const aujourdhui = toParisDateString(); // heure de Paris, pas celle du serveur
        const futurs = await adminDb.collection("creneaux").where("date", ">=", aujourdhui).select("date", "enrolled").get();
        const reservees = compterReservationsParCarte(futurs.docs.map((d) => d.data() as any), aujourdhui);
        const dispo = seancesDisponibles(cd, reservees);
        if (dispo < creneauIds.length) {
          return NextResponse.json(
            {
              error: `Votre ${libelleCarte(cd)} n'a plus de séance disponible : ${Number(cd.remainingSessions) || 0} restante(s), dont ${reservees[cd.id] || 0} déjà réservée(s) sur des séances à venir.`,
              code: "CARTE_EPUISEE",
            },
            { status: 409 },
          );
        }
        carteValide = cd;
      }

      // ── Inscription ATOMIQUE de l'item : on lit TOUS les créneaux, on vérifie
      // que chacun a de la place (ou l'enfant déjà inscrit), puis on inscrit
      // PARTOUT ou NULLE PART. Évite qu'un stage soit inscrit à moitié mais
      // facturé en entier (faille corrigée).
      try {
        const outcome = await adminDb.runTransaction(async (tx) => {
          const memeJourParDate = new Map<string, any[]>();
          const refs = creneauIds.map((cid) => adminDb.collection("creneaux").doc(cid));
          const snaps = await Promise.all(refs.map((r) => tx.get(r)));
          const occupationsBureau = await lireOccupationsBureau(adminDb, tx, item.childId);
          // 1) Vérifier tous les créneaux avant toute écriture
          const aFixer = new Map<number, string>();
          const formulesAFixer = new Map<number, { formule: FormuleSurDemande; familyId: string | null }>();
          for (let i = 0; i < snaps.length; i++) {
            const s = snaps[i];
            if (!s.exists) return { status: "missing" as const, cid: creneauIds[i] };
            const cr = s.data() as any;
            if (occupationsBureau.some(o => o.id === s.id || chevauche(o, cr))) {
              return { status: "occupation_bureau" as const, cid: creneauIds[i] };
            }
            const list: any[] = cr.enrolled || [];
            // Déjà inscrit = ok. Une simple pré-inscription (place retenue par
            // l'admin, rien de réglé) n'est PAS une inscription : elle sera
            // remplacée ci-dessous par l'inscription réelle, sinon le drapeau
            // « pré-inscrit » survivait au paiement et la famille était
            // relancée pour un dossier déjà réglé.
            if (list.some((e: any) => e.childId === item.childId)) continue; // déjà inscrit (ou pré-inscrit : sa place est déjà comptée) = ok
            // Un cavalier ne peut pas être à deux endroits en même temps : les
            // créneaux du même jour sont relus dans la transaction. Le panier
            // vérifiait déjà, mais seulement ce que le navigateur avait chargé.
            if (cr.date) {
              let memeJour = memeJourParDate.get(cr.date);
              if (!memeJour) {
                const q = await tx.get(adminDb.collection("creneaux").where("date", "==", cr.date));
                memeJour = q.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
                memeJourParDate.set(cr.date, memeJour);
              }
              const conflits = creneauxEnConflit(item.childId, { id: creneauIds[i], ...cr }, memeJour, creneauIds);
              if (conflits.length > 0) {
                return { status: "conflit" as const, cid: creneauIds[i], date: String(cr.date), detail: conflits.map(libelleConflit).join(" et ") };
              }
            }
            // Créneau sur demande : la première famille choisit la formule et
            // privatise le créneau ; décidé dans la transaction, comme le niveau.
            const surDemande = deciderInscriptionSurDemande(cr, item.formuleSurDemande, uid, estStaff);
            if (!surDemande.ok) return { status: `sur_demande_${surDemande.code}` as const, cid: creneauIds[i], formule: surDemande.formule?.label || "" };
            const maxP = surDemande.fixer ? surDemande.fixer.formule.places
              : typeof cr.maxPlaces === "number" ? cr.maxPlaces : Number.POSITIVE_INFINITY;
            if (list.length >= maxP) return { status: "full" as const, cid: creneauIds[i] };
            if (surDemande.fixer) formulesAFixer.set(i, surDemande.fixer);
            // La carte doit couvrir CE créneau (type cours/balade, cavalier, validité).
            if (carteValide && !carteCouvreCreneau(carteValide, { childId: item.childId, activityType: cr.activityType, date: cr.date, formuleChoisie: cr.formuleChoisie, activityTitle: cr.activityTitle })) {
              return { status: "carte_inapte" as const, cid: creneauIds[i] };
            }
            // Promenade au niveau fixé par la première inscription : le
            // premier verrouille, les suivants doivent être du même niveau.
            // Décidé ICI, dans la transaction, pour que deux premières
            // inscriptions simultanées ne fixent pas deux niveaux.
            const decision = deciderInscriptionNiveau(cr, item.niveauPromenade, estStaff);
            if (!decision.ok) return { status: decision.code, cid: creneauIds[i], niveauFixe: decision.niveauFixe };
            const niveauVise = decision.fixer || (estNiveauPromenade(cr.niveauFixe) ? cr.niveauFixe : null);
            if (niveauVise && !estStaff) {
              const compat = compatibiliteCavalier(niveauVise, { birthDate: enfant?.birthDate, galopLevel: enfant?.galopLevel });
              if (!compat.ok) return { status: "niveau_inapte" as const, cid: creneauIds[i], niveauFixe: niveauVise, raison: compat.raison };
            }
            if (decision.fixer) aFixer.set(i, decision.fixer);
          }
          // 2) Tout est bon → inscrire partout
          for (let i = 0; i < snaps.length; i++) {
            const cr = snaps[i].data() as any;
            const listeBrute: any[] = cr.enrolled || [];
            const preinscriptionExistante = listeBrute.find((e: any) => e.childId === item.childId && e.preinscription);
            if (listeBrute.some((e: any) => e.childId === item.childId) && !preinscriptionExistante) continue;
            // On retire la pré-inscription de l'enfant : l'entrée définitive
            // prend sa place (même nombre d'inscrits, la place était retenue).
            const list = listeBrute.filter((e: any) => e.childId !== item.childId);
            const entry: any = {
              childId: item.childId,
              childName,
              familyId: uid,
              familyName,
              enrolledAt: new Date().toISOString(),
            };
            if (item.sourceFamilyId) entry.sourceFamilyId = item.sourceFamilyId;
            // « card » ne se déclare pas : il découle d'une carte vérifiée ci-dessus.
            if (item.paymentSource && item.paymentSource !== "card") entry.paymentSource = item.paymentSource;
            if ("forfaitId" in item) entry.forfaitId = forfaitIdValide;
            if (carteValide) { entry.paymentSource = "card"; entry.cardId = carteValide.id; }

            // ── Place tenue : décidée par le SERVEUR, jamais par le client ──
            // Auparavant `pending` et `holdUntil` étaient recopiés du corps de
            // requête. Une famille appelant la route directement pouvait donc
            // omettre `pending` (place ferme définitive, que rien ne purge, sans
            // le moindre paiement) ou poser un `holdUntil` à cinq ans. Le
            // parcours d'inscription annuelle le faisait d'ailleurs nominalement.
            //
            // Règle : toute inscription posée par une famille est TENUE. Elle
            // devient définitive quand l'encaissement est confirmé
            // (confirmerPlacesTenues, appelé par /api/cawl/status, le webhook et
            // la validation admin d'une déclaration), et repart sinon via le cron
            // de purge. Seul le staff pose une inscription ferme.
            // Exception : une séance prise sur une carte vérifiée n'a rien à
            // payer, la place est ferme tout de suite.
            const tenue = carteValide ? false : estStaff ? !!item.pending : true;
            if (tenue) {
              entry.pending = true;
              // Durée calculée côté serveur à partir du mode de règlement :
              // trente minutes pour une CB en ligne, sept jours pour un chèque
              // ou des espèces que le bureau encaissera plus tard.
              entry.holdUntil = dateExpirationHold(new Date(), item.paymentMethod);
              if (item.paymentMethod) entry.paymentMethod = item.paymentMethod;
              // La place n'est que tenue : si la famille abandonne, la purge ne
              // doit pas effacer la pré-inscription posée par l'admin. On la
              // garde sur l'entrée ; l'encaissement (confirmerPlacesTenues)
              // la lèvera en même temps que le `pending`.
              if (preinscriptionExistante) {
                entry.preinscription = true;
                if (preinscriptionExistante.preinscriptionMode) entry.preinscriptionMode = preinscriptionExistante.preinscriptionMode;
              }
            }
            if (item.niveauPromenade && estNiveauPromenade(item.niveauPromenade)) entry.niveauPromenade = item.niveauPromenade;
            // Nombre de passages, seulement parmi les formules du créneau.
            if (offrePassages(cr).some((o) => o.n === Number(item.passages))) entry.passages = Number(item.passages);
            const fixer = aFixer.get(i);
            const formule = formulesAFixer.get(i);
            if (formule) entry.formuleSurDemande = formule.formule.id;
            tx.update(refs[i], {
              enrolled: [...list, entry],
              enrolledCount: list.length + 1,
              ...(fixer ? { niveauFixe: fixer, niveauFixeLe: new Date().toISOString(), niveauFixePar: childName } : {}),
              ...(formule ? champsFixationFormule(cr, formule.formule, formule.familyId, new Date().toISOString()) : {}),
            });
          }
          return { status: "ok" as const };
        });
        if (outcome.status === "ok") { enrolled.push(...creneauIds); if (carteValide) viaCarte.push(...creneauIds); }
        else if (outcome.status === "full") full.push(outcome.cid);
        else if (outcome.status === "carte_inapte") {
          return NextResponse.json(
            { error: "Votre carte de séances ne couvre pas ce créneau (type d'activité, cavalier ou date de validité).", code: "CARTE_INVALIDE", creneauId: outcome.cid },
            { status: 409 },
          );
        }
        else if (outcome.status === "missing") missing.push(outcome.cid);
        else if (outcome.status === "occupation_bureau") {
          return NextResponse.json(
            { error: "Une place est déjà retenue par le bureau pour ce cavalier sur cet horaire. Contactez le club pour modifier la réservation.", code: "OCCUPATION_BUREAU", creneauId: outcome.cid },
            { status: 409 },
          );
        }
        else if (outcome.status === "conflit") {
          const [a, m, j] = outcome.date.split("-");
          return NextResponse.json(
            { error: `${childName} est déjà inscrit(e) le ${j}/${m}/${a} à ${outcome.detail} : un cavalier ne peut pas être à deux endroits en même temps.`, code: "CONFLIT_HORAIRE", creneauId: outcome.cid },
            { status: 409 },
          );
        }
        else if (String(outcome.status).startsWith("sur_demande_")) {
          // Créneau sur demande : formule à choisir, déjà prise, ou réservé à une autre famille.
          const formule = (outcome as any).formule || "";
          const error = outcome.status === "sur_demande_prive"
            ? "Ce créneau vient d'être réservé par une autre famille. Choisissez un autre horaire."
            : outcome.status === "sur_demande_formule_differente"
              ? `Ce créneau a déjà été réservé pour : ${formule}.`
              : "Choisissez la formule (anniversaire ou cours particulier) pour ce créneau.";
          return NextResponse.json({ error, code: "SUR_DEMANDE", creneauId: outcome.cid }, { status: 409 });
        }
        else if (outcome.status === "niveau_requis" || outcome.status === "niveau_different" || outcome.status === "niveau_inapte") {
          // Refus lié au niveau de la promenade : message clair, rien d'inscrit.
          const fixe = estNiveauPromenade(outcome.niveauFixe) ? LIBELLE_NIVEAU[outcome.niveauFixe] : "";
          const error = outcome.status === "niveau_requis"
            ? "Indiquez le niveau de votre cavalier pour cette promenade."
            : outcome.status === "niveau_different"
              ? `Cette promenade est réservée au niveau ${fixe}, fixé par la première inscription. Choisissez une promenade de votre niveau ou un autre dimanche.`
              : `Cette promenade est de niveau ${fixe}. ${(outcome as any).raison || ""}`.trim();
          return NextResponse.json({ error, code: "NIVEAU_PROMENADE", creneauId: outcome.cid, niveauFixe: outcome.niveauFixe }, { status: 409 });
        }
      } catch (e) {
        console.error(`/api/enroll — échec item (child ${item.childId}):`, e);
        full.push(creneauIds[0]);
      }
    }

    // ── Créneau introuvable → ÉCHEC, jamais un succès silencieux ──────────
    // Ce cas était ignoré : la transaction renvoyait "missing", la route n'en
    // faisait rien, et comme `full` et `notOwned` restaient vides, elle
    // répondait `{ ok: true, enrolled: [] }` en HTTP 200. Le navigateur, qui
    // ne teste que `res.ok`, poursuivait : il créait la réservation ET le
    // paiement pour un cours qui n'existe pas, puis partait vers CAWL.
    //
    // C'est exactement le symptôme « ça m'a inscrit sur un cours qui n'existe
    // pas et ça m'a enregistré le paiement ». Il suffit que la liste des
    // créneaux du navigateur soit périmée — page ouverte depuis un moment,
    // créneau supprimé ou base réinitialisée entre-temps.
    if (missing.length > 0) {
      console.warn(`/api/enroll — créneaux introuvables pour uid=${uid}:`, missing);
      return NextResponse.json(
        {
          error: "Ce créneau n'existe plus. Rafraîchis la page : le planning a changé depuis que tu l'as ouverte.",
          code: "CRENEAU_INTROUVABLE",
          missing, full, notOwned,
        },
        { status: 409 }
      );
    }

    // Un item n'a pas pu être inscrit entièrement (complet) → on refuse, pour que
    // le client n'aille pas facturer une inscription partielle.
    if (full.length > 0) {
      return NextResponse.json({ error: "Créneau(x) complet(s)", full, notOwned }, { status: 409 });
    }
    if (enrolled.length === 0 && notOwned.length > 0) {
      return NextResponse.json({ error: "Enfant non autorisé", notOwned }, { status: 403 });
    }

    // Garde-fou : une demande qui n'inscrit personne ne peut pas être un
    // succès. Sans lui, tout nouveau cas non prévu retomberait dans le même
    // piège — répondre 200 à une inscription qui n'a rien fait.
    if (enrolled.length === 0) {
      console.error(`/api/enroll — aucune inscription réalisée pour uid=${uid}`, { items: items.length });
      return NextResponse.json(
        { error: "Aucune inscription n'a pu être enregistrée. Rafraîchis la page et réessaie.", full, notOwned, missing },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, enrolled, viaCarte, full, notOwned });
  } catch (e: any) {
    console.error("/api/enroll — erreur:", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
