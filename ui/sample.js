/* ---------- Sample page, built here so there is something to try ---------- */

function samplePdf() {
  const text = [
    [20, 'How base editing changes one letter of DNA'], [11, 'Sample page'],
    [12, 'Base editing is a form of genome editing that rewrites a single nucleotide without cutting both strands of the double helix. A base editor joins a Cas9 nickase to a deaminase enzyme. A guide RNA steers the complex to a matching protospacer, which must sit beside a short protospacer adjacent motif, or PAM.'],
    [12, 'Once bound, the complex opens the DNA into an R-loop and exposes a few bases of single-stranded DNA. In a cytosine base editor, the deaminase converts cytosine to uracil, which the cell reads as thymine. An attached uracil glycosylase inhibitor stops base excision repair from undoing the change. The nickase then cuts the unedited strand, so mismatch repair copies the edit across.'],
    [12, 'Because no double-strand break is made, fewer indels arise than with nuclease editing. Two problems remain. Bystander edits alter neighbouring bases inside the editing window, and off-target deamination can occur elsewhere in the genome or the transcriptome. Amplicon sequencing is commonly used to measure both.']
  ];
  const cx = document.createElement('canvas').getContext('2d');
  let y = 720, out = 'BT\n';
  for (const [size, para] of text) {
    cx.font = size + 'px "Times New Roman",Times,serif';
    let line = '';
    const put = () => { out += `/F1 ${size} Tf 1 0 0 1 72 ${y} Tm (${line.replace(/[()\\]/g, '\\$&')}) Tj\n`; y -= size * 1.45; };
    for (const w of para.split(' ')) {
      if (line && cx.measureText(line + ' ' + w).width > 460) { put(); line = w; } else line += (line ? ' ' : '') + w;
    }
    put(); y -= 12;
  }
  out += 'ET';
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${out.length}>>stream\n${out}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Times-Roman>>'];
  let s = '%' + 'PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const x = s.length;
  s += `xref\n0 6\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return new TextEncoder().encode(s);
}
const SAMPLE = [
  ['base editing', 'Changing one DNA letter chemically, without cutting through the whole molecule.'],
  ['genome editing', 'Deliberately altering the DNA sequence inside a living cell.'],
  ['nucleotide', 'One building block of DNA or RNA: a sugar, a phosphate and a base.'],
  ['strand', 'One of the two paired chains of nucleotides in DNA.'],
  ['double helix', 'The twisted-ladder shape formed by two paired DNA strands.'],
  ['base editor', 'Engineered protein that finds a DNA site and converts one base to another.'],
  ['Cas9 nickase', 'Cas9 altered to cut only one of the two DNA strands.'],
  ['Cas9', 'Bacterial enzyme that cuts DNA at a site chosen by a guide RNA.'],
  ['nickase', 'Enzyme that cuts one strand of DNA rather than both.'],
  ['deaminase', 'Enzyme that removes an amine group, turning one base into another.'],
  ['enzyme', 'Protein that speeds up a specific chemical reaction.'],
  ['guide RNA', 'Short RNA whose sequence leads Cas9 to the matching DNA.'],
  ['protospacer adjacent motif', 'Short DNA sequence beside the target that Cas9 needs in order to bind.'],
  ['protospacer', 'The stretch of target DNA that matches the guide RNA.'],
  ['PAM', 'Protospacer adjacent motif: the short sequence Cas9 needs next to its target.'],
  ['R-loop', 'Structure in which RNA pairs with one DNA strand and pushes the other out.'],
  ['single-stranded DNA', 'DNA with its partner strand separated, leaving the bases exposed.'],
  ['cytosine base editor', 'Base editor that turns a C\u00b7G pair into T\u00b7A.'],
  ['cytosine', 'The DNA base C, which normally pairs with guanine.'],
  ['uracil glycosylase inhibitor', 'Small protein that blocks the enzyme that removes uracil from DNA.'],
  ['uracil', 'The base U, normal in RNA but treated as damage in DNA.'],
  ['thymine', 'The DNA base T, which pairs with adenine.'],
  ['base excision repair', 'Cell process that cuts out and replaces a single damaged base.'],
  ['mismatch repair', 'Cell process that corrects wrongly paired bases, using one strand as the template.'],
  ['double-strand break', 'A cut through both DNA strands at the same place.'],
  ['indel', 'Small insertion or deletion of DNA letters.'],
  ['nuclease', 'Enzyme that cuts DNA or RNA.'],
  ['bystander edit', 'Unwanted change to a nearby base of the same type as the target.'],
  ['editing window', 'The few positions in the target that the deaminase can reach.'],
  ['off-target', 'Happening at a site other than the intended one.'],
  ['deamination', 'Chemical removal of an amine group from a base.'],
  ['transcriptome', 'All the RNA molecules present in a cell.'],
  ['genome', 'The complete DNA of an organism.'],
  ['amplicon sequencing', 'Copying one chosen DNA region many times, then reading its sequence.']
];
