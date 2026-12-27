"use client";

/**
 * src/app/admin/parametres/SectionMaintenance.tsx
 *
 * L'onglet Maintenance des paramètres : nettoyage des données, outils de
 * test, et historique des sauvegardes.
 *
 * Il ne partageait rien avec le reste de l'écran des paramètres — pas un
 * tarif, pas un barème — mais occupait deux cent soixante-dix lignes en son
 * milieu. Il porte désormais son propre onglet interne.
 */

import { useState } from "react";
import { collection, getDocs, doc, updateDoc, deleteDoc, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Card } from "@/components/ui";
import { Trash2, AlertTriangle, Users } from "lucide-react";
import ReservationsToggle from "@/components/admin/ReservationsToggle";
import ThemeSaisonnierToggle from "@/components/admin/ThemeSaisonnierToggle";
import { authFetch } from "@/lib/auth-fetch";

export default function SectionMaintenance() {
  const [maintenanceTab, setMaintenanceTab] = useState<"nettoyage" | "test" | "historique" | "connexions">("nettoyage");
  // Modes de connexion : l'ancien code notait « Facebook » tout ce qui
  // n'était pas Google. Firebase sait la vérité, on la relit.
  const [connexionsEtat, setConnexionsEtat] = useState<any | null>(null);
  const [connexionsEnCours, setConnexionsEnCours] = useState(false);
  const analyserConnexions = async (confirmer: boolean) => {
    setConnexionsEnCours(true);
    try {
      const r = await authFetch("/api/admin/fournisseurs-connexion", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmer }),
      });
      const d = await r.json();
      setConnexionsEtat(r.ok ? d : { erreur: d?.error || `Erreur ${r.status}` });
    } catch (e: any) {
      setConnexionsEtat({ erreur: e?.message || "Erreur réseau" });
    }
    setConnexionsEnCours(false);
  };

  return (
    <div className="flex flex-col gap-5">

      {/* Ouverture des réservations en ligne */}
      <ReservationsToggle />

      {/* Thème saisonnier du site vitrine */}
      <ThemeSaisonnierToggle />

      {/* Outils de diagnostic — retirés de la barre latérale (usage
          d'exception) : leur place est ici, avec les autres outils rares. */}
      <Card padding="md">
        <h3 className="font-body text-base font-semibold text-blue-800 mb-1">🩺 Outils de diagnostic</h3>
        <p className="font-body text-xs text-slate-500 mb-3">
          Outils d&apos;exception, à n&apos;utiliser qu&apos;en cas de problème constaté.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/admin/diag-stages"
            className="font-body text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-2 rounded-lg no-underline hover:bg-blue-100">
            🩺 Diagnostic stages
          </a>
          <a href="/admin/restore-creneaux"
            className="font-body text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg no-underline hover:bg-amber-100">
            ↩️ Restaurer des créneaux
          </a>
          <a href="/admin/forfaits-semaine-manquante"
            className="font-body text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg no-underline hover:bg-emerald-100">
            📅 Remettre les forfaits sur une semaine
          </a>
          <a href="/admin/comptabilite/diag-especes"
            className="font-body text-xs font-semibold text-green-700 bg-green-50 border border-green-200 px-3 py-2 rounded-lg no-underline hover:bg-green-100">
            🔍 Diagnostic espèces
          </a>
        </div>
      </Card>

      {/* Avertissement */}
      <Card padding="md" className="bg-orange-50 border-orange-200">
        <div className="flex items-center gap-3 mb-2">
          <AlertTriangle size={20} className="text-orange-500" />
          <div className="font-body text-sm font-semibold text-orange-700">Zone de maintenance</div>
        </div>
        <p className="font-body text-xs text-orange-600">
          Actions irréversibles. Créneaux et familles conservés (structure). Suivi péda effacé si demandé.
        </p>
      </Card>

      {/* Sous-onglets */}
      <div className="flex gap-1 bg-sand rounded-xl p-1">
        {([
          ["nettoyage", "🧹 Nettoyage complet"],
          ["test",      "🧪 Données test"],
          ["historique","📋 Historique cavaliers"],
          ["connexions","🔑 Modes de connexion"],
        ] as const).map(([id, label]) => (
          <button type="button" key={id} onClick={() => setMaintenanceTab(id)}
            className={`flex-1 font-body text-xs font-semibold px-3 py-2 rounded-lg border-none cursor-pointer transition-all ${
              maintenanceTab === id ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700 bg-transparent"
            }`}>
            {label}
          </button>
        ))}
      </div>

      {/* ══ ONGLET NETTOYAGE ══ */}
      {maintenanceTab === "nettoyage" && (
        <Card padding="md">
          <h3 className="font-body text-base font-semibold text-blue-800 mb-1">Nettoyer tout sauf créneaux & familles</h3>
          <p className="font-body text-xs text-slate-500 mb-4">
            Supprime toutes les données transactionnelles. Les créneaux restent intacts (structure + planning), les familles et cavaliers aussi.
            Le suivi pédagogique sera effacé si vous cochez l'option en bas.
          </p>

          {/* Vider les inscrits des créneaux */}
          <div className="border-t border-gray-100 pt-4 mb-4 flex flex-col gap-2">
            <div className="font-body text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">Créneaux — retirer les inscrits</div>
            <button type="button" onClick={async () => {
              if (!confirm("Retirer TOUS les cavaliers inscrits des créneaux ?\n\nLes créneaux restent intacts, seul le tableau 'enrolled' est vidé.\n\nAction irréversible.")) return;
              try {
                const snap = await getDocs(collection(db, "creneaux"));
                let count = 0;
                for (const d of snap.docs) {
                  const data = d.data();
                  if ((data.enrolled || []).length > 0) {
                    await updateDoc(doc(db, "creneaux", d.id), { enrolled: [], enrolledCount: 0 });
                    count++;
                  }
                }
                alert(`✅ Inscriptions vidées sur ${count} créneaux. Les créneaux sont conservés.`);
              } catch (e) { console.error(e); alert("Erreur."); }
            }} className="flex items-center gap-2 font-body text-sm font-semibold text-orange-700 bg-orange-50 px-4 py-2.5 rounded-lg border border-orange-200 cursor-pointer hover:bg-orange-100 border-solid">
              <Users size={15}/> Vider tous les inscrits des créneaux (créneaux conservés)
            </button>
          </div>

          {/* Nettoyage tout en un */}
          <div className="border-t border-gray-100 pt-4">
            <div className="font-body text-xs font-semibold text-slate-600 uppercase tracking-wider mb-3">Tout nettoyer en une fois</div>
            <div className="bg-red-50 rounded-xl p-4 mb-3">
              <p className="font-body text-xs text-red-700 mb-3">
                Supprime les 16 collections transactionnelles (paiements, réservations, forfaits,
                avoirs, SEPA, cartes, passages, bons, liste d'attente, déclarations, remises, RDV pro,
                emails de reprise) + vide les inscrits des créneaux.<br/>
                <strong>Créneaux, familles, cavaliers, cavalerie, activités, paramètres : conservés.</strong><br/>
                <strong>Le journal des encaissements est scellé</strong> (inaltérabilité NF525) : il ne peut pas
                être vidé, ici ni ailleurs. Pour repartir d'une base vierge avant la bascule, utiliser
                « Réinitialiser la base », qui passe par le serveur et journalise l'opération.
              </p>
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input type="checkbox" id="effacerPedaCheck" className="accent-red-500 w-4 h-4"/>
                <span className="font-body text-sm text-red-700 font-semibold">Effacer aussi le suivi pédagogique des cavaliers</span>
              </label>
            </div>
            <button type="button" onClick={async () => {
              const effacerPeda = (document.getElementById("effacerPedaCheck") as HTMLInputElement)?.checked;
              const msg = `⚠️ NETTOYAGE COMPLET\n\nCeci va supprimer :\n- Paiements, réservations, forfaits, avoirs\n- SEPA (mandats, échéances, remises)\n- Encaissements, cartes, passages\n- Bons récup, waitlist, déclarations, RDV pro\n- Inscrits des créneaux (créneaux conservés)${effacerPeda ? "\n- Suivi pédagogique des cavaliers" : ""}\n\nCONSERVÉ : familles, cavaliers, créneaux, cavalerie, activités, paramètres\n\nContinuer ?`;
              if (!confirm(msg)) return;
              if (!confirm("DERNIÈRE CONFIRMATION — action irréversible.\n\nConfirmer le nettoyage ?")) return;

              let total = 0;
              const refuses: Record<string, number> = {};
              // `encaissements` n'est PAS dans cette liste : les règles
              // Firestore le scellent (allow delete: if false) au titre de
              // l'inaltérabilité comptable — NF525 / CGI art. 286-I-3°bis.
              // L'y laisser ne faisait qu'échouer en silence et gonfler
              // l'impression que la caisse avait été remise à zéro.
              const cols = ["payments","reservations","forfaits","avoirs","echeances-sepa","mandats-sepa","remises-sepa","cartes","passages","bonsRecup","waitlist","payment_declarations","remises","rdv_pro","emailsReprise"];
              for (const colName of cols) {
                try {
                  const snap = await getDocs(collection(db, colName));
                  for (const d of snap.docs) {
                    // Suppression document par document depuis le navigateur :
                    // chaque document passe par les règles. Sans ce décompte,
                    // un nettoyage partiel passait pour un nettoyage complet.
                    try { await deleteDoc(doc(db, colName, d.id)); total++; }
                    catch { refuses[colName] = (refuses[colName] || 0) + 1; }
                  }
                } catch (e) { console.error(`Erreur sur ${colName}:`, e); }
              }

              // Vider les inscrits
              try {
                const snap = await getDocs(collection(db, "creneaux"));
                for (const d of snap.docs) {
                  const data = d.data();
                  if ((data.enrolled || []).length > 0) {
                    await updateDoc(doc(db, "creneaux", d.id), { enrolled: [], enrolledCount: 0 });
                  }
                }
              } catch (e) { console.error("Erreur enrolled:", e); }

              // Effacer le suivi péda si coché
              if (effacerPeda) {
                try {
                  const famSnap = await getDocs(collection(db, "families"));
                  for (const fam of famSnap.docs) {
                    const data = fam.data() as any;
                    const children = (data.children || []).map((ch: any) => ({
                      ...ch,
                      peda: { notes: [], lastNote: null },
                    }));
                    await updateDoc(doc(db, "families", fam.id), { children });
                  }
                } catch (e) { console.error("Erreur péda:", e); }
              }

              const detailRefus = Object.entries(refuses)
                .map(([c, n]) => `${c} : ${n}`).join("\n");
              alert(
                `✅ Nettoyage terminé : ${total} documents supprimés.\n\n` +
                `Créneaux, familles et cavalerie intacts.${effacerPeda ? "\nSuivi pédagogique effacé." : ""}` +
                (detailRefus ? `\n\n⚠️ Documents refusés par les règles Firestore :\n${detailRefus}` : "") +
                `\n\nLe journal des encaissements n'est pas concerné : il est scellé (NF525).`
              );
            }} className="flex items-center gap-2 font-body text-sm font-semibold text-white bg-red-500 px-5 py-2.5 rounded-lg border-none cursor-pointer hover:bg-red-600">
              <Trash2 size={16}/> Tout nettoyer (2 confirmations requises)
            </button>
          </div>
        </Card>
      )}

      {/* ══ ONGLET TEST ══ */}
      {/* ══ ONGLET MODES DE CONNEXION ══ */}
      {maintenanceTab === "connexions" && (
        <Card padding="md">
          <h3 className="font-body text-base font-semibold text-blue-800 mb-1">Modes de connexion des familles</h3>
          <p className="font-body text-xs text-slate-500 mb-4">
            Jusqu&apos;à présent, une fiche notait « Facebook » tout ce qui n&apos;était pas Google : une inscription par e-mail et mot de
            passe, ou par lien de connexion, était donc mal étiquetée. Cet outil relit chaque compte chez Firebase et corrige la fiche.
            Rien n&apos;est modifié tant que vous n&apos;avez pas appliqué. Les fiches créées au club ne sont pas touchées.
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" disabled={connexionsEnCours} onClick={() => void analyserConnexions(false)}
              className="font-body text-sm font-semibold text-blue-700 bg-blue-50 px-4 py-2.5 rounded-lg border border-blue-200 cursor-pointer disabled:opacity-50">
              {connexionsEnCours ? "Analyse…" : "Analyser sans rien changer"}
            </button>
            {connexionsEtat?.aCorriger > 0 && !connexionsEtat?.corrigees && (
              <button type="button" disabled={connexionsEnCours}
                onClick={() => { if (confirm(`Corriger ${connexionsEtat.aCorriger} fiche(s) ?`)) void analyserConnexions(true); }}
                className="font-body text-sm font-semibold text-white bg-blue-600 px-4 py-2.5 rounded-lg border-none cursor-pointer disabled:opacity-50">
                Appliquer aux {connexionsEtat.aCorriger} fiche(s)
              </button>
            )}
          </div>
          {connexionsEtat && (
            <div className="mt-4 font-body text-sm text-slate-700 flex flex-col gap-1">
              {connexionsEtat.erreur ? (
                <span className="text-red-600">{connexionsEtat.erreur}</span>
              ) : (
                <>
                  <span>{connexionsEtat.fichesAvecCompte} fiche(s) rattachée(s) à un compte.</span>
                  {Object.entries(connexionsEtat.repartition || {}).map(([libelle, nb]) => (
                    <span key={libelle} className="text-slate-500 text-xs">· {libelle} : {String(nb)}</span>
                  ))}
                  <span className={connexionsEtat.aCorriger ? "text-orange-700 font-semibold" : "text-green-700"}>
                    {connexionsEtat.corrigees > 0
                      ? `${connexionsEtat.corrigees} fiche(s) corrigée(s).`
                      : connexionsEtat.aCorriger
                        ? `${connexionsEtat.aCorriger} fiche(s) mal étiquetée(s).`
                        : "Toutes les fiches sont justes."}
                  </span>
                  {(connexionsEtat.exemples || []).slice(0, 5).map((ex: string, i: number) => (
                    <span key={i} className="text-slate-400 text-xs">{ex}</span>
                  ))}
                  {connexionsEtat.comptesIntrouvables > 0 && (
                    <span className="text-slate-400 text-xs">{connexionsEtat.comptesIntrouvables} fiche(s) dont le compte n&apos;existe plus chez Firebase : non modifiées.</span>
                  )}
                </>
              )}
            </div>
          )}
        </Card>
      )}

      {maintenanceTab === "test" && (
        <Card padding="md">
          <h3 className="font-body text-base font-semibold text-blue-800 mb-2">🧪 Supprimer les données de test</h3>
          <p className="font-body text-xs text-slate-500 mb-4">
            Supprime uniquement les documents marqués <code className="bg-gray-100 px-1 rounded">_seed: "SEED_2026"</code>.
            Les vraies données ne sont pas affectées.
          </p>
          <button type="button" onClick={async () => {
            if (!confirm("Supprimer toutes les données de test (SEED_2026) ?\n\nLes vraies données restent intactes.")) return;
            const cols = ["families","creneaux","payments","encaissements","forfaits","avoirs","cartes","reservations","equides","passages","fidelite","bonsRecup","payment_declarations","waitlist","activities"];
            let total = 0;
            for (const colName of cols) {
              try {
                const snap = await getDocs(query(collection(db, colName), where("_seed","==","SEED_2026")));
                for (const docSnap of snap.docs) { await deleteDoc(docSnap.ref); total++; }
              } catch(e) { console.error(colName, e); }
            }
            alert(`✅ ${total} documents de test supprimés.`);
          }} className="flex items-center gap-2 font-body text-sm font-semibold text-blue-700 bg-blue-50 px-5 py-2.5 rounded-lg border border-blue-200 cursor-pointer hover:bg-blue-100 border-solid">
            🗑️ Nettoyer les données SEED_2026
          </button>
        </Card>
      )}

      {/* ══ ONGLET HISTORIQUE ══ */}
      {maintenanceTab === "historique" && (
        <Card padding="md">
          <h3 className="font-body text-base font-semibold text-blue-800 mb-2">📋 Historique cavaliers</h3>
          <p className="font-body text-xs text-slate-500 mb-4">
            Efface les notes pédagogiques et/ou l'historique des poneys montés. Les familles et cavaliers restent intacts.
          </p>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={async () => {
              if (!confirm("Effacer les notes pédagogiques de TOUS les cavaliers ?\n\nAction irréversible.")) return;
              const snap = await getDocs(collection(db, "families"));
              let total = 0;
              for (const fam of snap.docs) {
                const data = fam.data() as any;
                const children = (data.children || []).map((ch: any) => ({
                  ...ch, peda: { ...((ch.peda || {})), notes: [], lastNote: null },
                }));
                await updateDoc(doc(db, "families", fam.id), { children });
                total += (data.children || []).length;
              }
              alert(`✅ Notes pédagogiques effacées pour ${total} cavaliers.`);
            }} className="flex items-center gap-2 font-body text-sm font-semibold text-orange-700 bg-orange-50 px-4 py-2.5 rounded-lg border border-orange-200 cursor-pointer hover:bg-orange-100 border-solid">
              <Trash2 size={14}/> Effacer les notes pédagogiques
            </button>
            <button type="button" onClick={async () => {
              if (!confirm("Effacer l'historique des poneys montés de TOUS les cavaliers ?\n\nAction irréversible.")) return;
              const snap = await getDocs(collection(db, "families"));
              let total = 0;
              for (const fam of snap.docs) {
                const data = fam.data() as any;
                const children = (data.children || []).map((ch: any) => ({
                  ...ch,
                  peda: { ...((ch.peda || {})), notes: ((ch.peda?.notes || []) as any[]).map((n: any) => ({ ...n, horseName: null })) },
                }));
                await updateDoc(doc(db, "families", fam.id), { children });
                total += (data.children || []).length;
              }
              alert(`✅ Historique poneys réinitialisé pour ${total} cavaliers.`);
            }} className="flex items-center gap-2 font-body text-sm font-semibold text-orange-700 bg-orange-50 px-4 py-2.5 rounded-lg border border-orange-200 cursor-pointer hover:bg-orange-100 border-solid">
              <Trash2 size={14}/> Effacer l'historique des poneys
            </button>
            <button type="button" onClick={async () => {
              if (!confirm("⚠️ Effacer TOUTES les notes péda ET l'historique poneys ?\n\nAction irréversible.")) return;
              if (!confirm("DERNIÈRE CONFIRMATION — effacer tout l'historique cavaliers ?")) return;
              const snap = await getDocs(collection(db, "families"));
              let total = 0;
              for (const fam of snap.docs) {
                const data = fam.data() as any;
                const children = (data.children || []).map((ch: any) => ({ ...ch, peda: { notes: [], lastNote: null } }));
                await updateDoc(doc(db, "families", fam.id), { children });
                total += (data.children || []).length;
              }
              alert(`✅ Historique complet effacé pour ${total} cavaliers.`);
            }} className="flex items-center gap-2 font-body text-sm font-semibold text-red-600 bg-red-50 px-4 py-2.5 rounded-lg border border-red-200 cursor-pointer hover:bg-red-100 border-solid">
              <Trash2 size={14}/> Tout effacer (notes + poneys)
            </button>
          </div>
        </Card>
      )}

      {/* Données préservées */}
      <Card padding="md">
        <h3 className="font-body text-base font-semibold text-blue-800 mb-2">🟢 Toujours préservé</h3>
        <div className="flex flex-wrap gap-2">
          {["Créneaux planning","Familles & cavaliers","Cavalerie (équidés)","Soins vétérinaires","Registre d'élevage","Activités","Paramètres & tarifs"].map(item => (
            <div key={item} className="font-body text-xs text-green-700 bg-green-50 px-3 py-1.5 rounded-lg">{item}</div>
          ))}
        </div>
      </Card>
    </div>
  );
}
