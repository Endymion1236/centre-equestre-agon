import { test } from "node:test";
import { equal, deepEqual } from "node:assert/strict";
import { resumerCommandesSansLien as resume, natureCommandeSansLien as n } from "../../src/lib/diagnostic-commandes-zero";
const zero = {status:"paid", totalTTC:0, paidAmount:0, paymentMode:"offert", paymentRef:"", isFree:true};
test("une inscription offerte explicitement marquée n’attend pas de règlement", () => equal(n(zero), "offert"));
test("une inscription établissement n’est pas assimilée à une gratuité", () => {
  equal(n({...zero, paymentMode:"institutionnel", isFree:undefined, isInstitutional:true}), "institutionnel_facturation_separee");
});
test("absence de montant, montant non nul et référence de règlement restent à vérifier", () => {
  for (const l of [{paidAmount:undefined}, {paidAmount:"0"}, {paidAmount:1}, {totalTTC:1}, {paymentRef:"CAWL-R1"}, {status:"partial"}])
    equal(n({...zero,...l}), "a_verifier");
});
test("zéro seul ou marquage contradictoire ne suffit pas", () => {
  for (const l of [{isFree:undefined}, {isInstitutional:true}, {paymentMode:"institutionnel"}, {paymentMode:"cb_online"}])
    equal(n({...zero,...l}), "a_verifier");
});

test("le résumé ne renvoie que trois compteurs et garde les dossiers incomplets", () => {
  deepEqual(resume([zero, {...zero, paymentMode:"institutionnel", isFree:undefined, isInstitutional:true},
    {...zero, totalTTC:undefined}, {...zero, isFree:false}, {...zero, totalTTC:50, paidAmount:50}]),
    { offertes:1, institutionnelles:1, aVerifier:3 });
});
