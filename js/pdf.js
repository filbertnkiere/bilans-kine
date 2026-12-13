// Génération PDF A4 sans dépendance (Helvetica, encodage WinAnsi).
import { SILHOUETTE } from './body.js';
import { ZONES } from './templates.js';

const W = 595, H = 842, M = 48;

// Largeurs Helvetica des caractères 32 à 126, en millièmes.
const WIDTHS = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const SPECIAL = { '€': 128, '…': 133, 'Œ': 140, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, 'œ': 156 };
const REPLACE = { '→': '->', '≥': '>=', '≤': '<=', '−': '-', ' ': ' ' };

const clean = s => String(s ?? '').replace(/[→≥≤− ]/g, c => REPLACE[c]).normalize('NFC');

function width(s, size, bold) {
  let w = 0;
  for (const c of s) {
    const base = c.normalize('NFD').charCodeAt(0);
    w += WIDTHS[base - 32] ?? 556;
  }
  return w * size / 1000 * (bold ? 1.08 : 1);
}

function literal(s) {
  let out = '';
  for (const c of s) {
    let code = SPECIAL[c] ?? c.charCodeAt(0);
    if (code > 255 || code < 32) code = 63;
    const ch = String.fromCharCode(code);
    out += '()\\'.includes(ch) ? '\\' + ch : ch;
  }
  return out;
}

function wrap(s, size, bold, max) {
  const lines = [];
  for (const para of clean(s).split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (width(next, size, bold) <= max) { line = next; continue; }
      if (line) lines.push(line);
      while (width(word, size, bold) > max) {
        let n = word.length - 1;
        while (n > 1 && width(word.slice(0, n), size, bold) > max) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

// Convertit un chemin SVG absolu (M, L, C, Z) en opérateurs PDF.
function pathOps(d, map) {
  const tokens = d.match(/[MLCZ]|-?\d+(\.\d+)?/g);
  let i = 0, cmd = '', out = '';
  const pt = () => map(+tokens[i++], +tokens[i++]).map(n => n.toFixed(1)).join(' ');
  while (i < tokens.length) {
    if (/[MLCZ]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'Z') { out += 'h '; continue; }
    if (cmd === 'M') { out += `${pt()} m `; cmd = 'L'; }
    else if (cmd === 'L') out += `${pt()} l `;
    else out += `${pt()} ${pt()} ${pt()} c `;
  }
  return out;
}

class Doc {
  constructor() { this.pages = []; this.addPage(); }
  addPage() { this.ops = []; this.pages.push(this.ops); this.y = H - M; }
  need(h) { if (this.y - h < M) this.addPage(); }
  text(s, x, y, { size = 10, bold = false, gray = 0 } = {}) {
    this.ops.push(`BT ${gray} g /F${bold ? 2 : 1} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${literal(clean(s))}) Tj ET`);
  }
  para(s, { size = 10, bold = false, gray = 0, x = M, max = W - 2 * M, gap = 3 } = {}) {
    for (const line of wrap(s, size, bold, max)) {
      this.need(size + gap);
      this.y -= size + gap;
      this.text(line, x, this.y, { size, bold, gray });
    }
  }
  rule(gray = 0.8) {
    this.ops.push(`${gray} G 0.7 w ${M} ${this.y.toFixed(1)} m ${W - M} ${this.y.toFixed(1)} l S`);
  }
  heading(s) {
    this.need(60);
    this.y -= 14;
    this.para(s, { size: 12, bold: true });
    this.y -= 5;
    this.rule();
    this.y -= 3;
  }
  bytes() {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      null,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ];
    const kids = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const n = objects.length + 1;
      kids.push(`${n} 0 R`);
      objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${n + 1} 0 R >>`);
      objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    }
    objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets = objects.map((o, i) => {
      const at = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return at;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
      offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Uint8Array.from(out, c => c.charCodeAt(0));
  }
}

export const frDate = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
export const zoneLabel = b => (ZONES.find(z => z.id === b.zone)?.name || 'Bilan') + (b.side ? ` (${b.side.toLowerCase()})` : '');

export function formatValue(field, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return '';
  const unit = field.unit ? (field.unit === '°' ? '°' : ' ' + field.unit) : '';
  if (field.type.endsWith('_lr') || field.type.startsWith('lr_')) {
    const suffix = field.type === 'lr_force' ? '/5' : unit;
    return [['D', v.d], ['G', v.g]].filter(([, x]) => x !== undefined && x !== '')
      .map(([k, x]) => `${k} : ${x}${suffix}`).join(' | ');
  }
  if (field.type === 'multi') return v.join(', ');
  if (field.type === 'eva') return `${v}/10`;
  return String(v) + unit;
}

function bodyDrawing(doc, marks) {
  const scale = 0.36, h = 446 * scale;
  doc.need(h + 24);
  const top = doc.y - 6;
  ['face', 'dos'].forEach((view, i) => {
    const left = M + 40 + i * 130;
    const map = mirror => (x, y) => [left + (mirror ? 200 - x : x) * scale, top - y * scale];
    doc.ops.push(`0.88 g ${pathOps(SILHOUETTE, map(false))} f ${pathOps(SILHOUETTE, map(true))} f`);
    const [cx, cy] = map(false)(100, 37);
    const circle = (x, y, r) => {
      const k = r * 0.5523;
      return `${x + r} ${y} m ${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r} c ${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y} c ` +
        `${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r} c ${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y} c h`;
    };
    doc.ops.push(`0.88 g ${circle(cx, cy, 20 * scale)} f`);
    for (const m of marks.filter(m => m.v === view)) {
      const [x, y] = map(false)(+m.x, +m.y);
      doc.ops.push(`0.8 0.15 0.15 rg ${circle(x, y, 9 * scale)} f`);
    }
    doc.text(view === 'face' ? 'Face' : 'Dos', left + 100 * scale - 10, top - h - 10, { size: 9, gray: 0.4 });
  });
  doc.y = top - h - 16;
}

function evolution(doc, bilan, all) {
  const series = all
    .filter(b => b.patientId === bilan.patientId && b.zone === bilan.zone && b.side === bilan.side && b.date <= bilan.date && (b.status === 'termine' || b.id === bilan.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created))
    .slice(-4);
  if (series.length < 2) return;
  const fields = bilan.template.sections.flatMap(s => s.fields).filter(f => ['eva', 'num', 'lr_num', 'lr_force'].includes(f.type));
  const rows = fields.filter(f => series.some(b => formatValue(f, b.values[f.id])));
  if (!rows.length) return;
  doc.heading('Évolution');
  const col = (W - 2 * M - 150) / series.length;
  const row = (label, cells, bold) => {
    const wrapped = [label, ...cells].map((c, i) => wrap(c, 9, bold, (i ? col : 150) - 6));
    const lines = Math.max(...wrapped.map(w => w.length));
    doc.need(lines * 12 + 4);
    wrapped.forEach((w, i) => w.forEach((line, j) => doc.text(line, i ? M + 150 + (i - 1) * col : M, doc.y - 12 * (j + 1), { size: 9, bold })));
    doc.y -= lines * 12 + 4;
  };
  row('', series.map(b => frDate(b.date)), true);
  for (const f of rows) row(f.label, series.map(b => formatValue(f, b.values[f.id]) || '-'), false);
}

function writeBilan(doc, { bilan, patient, profile, all }) {
  doc.para(`${profile.name || 'Nom du praticien'}, ${profile.title}`, { bold: true, size: 11 });
  for (const line of [profile.cabinet, profile.address, [profile.phone, profile.email].filter(Boolean).join(' - '), profile.rpps && `N° RPPS / ADELI : ${profile.rpps}`].filter(Boolean)) {
    doc.para(line, { size: 9, gray: 0.35 });
  }
  doc.y -= 16;
  doc.para(`Bilan ${bilan.type.toLowerCase()} - ${zoneLabel(bilan)}`, { size: 16, bold: true });
  doc.y -= 2;
  doc.para(`Patient : ${patient.prenom} ${patient.nom}` + (patient.naissance ? `, né(e) le ${frDate(patient.naissance)}` : ''), { size: 11 });
  doc.para(`Date du bilan : ${frDate(bilan.date)}` + (patient.medecin ? `    Médecin prescripteur : ${patient.medecin}` : ''), { size: 10, gray: 0.35 });
  if (bilan.status !== 'termine') doc.para('DOCUMENT PROVISOIRE : bilan non terminé', { size: 11, bold: true });

  for (const section of bilan.template.sections) {
    const filled = section.fields.map(f => [f, formatValue(f, bilan.values[f.id])]).filter(([, v]) => v);
    const marks = section.id === 'douleur' && bilan.marks.length;
    if (!filled.length && !marks) continue;
    doc.heading(section.name);
    if (marks) bodyDrawing(doc, bilan.marks);
    for (const [f, v] of filled) {
      if (f.type === 'long') {
        doc.para(f.label, { bold: true });
        doc.para(v);
        doc.y -= 4;
        continue;
      }
      const left = wrap(f.label, 10, true, 180), right = wrap(v, 10, false, W - 2 * M - 195);
      const n = Math.max(left.length, right.length);
      doc.need(n * 13 + 3);
      left.forEach((l, i) => doc.text(l, M, doc.y - 13 * (i + 1), { bold: true }));
      right.forEach((l, i) => doc.text(l, M + 195, doc.y - 13 * (i + 1)));
      doc.y -= n * 13 + 3;
    }
  }
  evolution(doc, bilan, all);
  doc.need(70);
  doc.y -= 26;
  doc.para('Signature :', { gray: 0.35 });
}

// items : [{ bilan, patient, profile, all }] ; un bilan par page de départ.
export function makePdf(items) {
  const doc = new Doc();
  items.forEach((item, i) => { if (i) doc.addPage(); writeBilan(doc, item); });
  return doc.bytes();
}
