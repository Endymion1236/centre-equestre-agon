/**
 * Embarque un XML Factur-X dans un PDF existant → fichier hybride Factur-X.
 *
 * Fait :
 *   - pièce jointe `factur-x.xml` (AFRelationship=Data, MIME text/xml),
 *     référencée au catalogue (clé AF) comme l'exige la spec ;
 *   - métadonnées XMP : identification PDF/A-3 (pdfaid part 3, conf. B),
 *     schéma d'extension Factur-X (fx: DocumentType/FileName/Version/
 *     ConformanceLevel EN 16931), titre/date.
 *
 * Limite assumée : la conformité PDF/A-3 STRICTE (polices intégralement
 * embarquées, OutputIntent ICC) dépend du PDF source ; les validateurs
 * lisent le XML embarqué et les métadonnées Factur-X, mais un audit
 * veraPDF pourra signaler le conteneur. À durcir si la PA l'exige.
 */

import { PDFDocument, PDFName, PDFString } from "pdf-lib";

/** Nom imposé de la pièce jointe XML d'un Factur-X. */
export const NOM_PIECE_FACTURX = "factur-x.xml";

function xmpFacturX(title: string): string {
  const now = new Date().toISOString();
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>3</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreateDate>${now}</xmp:CreateDate>
   <xmp:ModifyDate>${now}</xmp:ModifyDate>
   <xmp:CreatorTool>Centre Équestre Agon — plateforme de gestion</xmp:CreatorTool>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
    xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
   <pdfaExtension:schemas>
    <rdf:Bag>
     <rdf:li rdf:parseType="Resource">
      <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
      <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
      <pdfaSchema:prefix>fx</pdfaSchema:prefix>
      <pdfaSchema:property>
       <rdf:Seq>
        <rdf:li rdf:parseType="Resource">
         <pdfaProperty:name>DocumentFileName</pdfaProperty:name>
         <pdfaProperty:valueType>Text</pdfaProperty:valueType>
         <pdfaProperty:category>external</pdfaProperty:category>
         <pdfaProperty:description>Name of the embedded XML invoice file</pdfaProperty:description>
        </rdf:li>
        <rdf:li rdf:parseType="Resource">
         <pdfaProperty:name>DocumentType</pdfaProperty:name>
         <pdfaProperty:valueType>Text</pdfaProperty:valueType>
         <pdfaProperty:category>external</pdfaProperty:category>
         <pdfaProperty:description>INVOICE</pdfaProperty:description>
        </rdf:li>
        <rdf:li rdf:parseType="Resource">
         <pdfaProperty:name>Version</pdfaProperty:name>
         <pdfaProperty:valueType>Text</pdfaProperty:valueType>
         <pdfaProperty:category>external</pdfaProperty:category>
         <pdfaProperty:description>The actual version of the Factur-X data</pdfaProperty:description>
        </rdf:li>
        <rdf:li rdf:parseType="Resource">
         <pdfaProperty:name>ConformanceLevel</pdfaProperty:name>
         <pdfaProperty:valueType>Text</pdfaProperty:valueType>
         <pdfaProperty:category>external</pdfaProperty:category>
         <pdfaProperty:description>The conformance level of the Factur-X data</pdfaProperty:description>
        </rdf:li>
       </rdf:Seq>
      </pdfaSchema:property>
     </rdf:li>
    </rdf:Bag>
   </pdfaExtension:schemas>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
   <fx:DocumentType>INVOICE</fx:DocumentType>
   <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
   <fx:Version>1.0</fx:Version>
   <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

export async function embedFacturX(pdfBytes: Uint8Array | ArrayBuffer, xml: string, invoiceNumber: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);

  // ── 1. Pièce jointe factur-x.xml (AFRelationship Data) ──
  // Écrite à la main plutôt qu'avec doc.attach() (qui range le nom en UTF-16
  // dans l'arbre /EmbeddedFiles) : nom « factur-x.xml » en clair partout,
  // comme le font les outils de référence.
  const octets = new TextEncoder().encode(xml);
  const maintenant = PDFString.fromDate(new Date());
  const fichier = doc.context.flateStream(octets, {
    Type: "EmbeddedFile",
    Subtype: "text/xml",
    Params: { Size: octets.length, CreationDate: maintenant, ModDate: maintenant },
  });
  const fichierRef = doc.context.register(fichier);
  const spec = doc.context.obj({
    Type: "Filespec",
    F: PDFString.of(NOM_PIECE_FACTURX),
    UF: PDFString.of(NOM_PIECE_FACTURX),
    EF: { F: fichierRef, UF: fichierRef },
    Desc: PDFString.of("Factur-X invoice data (EN 16931)"),
    AFRelationship: "Data",
  });
  const specRef = doc.context.register(spec);
  doc.catalog.set(PDFName.of("Names"), doc.context.obj({
    EmbeddedFiles: { Names: [PDFString.of(NOM_PIECE_FACTURX), specRef] },
  }));
  doc.catalog.set(PDFName.of("AF"), doc.context.obj([specRef]));

  // ── 2. Métadonnées XMP Factur-X / PDF-A ──
  const xmp = xmpFacturX(`Facture ${invoiceNumber}`);
  // En octets UTF-8 : passé en texte, pdf-lib tronquait chaque caractère à un
  // octet (« É » de Équestre, marque U+FEFF de l'en-tête xpacket) et le XMP
  // devenait illisible — Super PDP refusait le fichier (26/12/2026).
  const metadataStream = doc.context.stream(new TextEncoder().encode(xmp), {
    Type: "Metadata",
    Subtype: "XML",
  });
  const metadataRef = doc.context.register(metadataStream);
  doc.catalog.set(PDFName.of("Metadata"), metadataRef);

  // Infos document classiques
  doc.setTitle(`Facture ${invoiceNumber}`);
  doc.setSubject("Factur-X (EN 16931)");
  doc.setKeywords(["Factur-X", "facture", invoiceNumber]);

  return doc.save({ useObjectStreams: false });
}
