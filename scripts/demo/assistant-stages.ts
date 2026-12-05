/**
 * Atelier local autonome. Ni route Next ni module importé par le site.
 * Les rôles simulés partagent cet atelier ; ce n'est pas un mode d'authentification.
 */
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

const project = "demo-club-assistant";
const fixe = () => new Date("2031-02-01T10:00:00Z");
const titre = "Stage découverte fictif";
const libelle = (jour: string) => new Intl.DateTimeFormat("fr-FR", {
  timeZone: "UTC", weekday: "long", day: "numeric", month: "long",
}).format(new Date(jour + "T12:00:00Z"));
const html = (s: string) => s.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]!);

async function lireFormulaire(req: IncomingMessage) {
  if (!req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) return null;
  let corps = "";
  for await (const chunk of req) {
    corps += chunk;
    if (corps.length > 1024) return null;
  }
  return new URLSearchParams(corps);
}

export async function demarrerDemoStages(port = 0) {
  // Garde avant l'import de l'Admin SDK. Aucun identifiant réel ni accès réseau externe.
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) {
    assert.ok(!process.env[nom], `Variable interdite pour la démo : ${nom}`);
  }
  if (process.env.FIREBASE_CONFIG) assert.equal(JSON.parse(process.env.FIREBASE_CONFIG).projectId, project);
  const { adminDb: db, adminAuth: auth } = await import("../../src/lib/firebase-admin");
  const { consignerDemandeStageFamille, retirerDemandeStageFamille, reserverStageAssistantAtomique } =
    await import("../../src/lib/assistant-inscription-stage");
  const { verifierReglementStageAssistant, consignerChequePhysiqueStageAssistant } = await import("../../src/lib/assistant-reglement-stage");
  const { CGV_STAGES_COURT, CGV_STAGES_VERSION } = await import("../../src/lib/cgv-clauses");

  const id = "demo-" + randomUUID();
  const familyId = id + "-famille", childId = id + "-cavalier", group = id + "-stage", activityId = id + "-activite";
  const assistantId = id + "-assistant", bureauId = id + "-bureau";
  const emailFamille = familyId + "@example.test", emailAssistant = assistantId + "@example.test", emailBureau = bureauId + "@example.test";
  const password = randomUUID();
  const jours = ["2031-02-03", "2031-02-04"].map((date, i) => ({
    id: id + "-jour-" + (i + 1), date, startTime: "10:00", endTime: "12:00",
  }));
  const creneaux = jours.map(j => db.collection("creneaux").doc(j.id));
  const acces = db.collection("assistant-acces").doc(assistantId);
  await Promise.all([
    auth.createUser({ uid: familyId, email: emailFamille, password, emailVerified: true }),
    auth.createUser({ uid: assistantId, email: emailAssistant, password, emailVerified: true }),
    auth.createUser({ uid: bureauId, email: emailBureau, password, emailVerified: true }),
    db.collection("families").doc(familyId).create({ authUid: familyId, parentEmail: emailFamille, parentName: "Famille Démo",
      children: [{ id: childId, firstName: "Camille", lastName: "Démo", birthDate: "2023-02-03" }] }),
    db.collection("activities").doc(activityId).create({ ageMin: 8, ageMax: 10 }),
    acces.create({ email: emailAssistant, actif: true, planningLecture: true, inscriptionsStage: true }),
    ...creneaux.map((r, i) => r.create({ ...jours[i], activityId, stageGroupId: group, activityType: "stage", activityTitle: titre,
      priceTTC: 100, price2days: 70, enrolled: [], enrolledCount: 0, maxPlaces: 2 })),
  ]);
  await Promise.all([
    auth.setCustomUserClaims(assistantId, { assistantDedie: true }),
    auth.setCustomUserClaims(bureauId, { admin: true }),
  ]);

  async function connexionFictive(email: string): Promise<string> {
    const réponse = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    assert.equal(réponse.status, 200);
    return (await réponse.json()).idToken;
  }
  const [token, asst, bureau] = await Promise.all([connexionFictive(emailFamille), connexionFictive(emailAssistant),
    connexionFictive(emailBureau)]);

  let demandeId: string | null = null, paiementId: string | null = null;
  let retiree = false, chequeConsigne = false;
  const messages: Record<string, string> = { famille: "", assistant: "", bureau: "" };
  const page = (role: string, contenu: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>Stages · démo locale</title>
  <style>body{background:#f4f3ec;color:#24342d;font:16px/1.55 system-ui;margin:0}main{max-width:640px;margin:auto;padding:2rem 1rem}
  .tag{font-size:.83rem;font-weight:700;color:#365040;text-transform:uppercase;letter-spacing:.07em}nav{display:flex;gap:.6rem;flex-wrap:wrap;margin:15px 0 24px}
  nav a,button{padding:.55rem .85rem;border-radius:.5rem}nav a{background:#e2ebdf;color:#234230}nav a[aria-current]{background:#29553e;color:#fff}
  section{background:white;border:1px solid #d5ded3;border-radius:1rem;padding:1.35rem}h1{line-height:1.15;font-size:2rem}
  h2{line-height:1.25}label{display:block;margin:1rem 0}button{background:#29553e;color:#fff;font:inherit;font-weight:650;border:1px solid #29553e;cursor:pointer}
  button.second{background:white;color:#29553e}form+form{margin-top:.7rem}.statut{border-left:4px solid #2c7951;background:#edf5ee;padding:.7rem;margin-bottom:1.1rem}
  footer{margin-top:1rem;color:#49584f;font-size:.88rem}</style></head>
  <body><main><div class="tag">Démonstration locale · données fictives</div><h1>Inscription à un stage</h1>
  <nav aria-label="Rôles de démonstration">${[["famille", "Famille"], ["assistant", "Assistant"], ["bureau", "Bureau"]]
    .map(([r, label]) => `<a href="/${r}"${r === role ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
  <section>${messages[role] ? `<div class="statut" role="status">${html(messages[role])}</div>` : ""}${contenu}</section>
  <footer>Aucun accès au site du club, aucun e-mail et aucun encaissement.</footer></main></body></html>`;
  const bouton = (url: string, label: string, secondaire = false) => `<form action="${url}" method="post">
    <button${secondaire ? ' class="second"' : ""}>${label}</button></form>`;
  const contenu = (role: string, compte: string) => {
    if (role === "famille") return `<h2>${titre}</h2><p>Camille Démo · <strong>70 € pour les deux jours</strong></p>
      <ul>${jours.map(j => `<li>${libelle(j.date)} : ${j.startTime} à ${j.endTime}</li>`).join("")}</ul>
      <p>Règlement différé par chèque dans cet exemple. Une demande n’est pas encore une réservation.</p>
      ${!demandeId ? `<form action="/famille/demander" method="post">
      <label><input type="checkbox" required name="cgv" value="oui"> J’accepte les conditions d’annulation : ${html(CGV_STAGES_COURT)}</label>
      <button>Demander l’inscription</button></form>` : !retiree && !paiementId ? bouton("/famille/retirer", "Retirer la demande", true) : ""}`;
    if (role === "assistant") return `<h2>Vérifier la demande</h2><p>${demandeId && !retiree ? "Demande explicite du foyer, pour Camille et les deux jours du stage." : "Aucune demande en attente."}</p>
      ${demandeId && !retiree && !paiementId ? bouton("/assistant/reserver", "Réserver les deux jours") : ""}`;
    return `<h2>Suivi au bureau</h2><p id="places">Places prises par jour : ${compte}.</p>
      <p>${paiementId ? chequeConsigne ? "Le chèque fictif a été enregistré sur la pro forma." :
        "Une pro forma de 70 € existe. Aucun règlement n’a été enregistré." : "Pas encore de commande."}</p>
      ${paiementId ? !chequeConsigne ? bouton("/bureau/controler", "Vérifier avant règlement") +
       bouton("/bureau/decaler", "Simuler un horaire modifié", true) +
       '<form method="post" action="/bureau/cheque"><h3>Réception du chèque fictif</h3>' +
       '<label>Montant du chèque en € <input name="montant" inputmode="decimal" value="70" required></label>' +
       '<label>Référence du chèque <input name="reference" value="CHEQUE-DEMO" maxlength="40" required></label>' +
       '<label><input type="checkbox" name="attestation" value="oui" required> J’atteste avoir reçu le chèque (simulation)</label>' +
       '<button>Enregistrer le chèque reçu</button></form>' : "" :
       bouton("/bureau/revoquer", "Simuler le retrait du droit assistant", true)}`;
  };
  const raisons: Record<string, string> = {
    places_absentes: "Ne pas encaisser : tous les jours ne correspondent plus à la demande. Le bureau doit reprendre le dossier.",
    place_expiree: "Ne pas encaisser : la réservation provisoire est expirée.",
    interdit: "Droit d’inscription absent ou retiré. Aucune place prise.",
    stage_invalide: "Le planning a changé. Aucune place prise.",
    demande_non_validee: "Demande non valide ou retirée. Aucune place prise.",
  };
  const server = createServer(async (req, res) => {
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    const origin = "http://" + host;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (req.headers.host !== host || (req.method === "POST" && req.headers.origin !== origin)) {
        res.writeHead(403).end(); return;
      }
      const [, role = "", act = ""] = (req.url ?? "").split("/");
      if (req.method === "GET" && req.url === "/") { res.writeHead(303, { Location: "/famille" }).end(); return; }
      if (!["famille", "assistant", "bureau"].includes(role)) { res.writeHead(404).end(); return; }
      if (req.method === "POST") {
        const f = await lireFormulaire(req);
        if (!f) { res.writeHead(400).end(); return; }
        if (role === "famille" && act === "demander") {
          const r = await consignerDemandeStageFamille(db, auth, token, {
            action: "demander-inscription", childId, stageGroupId: group, titre, jours, prixTtcCentimes: 7000,
            moyen: "cheque", cgvAcceptees: f.get("cgv") === "oui", cgvVersion: CGV_STAGES_VERSION,
          }, fixe);
          if (r.ok) demandeId = r.demandeId;
          messages.famille = r.ok ? "Demande envoyée. Aucune place n’est encore réservée." : "Demande refusée. Aucune place prise.";
        } else if (role === "famille" && act === "retirer" && demandeId) {
          retiree = await retirerDemandeStageFamille(db, auth, token, demandeId);
          messages.famille = retiree ? "Demande retirée. Aucune place prise." : "Demande déjà traitée : dossier à voir avec le bureau.";
        } else if (role === "assistant" && act === "reserver" && demandeId) {
          const identité = await auth.verifyIdToken(asst, true);
          const r = await reserverStageAssistantAtomique(db, identité, demandeId, fixe);
          if (r.ok) paiementId = r.paiementId;
          messages.assistant = r.ok ? "Deux jours réservés provisoirement. Une seule commande, à régler." :
            raisons[r.raison] ?? "À examiner au bureau. Aucune nouvelle place prise.";
        } else if (role === "bureau" && act === "revoquer" && !paiementId) {
          await acces.update({ inscriptionsStage: false });
          messages.bureau = "Droit d’inscription retiré dans la démo.";
        } else if (role === "bureau" && act === "decaler" && paiementId) {
          await creneaux[1].update({ startTime: "10:30" });
          messages.bureau = "Horaire du deuxième jour décalé à 10:30 dans la démo. Revérifie avant règlement.";
        } else if (role === "bureau" && act === "cheque" && paiementId) {
          const texte = f.get("montant") ?? "";
          const [entier, decimal = ""] = texte.trim().replace(",", ".").split(".");
          const montantCentimes = /^\d{1,7}([.,]\d{1,2})?$/.test(texte.trim())
            ? Number(entier) * 100 + Number(decimal.padEnd(2, "0")) : NaN;
          const r = await consignerChequePhysiqueStageAssistant(db, auth, bureau, paiementId, {
            attesteReceptionPhysique: f.get("attestation") === "oui", montantCentimes, reference: f.get("reference"),
          }, fixe);
          if (r.ok) chequeConsigne = true;
          messages.bureau = r.ok ? r.decision === "confirme" ?
            "Un seul chèque enregistré. Les deux jours sont confirmés." :
            "Chèque enregistré. Dossier à vérifier : aucun jour n’a été confirmé." :
            "Chèque non enregistré. Vérifie la saisie ou le dossier.";
        } else if (role === "bureau" && act === "controler" && paiementId) {
          const r = await verifierReglementStageAssistant(db, paiementId, familyId, 7000, fixe());
          messages.bureau = r.ok ? "Les deux places et les 70 € concordent. Aucun règlement effectué." :
            raisons[r.raison] ?? "Ne pas encaisser : dossier à vérifier par le bureau.";
        } else { res.writeHead(404).end(); return; }
        res.writeHead(303, { Location: "/" + role }).end(); return;
      }
      if (req.method !== "GET" || act) { res.writeHead(404).end(); return; }
      const snaps = role === "bureau" ? await db.getAll(...creneaux) : [];
      const compte = snaps.map(s => Number(s.get("enrolledCount"))).join(" / ");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page(role, contenu(role, compte)));
    } catch (e) {
      console.error("Erreur dans l’atelier local", e);
      res.writeHead(500).end("Erreur dans la démonstration locale.");
    }
  });
  await new Promise<void>((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, fermer: () => server.close() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  demarrerDemoStages(18187).then(demo => console.log("Démonstration locale : " + demo.url)).catch(e => {
    console.error(e); process.exitCode = 1;
  });
}
