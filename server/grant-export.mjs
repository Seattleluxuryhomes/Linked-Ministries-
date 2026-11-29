/* grant-export.mjs — a project as a document the person can download. Built here, with no extra package:
   a stored zip for the word processor, and a plain text page for a reader. */

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStore(files) {
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const data = Buffer.from(f.data); const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    parts.push(local, name, data); central.push(cen, name); offset += local.length + name.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

const xml = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function documentXml(project) {
  const blocks = [];
  blocks.push(`<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${xml(project.title)}</w:t></w:r></w:p>`);
  for (const line of factLines(project)) blocks.push(`<w:p><w:r><w:t>${xml(line)}</w:t></w:r></w:p>`);
  for (const s of project.sections || []) {
    blocks.push(`<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${xml(s.heading)}</w:t></w:r></w:p>`);
    const body = String(s.body || "").split(/\n/);
    for (const line of body.length ? body : [""]) blocks.push(`<w:p><w:r><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`);
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${blocks.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
}

export function factLines(project) {
  const out = [];
  if (project.funder) out.push("Funder: " + project.funder);
  if (project.deadline_note) out.push(project.deadline_note);
  else if (project.deadline) out.push("Due " + project.deadline);
  if (project.urgent) out.push("Urgent priority.");
  if (project.award_note) out.push(project.award_note);
  if (project.eligibility) out.push(project.eligibility);
  if (project.requirements) out.push(project.requirements);
  if (project.official_url) out.push(project.official_url);
  return out;
}

/** a .docx buffer (a zip of the document) */
export function toDocx(project) {
  const doc = Buffer.from(documentXml(project), "utf8");
  const types = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`, "utf8");
  const rels = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`, "utf8");
  const wrels = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`, "utf8");
  return zipStore([
    { name: "[Content_Types].xml", data: types },
    { name: "_rels/.rels", data: rels },
    { name: "word/document.xml", data: doc },
    { name: "word/_rels/document.xml.rels", data: wrels },
  ]);
}

function win(s) {
  return String(s == null ? "" : s).replace(/[^\x20-\x7e]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function wrap(s, n = 90) {
  const words = String(s || "").split(/\s+/).filter(Boolean); const lines = []; let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (next.length > n && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

/** a one-font text document, several pages if it needs them */
export function toPdf(project) {
  const lines = [];
  lines.push(project.title || "Grant");
  lines.push("");
  for (const l of factLines(project)) lines.push(...wrap(l));
  lines.push("");
  for (const s of project.sections || []) {
    lines.push(s.heading || "");
    for (const raw of String(s.body || "").split(/\n/)) lines.push(...wrap(raw));
    lines.push("");
  }
  const pageLines = [];
  for (let i = 0; i < lines.length; i += 46) pageLines.push(lines.slice(i, i + 46));
  if (!pageLines.length) pageLines.push([""]);
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds = []; const contentIds = [];
  for (const chunk of pageLines) {
    const cmds = ["BT /F1 12 Tf 54 760 Td 16 TL"];
    chunk.forEach((line, i) => { cmds.push(`(${win(line)}) Tj`); if (i < chunk.length - 1) cmds.push("T*"); });
    cmds.push("ET");
    const stream = cmds.join("\n");
    contentIds.push(add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`));
    pageIds.push(null);
  }
  const pagesIdSpot = objects.length + pageLines.length + 1;
  for (let i = 0; i < pageLines.length; i++) {
    pageIds[i] = add(`<< /Type /Page /Parent ${pagesIdSpot} 0 R /MediaBox [0 0 612 792] /Contents ${contentIds[i]} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
  }
  const kids = pageIds.map((id) => id + " 0 R").join(" ");
  const pages = add(`<< /Type /Pages /Count ${pageIds.length} /Kids [${kids}] >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pages} 0 R >>`);
  let out = "%PDF-1.4\n"; const offs = [0];
  for (let i = 0; i < objects.length; i++) { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) out += String(offs[i]).padStart(10, "0") + " 00000 n \n";
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "utf8");
}

export function fileSlug(title) {
  const s = String(title || "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return s || "grant";
}
