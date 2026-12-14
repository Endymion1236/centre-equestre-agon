import { hashCloture, hashEncaissement } from "./compta-hash";

type Recu = Omit<Parameters<typeof hashEncaissement>[0],"previousHash"|"dateIso"> & {
  id:string; dateSecondes?:number; jourParis?:string;
};
type Cloture = Omit<Parameters<typeof hashCloture>[0],"previousClotureHash"|"encaissementHashes"> & {
  encaissementIds:string[]|null; encaissementHashes:string[]|null; hash:string; previousClotureHash?:string|null;
};

const hex = (x:unknown):x is string => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
export async function verifierClotures(clotures:readonly Cloture[], recus:readonly Recu[]) {
  const recusParId=new Map<string,Recu>();
  const recusAmbigus=new Set<string>();
  for (const r of recus) {
    if(recusParId.has(r.id)) recusAmbigus.add(r.id);
    recusParId.set(r.id,r);
  }
  const recusParJour=new Map<string,Set<string>>();
  for (const r of recus) if (r.jourParis) {
    const ids=recusParJour.get(r.jourParis)??new Set<string>();
    ids.add(r.id); recusParJour.set(r.jourParis,ids);
  }
  const numeros=new Map<number,Cloture[]>();
  for (const c of clotures) {
    const group=numeros.get(c.numero)??[]; group.push(c); numeros.set(c.numero,group);
  }
  return Promise.all([...clotures].sort((a,b)=>a.numero-b.numero).map(async c=>{
    const ids=Array.isArray(c.encaissementIds)?c.encaissementIds:null;
    const signatures=Array.isArray(c.encaissementHashes)&&c.encaissementHashes.every(hex)?c.encaissementHashes:null;
    const precedent=c.previousClotureHash;
    const precedentConnu=numeros.get(c.numero-1);
    const numeroOk=Number.isSafeInteger(c.numero)&&c.numero>0;
    const lien=(numeros.get(c.numero)?.length!==1||!numeroOk)?"non_verifiable":
      c.numero===1?(precedent==null||precedent===""?"coherent":"different"):
      precedentConnu?.length!==1||!hex(precedentConnu[0].hash)?"non_verifiable":
      precedent===precedentConnu[0].hash?"coherent":"different";
    const scellable=typeof c.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(c.date)&&numeroOk&&
      hex(c.hash)&&signatures&&Number.isFinite(c.totalGeneral)&&
      c.totauxParMode!==null&&typeof c.totauxParMode==="object"&&!Array.isArray(c.totauxParMode)&&
      Object.values(c.totauxParMode).every(Number.isFinite)&&(precedent==null||precedent===""||hex(precedent));
    const sceau=!scellable?"non_verifiable":
      await hashCloture({...c,encaissementHashes:[...signatures],previousClotureHash:precedent??undefined})===c.hash?"coherent":"different";
    const listeValide=!!ids&&ids.every(id=>typeof id==="string"&&id.length>0)&&new Set(ids).size===ids.length;
    const selection=listeValide?ids.map(id=>recusAmbigus.has(id)?undefined:recusParId.get(id)):null;
    const calculables=selection?.every((r):r is Recu=>!!r&&Number.isSafeInteger(r.dateSecondes)&&
      Math.abs(r.dateSecondes!)<=8_640_000_000_000&&Number.isFinite(r.montant)&&typeof r.mode==="string"&&r.mode.length>0);
    let contenu="non_verifiable";
    if (signatures&&calculables) {
      const calc=await Promise.all(selection!.map(r=>hashEncaissement({
        ...r!,dateIso:new Date(r!.dateSecondes!*1000).toISOString(),previousHash:undefined,
      })));
      const stock=[...signatures].sort();
      contenu=calc.length===stock.length&&calc.sort().every((h,i)=>h===stock[i])?"coherent":"different";
    }
    const idsDansCloture=new Set(ids??[]);
    const nonInclus=listeValide?[...(recusParJour.get(c.date)??[])].filter(id=>!idsDansCloture.has(id)).length:null;
    return {date:c.date,numero:c.numero,lien,sceau,contenu,nonInclus};
  }));
}
