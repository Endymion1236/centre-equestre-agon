"use client";
import { useState } from "react";
import { collection, addDoc, getDocs, query, serverTimestamp, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { emailNormalise, fichesVivantesParEmail, messageFicheExistante } from "@/lib/famille-existante";
import { X, Save, Loader2, Plus, Trash2 } from "lucide-react";
import { emailTemplates } from "@/lib/email-templates";
import { useToast } from "@/components/ui/Toast";
import { authFetch } from "@/lib/auth-fetch";
import { emailValide } from "@/lib/utils";

const galopLevels = ["—", "Poney Bronze", "Poney Argent", "Poney Or", "Bronze", "Argent", "Or", "G1", "G2", "G3", "G4", "G5", "G6", "G7"];

const inputStyle = "w-full px-3 py-2.5 rounded-lg border border-gray-200 font-body text-sm bg-white focus:outline-none focus:border-blue-400";
const labelStyle = "font-body text-[10px] font-semibold text-slate-600 uppercase block mb-1";

// Fléchage famille (mêmes ids que les segments de filtre et FAMILY_TAGS).
// 'etablissement' est ajouté automatiquement pour les asso/collectivités.
const FLECHAGE_OPTIONS = [
  { id: "cavalier_annee", label: "À l’année", emoji: "🏇" },
  { id: "stage", label: "Stages", emoji: "🎯" },
  { id: "passage", label: "Passage", emoji: "👋" },
] as const;

type AccountType = "particulier" | "asso" | "collectivite" | "entreprise";

/** Libellé du champ « raison sociale » selon la structure. */
const LIBELLE_STRUCTURE: Record<Exclude<AccountType, "particulier">, { label: string; placeholder: string; compte: string }> = {
  asso: { label: "Nom de l'association", placeholder: "Ex: Club équestre...", compte: "association" },
  collectivite: { label: "Nom du centre / service", placeholder: "Ex: Centre de loisirs", compte: "collectivité" },
  entreprise: { label: "Raison sociale", placeholder: "Ex: SARL Les Écuries du Bocage", compte: "entreprise" },
};

/** 14 chiffres → SIREN (9 premiers). Vide si le SIRET est incomplet. */
const sirenDepuisSiret = (siret: string) => {
  const digits = siret.replace(/\D/g, "");
  return /^\d{14}$/.test(digits) ? digits.slice(0, 9) : "";
};

interface Props {
  onClose: () => void;
  onDone: () => void;
}

export default function CreateFamilyModal({ onClose, onDone }: Props) {
  const [saving, setSaving] = useState(false);

  // Fermeture avec confirmation si des données ont été saisies
  const hasData = () => {
    return (
      newFamily.lastName.trim() || newFamily.firstName.trim() ||
      newFamily.parentEmail.trim() || newFamily.parentPhone.trim() ||
      newFamily.raisonSociale.trim() ||
      newChildren.some(c => c.firstName.trim() || (c.lastName ?? "").trim())
    );
  };

  const handleClose = () => {
    if (hasData()) {
      if (!confirm("Des informations ont été saisies. Quitter sans enregistrer ?")) return;
    }
    onClose();
  };
  const { toast } = useToast();

  const [newFamily, setNewFamily] = useState({
    civilite: "" as "" | "M." | "Mme",
    parentName: "", parentEmail: "", parentPhone: "", parentPhone2: "",
    lastName: "", firstName: "",
    address: "", zipCode: "", city: "",
    accountType: "particulier" as AccountType,
    raisonSociale: "", structureParente: "", siret: "", referent: "",
  });
  const [newChildren, setNewChildren] = useState<any[]>([{ firstName: "", lastName: null as string | null, birthDate: "", galopLevel: "—" }]);
  const [tags, setTags] = useState<string[]>([]);
  const toggleTag = (id: string) => setTags(t => t.includes(id) ? t.filter(x => x !== id) : [...t, id]);

  const handleCreate = async () => {
    const isValid = newFamily.accountType === "particulier"
      ? (newFamily.lastName.trim() || newFamily.parentName.trim())
      : newFamily.raisonSociale.trim();
    if (!isValid) return;
    // Adresse obligatoire : sans elle, la connexion du parent ne retrouve pas
    // cette fiche et en crée une seconde, vide (compte orphelin).
    if (!emailValide(newFamily.parentEmail)) {
      toast(
        newFamily.parentEmail.trim()
          ? "Cette adresse email ne semble pas valide — vérifiez-la."
          : "L'adresse email est obligatoire : sans elle, la connexion du parent créera une fiche vide en double.",
        "error",
      );
      return;
    }
    setSaving(true);
    try {
      // Pas de seconde fiche à une adresse connue (lib/famille-existante).
      const adresse = emailNormalise(newFamily.parentEmail);
      const existantes = await getDocs(query(collection(db, "families"), where("parentEmail", "in", Array.from(new Set([adresse, newFamily.parentEmail.trim()])))));
      const vivantes = fichesVivantesParEmail(existantes.docs.map(d => ({ id: d.id, ...(d.data() as any) })), adresse);
      if (vivantes.length > 0) {
        toast(messageFicheExistante(vivantes), "error", 12000);
        setSaving(false);
        return;
      }
      // Nom du foyer : sert de valeur par defaut a chaque enfant dont le champ
      // est reste vide. Un nom saisi explicitement (famille recomposee, garde
      // alternee) reste toujours prioritaire. Meme regle que la route
      // /api/admin/inbox-create-family, pour que les deux chemins de creation
      // produisent des fiches identiques.
      const nomFoyer = newFamily.lastName.trim().toUpperCase();
      const children = newChildren
        .filter(c => c.firstName.trim())
        .map(c => ({
          id: `child_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          firstName: c.firstName.trim(),
          lastName: (c.lastName ?? nomFoyer).trim(),
          birthDate: c.birthDate ? new Date(c.birthDate) : null,
          galopLevel: c.galopLevel || "—",
          sanitaryForm: null,
        }));

      // Nom affiché : "DUPONT Marie" si séparé, sinon parentName brut
      const lastName = nomFoyer;
      const firstName = newFamily.firstName.trim();
      const computedName = newFamily.accountType === "particulier"
        ? (lastName && firstName ? `${lastName} ${firstName}` : lastName || firstName || newFamily.parentName.trim())
        : newFamily.accountType === "collectivite" && newFamily.structureParente && newFamily.raisonSociale
          ? `${newFamily.structureParente.trim()} — ${newFamily.raisonSociale.trim()}`
          : newFamily.raisonSociale.trim() || newFamily.parentName.trim();

      const famRef = await addDoc(collection(db, "families"), {
        civilite: newFamily.civilite || null,
        parentName: computedName,
        lastName: lastName || null,
        firstName: firstName || null,
        parentEmail: adresse,
        parentPhone: newFamily.parentPhone.trim(),
        parentPhone2: (newFamily.parentPhone2 || "").trim(),
        address: newFamily.address.trim(),
        zipCode: newFamily.zipCode.trim(),
        city: newFamily.city.trim(),
        accountType: newFamily.accountType,
        tags: newFamily.accountType !== "particulier"
          ? Array.from(new Set([...tags, "etablissement"]))
          : tags,
        ...(newFamily.accountType !== "particulier" && {
          raisonSociale: newFamily.raisonSociale.trim(),
          structureParente: newFamily.structureParente.trim(),
          siret: newFamily.siret.replace(/\s/g, ""),
          // Le SIREN (9 premiers chiffres) est ce que lit la facture
          // électronique (Factur-X) et ce que modifie la fiche ensuite.
          siren: sirenDepuisSiret(newFamily.siret) || null,
          referent: newFamily.referent.trim(),
        }),
        authProvider: "admin", authUid: "",
        children, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });

      if (newFamily.parentEmail.trim()) {
        const emailData = emailTemplates.bienvenueNouvelleFamille({ parentName: computedName });
        authFetch("/api/send-email", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: newFamily.parentEmail.trim(),
            ...emailData,
            context: "admin_bienvenue_famille",
            template: "bienvenueNouvelleFamille",
            // La fiche : c'est d'après elle que le serveur écrit la bienvenue
            // quand c'est un enseignant qui la crée (lib/email-enseignant).
            familyId: famRef.id,
          }),
        }).catch(() => {});
      }

      toast("✅ Famille créée", "success");
      onDone();
      onClose();
    } catch (e) {
      console.error(e);
      toast("Erreur lors de la création", "error");
    }
    setSaving(false);
  };

  const canCreate = (newFamily.accountType === "particulier"
    ? (newFamily.lastName.trim() || newFamily.parentName.trim())
    : newFamily.raisonSociale.trim()) && emailValide(newFamily.parentEmail);

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-12 overflow-y-auto" onClick={handleClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg mx-4 mb-8 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center p-5 border-b border-gray-100">
          <h2 className="font-display text-lg font-bold text-blue-800">Nouvelle famille</h2>
          <button type="button" onClick={handleClose} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center cursor-pointer border-none hover:bg-gray-200"><X size={16}/></button>
        </div>
        <div className="p-5 space-y-5">
          {/* Type de compte */}
          <div>
            <div className="font-body text-xs font-semibold text-blue-500 uppercase tracking-wider mb-3">Type de compte</div>
            <div className="flex gap-2">
              {([["particulier","👤 Particulier"],["asso","🤝 Association"],["collectivite","🏛️ Collectivité"],["entreprise","🏢 Entreprise"]] as const).map(([val, label]) => (
                <button type="button" key={val} onClick={() => setNewFamily(f => ({ ...f, accountType: val }))}
                  className={`flex-1 py-2 px-3 rounded-lg border font-body text-xs font-semibold cursor-pointer transition-all ${newFamily.accountType === val ? "border-blue-500 bg-blue-50 text-blue-700" : "border-gray-200 bg-white text-slate-500"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Infos parent/structure */}
          <div>
            <div className="font-body text-xs font-semibold text-blue-500 uppercase tracking-wider mb-3">
              {newFamily.accountType === "particulier" ? "Parent / responsable" : "Structure"}
            </div>
            <div className="grid grid-cols-1 gap-3">
              {newFamily.accountType === "particulier" ? (
                <div>
                  <div className="mb-3">
                    <label className={labelStyle}>Civilité</label>
                    <div className="flex gap-2">
                      {(["M.", "Mme"] as const).map(c => (
                        <button key={c} type="button" onClick={() => setNewFamily({ ...newFamily, civilite: newFamily.civilite === c ? "" : c })}
                          className={`font-body text-xs px-4 py-2 rounded-lg border cursor-pointer ${newFamily.civilite === c ? "bg-blue-500 text-white border-blue-500" : "bg-white text-gray-600 border-gray-200 hover:border-blue-300"}`}>
                          {c === "M." ? "Monsieur" : "Madame"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelStyle}>Nom de famille *</label>
                      <input className={inputStyle} value={newFamily.lastName}
                        onChange={e => setNewFamily({ ...newFamily, lastName: e.target.value.toUpperCase() })}
                        placeholder="Ex: DUPONT"/>
                    </div>
                    <div>
                      <label className={labelStyle}>Prénom</label>
                      <input className={inputStyle} value={newFamily.firstName}
                        onChange={e => setNewFamily({ ...newFamily, firstName: e.target.value })} placeholder="Ex: Marie"/>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {newFamily.accountType === "collectivite" && (
                    <div>
                      <label className={labelStyle}>Structure parente *</label>
                      <input className={inputStyle} value={newFamily.structureParente}
                        onChange={e => setNewFamily({ ...newFamily, structureParente: e.target.value })}
                        placeholder="Ex: Coutances Mer et Bocage"/>
                    </div>
                  )}
                  <div>
                    <label className={labelStyle}>{LIBELLE_STRUCTURE[newFamily.accountType].label} *</label>
                    <input className={inputStyle} value={newFamily.raisonSociale}
                      onChange={e => setNewFamily({ ...newFamily, raisonSociale: e.target.value })}
                      placeholder={LIBELLE_STRUCTURE[newFamily.accountType].placeholder}/>
                    {newFamily.accountType === "collectivite" && newFamily.structureParente && newFamily.raisonSociale && (
                      <div className="font-body text-[10px] text-green-600 mt-1">
                        → <strong>{newFamily.structureParente} — {newFamily.raisonSociale}</strong>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className={labelStyle}>
                      SIRET {newFamily.accountType === "entreprise"
                        ? <span className="text-slate-400 font-normal">(requis pour la facture électronique)</span>
                        : <span className="text-slate-400 font-normal">(optionnel)</span>}
                    </label>
                    <input className={inputStyle} value={newFamily.siret} inputMode="numeric"
                      onChange={e => setNewFamily({ ...newFamily, siret: e.target.value })} placeholder="123 456 789 00012"/>
                    {newFamily.siret.trim() && !sirenDepuisSiret(newFamily.siret) && (
                      <p className="font-body text-[10px] text-orange-500 mt-1">Un SIRET fait 14 chiffres : sans lui, la facture ne pourra pas être routée vers cette structure.</p>
                    )}
                  </div>
                  <div>
                    <label className={labelStyle}>Référent</label>
                    <input className={inputStyle} value={newFamily.referent}
                      onChange={e => setNewFamily({ ...newFamily, referent: e.target.value })} placeholder="Marie Dupont"/>
                  </div>
                </>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelStyle}>Email *</label>
                  <input type="email" className={inputStyle} value={newFamily.parentEmail}
                    onChange={e => setNewFamily({ ...newFamily, parentEmail: e.target.value })} placeholder="exemple@email.com"/>
                  {!emailValide(newFamily.parentEmail) && (
                    <p className="font-body text-[10px] text-slate-400 mt-1">
                      Obligatoire : c&apos;est elle qui rattache le compte de connexion du parent à cette fiche.
                    </p>
                  )}
                </div>
                <div>
                  <label className={labelStyle}>Téléphone</label>
                  <input type="tel" className={inputStyle} value={newFamily.parentPhone}
                    onChange={e => setNewFamily({ ...newFamily, parentPhone: e.target.value })} placeholder="06 00 00 00 00"/>
                </div>
                <div>
                  <label className={labelStyle}>Téléphone 2 <span className="text-slate-400 font-normal">(optionnel)</span></label>
                  <input type="tel" className={inputStyle} value={newFamily.parentPhone2 || ""}
                    onChange={e => setNewFamily({ ...newFamily, parentPhone2: e.target.value })} placeholder="Autre parent / contact"/>
                </div>
              </div>
              <div>
                <label className={labelStyle}>Adresse</label>
                <input className={inputStyle} value={newFamily.address}
                  onChange={e => setNewFamily({ ...newFamily, address: e.target.value })} placeholder="12 rue des Écuries"/>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelStyle}>Code postal</label>
                  <input className={inputStyle} value={newFamily.zipCode}
                    onChange={e => setNewFamily({ ...newFamily, zipCode: e.target.value })} placeholder="50230"/>
                </div>
                <div>
                  <label className={labelStyle}>Ville</label>
                  <input className={inputStyle} value={newFamily.city}
                    onChange={e => setNewFamily({ ...newFamily, city: e.target.value })} placeholder="Agon-Coutainville"/>
                </div>
              </div>
            </div>
          </div>

          {/* Fléchage */}
          <div>
            <div className="font-body text-xs font-semibold text-blue-500 uppercase tracking-wider mb-2">Fléchage <span className="text-slate-400 font-normal normal-case">(optionnel)</span></div>
            <div className="flex flex-wrap gap-2">
              {FLECHAGE_OPTIONS.map(opt => {
                const on = tags.includes(opt.id);
                return (
                  <button key={opt.id} type="button" onClick={() => toggleTag(opt.id)}
                    className={`font-body text-xs px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${on ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200 hover:border-blue-300"}`}>
                    {opt.emoji} {opt.label}
                  </button>
                );
              })}
            </div>
            {newFamily.accountType !== "particulier" && (
              <p className="font-body text-[11px] text-slate-400 mt-1.5">🏫 « Établissement » sera ajouté automatiquement (compte {LIBELLE_STRUCTURE[newFamily.accountType].compte}).</p>
            )}
          </div>

          {/* Cavaliers */}
          <div>
            <div className="font-body text-xs font-semibold text-blue-500 uppercase tracking-wider mb-1">
              Cavaliers {newFamily.accountType !== "particulier" && <span className="text-slate-400 font-normal normal-case">(optionnel)</span>}
            </div>
            {newChildren.map((child, i) => (
              <div key={i} className="flex flex-col gap-2 mb-3 p-3 bg-sand rounded-lg">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    {i === 0 && <label className={labelStyle}>Prénom *</label>}
                    <input className={inputStyle} value={child.firstName}
                      onChange={e => { const up = [...newChildren]; up[i].firstName = e.target.value; setNewChildren(up); }}
                      placeholder="Prénom"/>
                  </div>
                  <div>
                    {i === 0 && <label className={labelStyle}>Nom de famille</label>}
                    <input className={inputStyle}
                      value={child.lastName ?? newFamily.lastName.trim().toUpperCase()}
                      onChange={e => {
                        const up = [...newChildren];
                        up[i].lastName = e.target.value;
                        setNewChildren(up);
                      }}
                      placeholder="Nom"/>
                  </div>
                  <div>
                    {i === 0 && <label className={labelStyle}>Date de naissance</label>}
                    <input type="date" min="1920-01-01" max={new Date().toISOString().slice(0, 10)} className={inputStyle} value={child.birthDate}
                      onChange={e => { const up = [...newChildren]; up[i].birthDate = e.target.value; setNewChildren(up); }}/>
                  </div>
                  <div>
                    {i === 0 && <label className={labelStyle}>Niveau</label>}
                    <select className={inputStyle} value={child.galopLevel}
                      onChange={e => { const up = [...newChildren]; up[i].galopLevel = e.target.value; setNewChildren(up); }}>
                      {galopLevels.map(g => <option key={g} value={g}>{g === "—" ? "Débutant" : g}</option>)}
                    </select>
                  </div>
                </div>
                {newChildren.length > 1 && (
                  <button type="button" onClick={() => setNewChildren(newChildren.filter((_, j) => j !== i))}
                    className="w-8 h-10 rounded-lg bg-red-50 text-red-400 flex items-center justify-center border-none cursor-pointer hover:bg-red-100">
                    <Trash2 size={14}/>
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setNewChildren([...newChildren, { firstName: "", lastName: null, birthDate: "", galopLevel: "—" }])}
              className="font-body text-xs text-blue-500 bg-transparent border-none cursor-pointer flex items-center gap-1 mt-2">
              <Plus size={14}/> Ajouter un cavalier
            </button>
          </div>
        </div>
        <div className="flex justify-end gap-3 p-5 border-t border-gray-100">
          <button type="button" onClick={handleClose} className="font-body text-sm text-slate-600 bg-white px-4 py-2.5 rounded-lg border border-gray-200 cursor-pointer">Annuler</button>
          <button type="button" onClick={handleCreate} disabled={saving || !canCreate}
            className="flex items-center gap-2 font-body text-sm font-semibold text-white bg-blue-500 px-5 py-2.5 rounded-lg border-none cursor-pointer hover:bg-blue-600 disabled:opacity-50">
            {saving ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>} Créer la famille
          </button>
        </div>
      </div>
    </div>
  );
}
