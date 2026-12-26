/**
 * PDF Factur-X : métadonnées XMP en UTF-8 valide et pièce jointe
 * « factur-x.xml » lisible (26/12/2026 : Super PDP refusait nos fichiers,
 * « Erreur lors de l'extraction du fichier factur-x.xml » — le XMP passé en
 * texte à pdf-lib perdait l'accent de « Équestre » et la marque U+FEFF).
 */
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFRawStream, PDFArray, PDFDict, PDFString, decodePDFRawStream } from "pdf-lib";
import { embedFacturX, NOM_PIECE_FACTURX } from "../../src/lib/facturx-pdf";

let passes = 0;
async function test(nom: string, fn: () => Promise<void>) {
  try { await fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

(async () => {
  const vierge = await PDFDocument.create(); vierge.addPage();
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rsm:CrossIndustryInvoice>Séance équitation</rsm:CrossIndustryInvoice>`;
  const sortie = await embedFacturX(await vierge.save(), xml, "F-2026-0001");
  const doc = await PDFDocument.load(sortie);

  await test("XMP en UTF-8 valide, accents et en-tête xpacket intacts", async () => {
    const meta = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata"))) as PDFRawStream;
    const texte = new TextDecoder("utf-8", { fatal: true }).decode(meta.getContents());
    assert.ok(texte.includes("Équestre"), "accent de Équestre");
    assert.ok(texte.startsWith('<?xpacket begin="\uFEFF"'), "marque U+FEFF");
    assert.ok(texte.includes("<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>"));
  });

  await test("pièce jointe « factur-x.xml » nommée en clair, relation Data, XML retrouvé à l'identique", async () => {
    const names = doc.context.lookup(doc.catalog.get(PDFName.of("Names"))) as PDFDict;
    const ef = doc.context.lookup(names.get(PDFName.of("EmbeddedFiles"))) as PDFDict;
    const arbre = doc.context.lookup(ef.get(PDFName.of("Names"))) as PDFArray;
    const cle = arbre.get(0);
    assert.ok(cle instanceof PDFString, "clé en chaîne littérale, pas en UTF-16 hexadécimal");
    assert.equal((cle as PDFString).decodeText(), NOM_PIECE_FACTURX);
    const spec = doc.context.lookup(arbre.get(1)) as PDFDict;
    assert.equal(String(spec.get(PDFName.of("AFRelationship"))), "/Data");
    const efDict = doc.context.lookup(spec.get(PDFName.of("EF"))) as PDFDict;
    const flux = doc.context.lookup(efDict.get(PDFName.of("F"))) as PDFRawStream;
    assert.equal(String(flux.dict.get(PDFName.of("Subtype"))), "/text#2Fxml");
    assert.equal(new TextDecoder().decode(decodePDFRawStream(flux).decode()), xml);
    const af = doc.context.lookup(doc.catalog.get(PDFName.of("AF"))) as PDFArray;
    assert.equal(af.size(), 1);
  });

  console.log(`\n✅ ${passes} tests passés`);
})();
