import * as store from './store.js';
import { ZONES, FIELD_TYPES, defaultTemplate } from './templates.js';
import { bodySvg } from './body.js';
import { makePdf, frDate, zoneLabel, formatValue } from './pdf.js';

const root = document.getElementById('app');
const dialog = document.getElementById('dialog');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();
const STATUS = { brouillon: 'Brouillon', encours: 'En cours', termine: 'Terminé' };

let ui = freshUi();
function freshUi() {
  return { view: 'bilans', filter: 'tous', search: '', select: false, selected: new Set(), patientId: null, group: 'Tous', bilanId: null, section: 0, bodyView: 'dos', draft: null, zone: 'lombaire', tplSection: 0 };
}

const patientOf = id => store.data.patients.find(p => p.id === id);
const bilanOf = id => store.data.bilans.find(b => b.id === id);
const fullName = p => p ? `${p.prenom} ${p.nom}`.trim() : 'Patient supprimé';
const template = zone => store.data.templates[zone] || defaultTemplate(zone);
const sortedBilans = list => [...list].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));

function go(view, extra = {}) {
  Object.assign(ui, { view, search: '', select: false }, extra);
  ui.selected = new Set();
  render();
  scrollTo(0, 0);
}

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3500);
}

function persist() {
  return store.save().catch(() => toast('Enregistrement impossible : libérez de l\'espace puis sauvegardez.'));
}

/* ---------- Dialogues ---------- */

function modal(html, onSubmit) {
  dialog.innerHTML = `<form method="dialog">${html}<p class="error" hidden></p></form>`;
  const form = dialog.querySelector('form');
  form.onsubmit = async e => {
    e.preventDefault();
    if (e.submitter?.value === 'cancel') return dialog.close();
    const button = e.submitter;
    if (button) button.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)), e.submitter?.value);
    } catch (err) {
      const p = form.querySelector('.error');
      p.textContent = err.message;
      p.hidden = false;
    }
    if (button) button.disabled = false;
  };
  if (!dialog.open) dialog.showModal();
}

const actions = (label, danger) => `<div class="dialog-actions"><button value="cancel" formnovalidate class="ghost">Annuler</button><button value="ok" class="${danger ? 'danger' : 'primary'}">${label}</button></div>`;

function confirmDialog(title, message, label, onOk) {
  modal(`<h2>${esc(title)}</h2><p>${esc(message)}</p>${actions(label, true)}`, async () => { dialog.close(); await onOk(); });
  // Le bouton dangereux ne doit pas être le choix par défaut.
  dialog.querySelector('[value=cancel]').focus();
}

// iOS n'autorise le partage que juste après un toucher : on prépare le fichier, puis on propose le bouton.
function offerFiles(title, files, onDone) {
  const canShare = navigator.canShare?.({ files });
  modal(`<h2>${esc(title)}</h2>
    <ul class="files">${files.map(f => `<li>${esc(f.name)}</li>`).join('')}</ul>
    <div class="dialog-actions"><button value="cancel" class="ghost">Fermer</button>
    <button value="download" class="${canShare ? 'ghost' : 'primary'}">Télécharger</button>
    ${canShare ? '<button value="share" class="primary">Partager / enregistrer</button>' : ''}</div>`,
  async (_, how) => {
    if (how === 'share') {
      try { await navigator.share({ files }); }
      catch (e) { if (e.name === 'AbortError') return; throw new Error('Le partage a échoué. Utilisez Télécharger.'); }
    } else {
      for (const file of files) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
    }
    dialog.close();
    onDone?.();
    render();
  });
}

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bilan';

function exportPdf(ids, merged) {
  const items = ids.map(bilanOf).filter(Boolean).map(bilan => ({ bilan, patient: patientOf(bilan.patientId), profile: store.data.profile, all: store.data.bilans }));
  if (!items.length) return toast('Cochez au moins un bilan.');
  const name = it => `${slug(fullName(it.patient))}_${slug(it.bilan.type)}_${it.bilan.zone}_${it.bilan.date}`;
  const pdf = (list, filename) => new File([makePdf(list)], filename, { type: 'application/pdf' });
  const used = new Map();
  const files = merged && items.length > 1
    ? [pdf(items, `bilans_${today()}.pdf`)]
    : items.map(it => {
      const base = name(it), n = (used.get(base) || 0) + 1;
      used.set(base, n);
      return pdf([it], `${base}${n > 1 ? '_' + n : ''}.pdf`);
    });
  offerFiles(files.length > 1 ? `${files.length} PDF prêts` : 'PDF prêt', files, () => {
    items.forEach(it => { it.bilan.exported = now(); });
    persist();
    if (ui.select) { ui.select = false; ui.selected.clear(); }
  });
}

function patientDialog(patient, then) {
  const p = patient || {};
  const input = (name, label, type = 'text', required = false) => `<label>${label}<input name="${name}" type="${type}" value="${esc(p[name])}" ${required ? 'required' : ''} autocomplete="off"></label>`;
  modal(`<h2>${patient ? 'Modifier le patient' : 'Nouveau patient'}</h2>
    <div class="cols">${input('prenom', 'Prénom', 'text', true)}${input('nom', 'Nom', 'text', true)}</div>
    ${input('naissance', 'Date de naissance', 'date')}
    ${input('motif', 'Motif (ex. lombalgie)')}
    ${input('medecin', 'Médecin prescripteur')}
    ${actions('Enregistrer')}`, async values => {
    const target = patient || { id: store.uid() };
    Object.assign(target, values, { updated: now() });
    if (!patient) store.data.patients.push(target);
    await persist();
    dialog.close();
    then(target);
  });
}

function startBilan(patientId) {
  if (patientId) return go('zone', { draft: newDraft(patientId) });
  if (!store.data.patients.length) return patientDialog(null, p => startBilan(p.id));
  const list = [...store.data.patients].sort((a, b) => a.nom.localeCompare(b.nom));
  modal(`<h2>Pour quel patient ?</h2>
    <label>Patient<select name="id">${list.map(p => `<option value="${esc(p.id)}">${esc(p.nom)} ${esc(p.prenom)}</option>`).join('')}<option value="">+ Nouveau patient</option></select></label>
    ${actions('Continuer')}`, ({ id }) => {
    dialog.close();
    if (id) startBilan(id);
    else patientDialog(null, p => startBilan(p.id));
  });
}

function newDraft(patientId) {
  const last = sortedBilans(store.data.bilans.filter(b => b.patientId === patientId))[0];
  const zone = last?.zone || 'lombaire';
  return { patientId, zone, side: last?.side || '', type: last ? 'Intermédiaire' : 'Initial', date: today() };
}

/* ---------- Écrans ---------- */

function shell(active, content) {
  const tabs = [['bilans', 'Bilans'], ['patients', 'Patients'], ['sauvegarde', 'Sauvegarde'], ['reglages', 'Réglages']];
  return `<nav><span class="logo">Bilans kiné</span>
    ${tabs.map(([id, label]) => `<button class="tab ${active === id ? 'on' : ''}" data-a="nav" data-v="${id}">${label}</button>`).join('')}
    <button class="tab lock" data-a="lock">Verrouiller</button></nav>${content}`;
}

function backupDue() {
  const { lastBackup, reminderDays, bilans } = store.data;
  if (!reminderDays || !bilans.length) return false;
  return !lastBackup || Date.now() - Date.parse(lastBackup) > reminderDays * 86400000;
}

function bilanRows() {
  const q = ui.search.toLowerCase();
  const list = sortedBilans(store.data.bilans).filter(b =>
    (ui.filter === 'tous' || b.status === ui.filter) && fullName(patientOf(b.patientId)).toLowerCase().includes(q));
  if (!list.length) return `<p class="empty">${store.data.bilans.length ? 'Aucun bilan ne correspond.' : 'Aucun bilan pour l\'instant. Touchez « Nouveau bilan ».'}</p>`;
  return list.map(b => {
    const p = patientOf(b.patientId);
    const sections = b.template.sections;
    const filled = sections.filter(s => s.fields.some(f => formatValue(f, b.values[f.id])) || (s.id === 'douleur' && b.marks.length)).length;
    const detail = b.status === 'termine' ? `Terminé le ${frDate(b.date)}${b.exported ? ' · PDF exporté' : ''}` : `${frDate(b.date)} · ${filled} section${filled > 1 ? 's' : ''} sur ${sections.length}`;
    const checked = ui.selected.has(b.id);
    return `<button class="row" data-a="${ui.select ? 'check' : 'open'}" data-id="${esc(b.id)}" ${ui.select ? `aria-pressed="${checked}"` : ''}>
      ${ui.select ? `<span class="cb ${checked ? 'on' : ''}">${checked ? '✓' : ''}</span>` : ''}
      <span class="avatar ${esc(b.status)}">${esc((p?.prenom?.[0] || '') + (p?.nom?.[0] || ''))}</span>
      <span class="grow"><b>${esc(fullName(p))} · Bilan ${esc(b.type.toLowerCase())} · ${esc(zoneLabel(b))}</b><small>${esc(detail)}</small></span>
      <span class="tag ${esc(b.status)}">${STATUS[b.status]}</span></button>`;
  }).join('');
}

function viewBilans() {
  const all = store.data.bilans;
  const count = s => all.filter(b => b.status === s).length;
  const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return shell('bilans', `
    <header class="hero violet"><div><small>${esc(date)}</small><h1>Mes bilans</h1></div>
      <button class="white" data-a="select">${ui.select ? 'Annuler la sélection' : 'Exporter plusieurs PDF'}</button></header>
    ${backupDue() ? '<button class="alert" data-a="nav" data-v="sauvegarde">Pensez à sauvegarder vos données. Toucher pour ouvrir la sauvegarde.</button>' : ''}
    <section class="card">
      <div class="toolbar"><div class="grow"><b>Tous les bilans</b><small>${count('encours')} en cours · ${count('brouillon')} brouillon(s) · ${count('termine')} terminé(s)</small></div>
        <input type="search" data-search placeholder="Rechercher un patient" value="${esc(ui.search)}">
        ${ui.select ? '<button class="ghost" data-a="selectall">Tout sélectionner</button>' : '<button class="dark" data-a="newbilan">+ Nouveau bilan</button>'}</div>
      <div class="chips">${[['tous', 'Tous'], ['encours', 'En cours'], ['brouillon', 'Brouillons'], ['termine', 'Terminés']].map(([id, l]) => `<button class="chip pink ${ui.filter === id ? 'on' : ''}" data-a="filter" data-v="${id}">${l}</button>`).join('')}</div>
      <div id="list">${bilanRows()}</div>
    </section>
    ${ui.select ? `<div class="bulk"><b class="grow">${ui.selected.size} sélectionné(s)</b>
      <button data-a="bulk" data-v="separate">Un fichier par bilan</button><button class="go" data-a="bulk" data-v="merged">Un seul PDF</button></div>` : ''}`);
}

function patientList() {
  const q = ui.search.toLowerCase();
  return store.data.patients
    .filter(p => fullName(p).toLowerCase().includes(q))
    .filter(p => ui.group === 'Tous' || store.data.bilans.some(b => b.patientId === p.id && ZONES.find(z => z.id === b.zone)?.group === ui.group))
    .sort((a, b) => a.nom.localeCompare(b.nom));
}

function patientRows(list) {
  if (!list.length) return '<p class="empty">Aucun patient.</p>';
  return list.map(p => {
    const last = sortedBilans(store.data.bilans.filter(b => b.patientId === p.id))[0];
    return `<button class="row patient ${ui.patientId === p.id ? 'sel' : ''}" data-a="patient" data-id="${esc(p.id)}">
      <span class="avatar encours">${esc((p.prenom[0] || '') + (p.nom[0] || ''))}</span>
      <span class="grow"><b>${esc(fullName(p))}</b><small>${last ? 'Dernier bilan ' + frDate(last.date) : 'Aucun bilan'}${p.motif ? ' · ' + esc(p.motif) : ''}</small></span></button>`;
  }).join('');
}

function patientDetail(p) {
  if (!p) return '<p class="empty">Choisissez un patient.</p>';
  const list = sortedBilans(store.data.bilans.filter(b => b.patientId === p.id));
  // Courbe de douleur : bilans de la même zone que le plus récent.
  const series = list.filter(b => b.zone === list[0]?.zone && b.side === list[0]?.side && b.values.eva_effort !== undefined && b.values.eva_effort !== '').reverse().slice(-6);
  let chart = '';
  if (series.length > 1) {
    const x = i => 30 + i * 440 / (series.length - 1), y = v => 100 - v * 8;
    chart = `<h3>Douleur à l'effort · ${esc(zoneLabel(series[0]))}</h3><svg class="chart" viewBox="0 0 500 125" role="img" aria-label="Évolution de la douleur">
      <polyline points="${series.map((b, i) => `${x(i)},${y(b.values.eva_effort)}`).join(' ')}" fill="none" stroke="#3f8a62" stroke-width="2"/>
      ${series.map((b, i) => `<circle cx="${x(i)}" cy="${y(b.values.eva_effort)}" r="4" fill="#3f8a62"/><text x="${x(i)}" y="${y(b.values.eva_effort) - 8}">${+b.values.eva_effort}</text><text class="d" x="${x(i)}" y="120">${frDate(b.date).slice(0, 5)}</text>`).join('')}</svg>`;
  }
  return `<div class="toolbar"><div class="grow"><small>${list.length} bilan${list.length > 1 ? 's' : ''}${p.naissance ? ' · né(e) le ' + frDate(p.naissance) : ''}</small><b class="big">${esc(fullName(p))}</b></div>
      <button class="dark" data-a="newbilan" data-id="${esc(p.id)}">+ Nouveau bilan</button></div>
    <h3>Historique des bilans</h3>
    ${list.map(b => `<div class="hist"><button class="plain grow" data-a="open" data-id="${esc(b.id)}"><b>${frDate(b.date)}</b> ${esc(b.type)} · ${esc(zoneLabel(b))}</button>
      <span class="tag ${esc(b.status)}">${STATUS[b.status]}</span><button class="small" data-a="pdf" data-id="${esc(b.id)}">PDF</button></div>`).join('') || '<p class="empty">Aucun bilan.</p>'}
    ${chart}
    <div class="chips"><button class="chip" data-a="editpatient" data-id="${esc(p.id)}">Modifier</button>
      <button class="chip" data-a="share" data-id="${esc(p.id)}">Partager le dossier</button>
      <button class="chip red" data-a="delpatient" data-id="${esc(p.id)}">Supprimer le patient</button></div>`;
}

function viewPatients() {
  const { patients, bilans } = store.data;
  const drops = [], due = [];
  for (const p of patients) {
    const list = sortedBilans(bilans.filter(b => b.patientId === p.id));
    if (!list.length) continue;
    const same = list.filter(b => b.zone === list[0].zone && b.side === list[0].side && b.values.eva_effort !== undefined && b.values.eva_effort !== '');
    if (same.length > 1) drops.push(same[0].values.eva_effort - same.at(-1).values.eva_effort);
    if (list[0].type !== 'Final' && Date.now() - Date.parse(list[0].date) > 30 * 86400000) due.push(p);
  }
  const mean = drops.length ? Math.round(drops.reduce((a, b) => a + b, 0) / drops.length * 10) / 10 : null;
  const stat = (label, value, note, cls = '') => `<div class="stat"><span>${label}</span><b class="${cls}">${value}</b><small>${note}</small></div>`;
  const list = patientList();
  if (!list.some(p => p.id === ui.patientId)) ui.patientId = list[0]?.id || null;
  return shell('patients', `
    <header class="hero mint"><div class="toolbar"><div class="grow"><small>Suivi et évolution</small><h1>Mes patients</h1></div><button class="white" data-a="import">Importer un dossier</button><button class="white" data-a="newpatient">+ Nouveau patient</button></div>
      <div class="stats">${stat('Patients suivis', patients.length, 'sur cet appareil')}
      ${stat('Bilans ouverts', bilans.filter(b => b.status !== 'termine').length, 'en cours ou brouillons')}
      ${stat('Douleur à l\'effort', mean === null ? '–' : (mean > 0 ? '+' : '') + String(mean).replace('.', ',') + ' pts', 'écart moyen depuis le premier bilan', mean < 0 ? 'good' : '')}
      ${stat('À réévaluer', due.length, 'dernier bilan de plus de 30 jours', due.length ? 'bad' : '')}</div></header>
    <div class="chips">${['Tous', 'Rachis', 'Membre supérieur', 'Membre inférieur'].map(g => `<button class="chip ${ui.group === g ? 'on' : ''}" data-a="group" data-v="${g}">${g}</button>`).join('')}</div>
    <div class="split"><section class="card"><input type="search" data-search placeholder="Rechercher un patient" value="${esc(ui.search)}"><div id="list">${patientRows(list)}</div></section>
      <section class="card">${patientDetail(patientOf(ui.patientId))}</section></div>`);
}

const stepper = step => `<div class="steps">${['Zone du corps', 'Saisie du bilan', 'Vérification et PDF'].map((s, i) =>
  `<span class="${i === step ? 'on' : i < step ? 'done' : ''}"><i>${i < step ? '✓' : '0' + (i + 1)}</i>${s}</span>`).join('')}</div>`;

function viewZone() {
  const d = ui.draft, zone = ZONES.find(z => z.id === d.zone);
  return `<section class="sheet">${stepper(0)}
    <h2 class="center">Quelle partie du corps concerne ce bilan ?</h2><p class="center muted">${esc(fullName(patientOf(d.patientId)))}</p>
    <div class="zones">${ZONES.map(z => `<button class="zone ${d.zone === z.id ? 'sel' : ''}" data-a="zone" data-v="${z.id}" aria-pressed="${d.zone === z.id}">
      <i style="background:${z.color}">${z.short}</i><span><b>${z.name}</b><small>${z.hint}</small>${d.zone === z.id ? '<em>✓ Sélectionné</em>' : ''}</span></button>`).join('')}</div>
    ${zone.sided ? `<p class="label">Côté</p><div class="chips">${['Droite', 'Gauche', 'Bilatéral'].map(s => `<button class="chip ${d.side === s ? 'on' : ''}" data-a="side" data-v="${s}">${s}</button>`).join('')}</div>` : ''}
    <p class="label">Type de bilan</p><div class="chips">${['Initial', 'Intermédiaire', 'Final'].map(t => `<button class="chip ${d.type === t ? 'on' : ''}" data-a="type" data-v="${t}">Bilan ${t.toLowerCase()}</button>`).join('')}</div>
    <label class="inline">Date <input type="date" data-draft="date" value="${esc(d.date)}" max="${today()}"></label>
    <footer><button class="ghost" data-a="nav" data-v="bilans">Annuler</button><button class="primary" data-a="create">Continuer ›</button></footer></section>`;
}

function fieldHtml(field, value) {
  const id = esc(field.id), label = `<p class="label">${esc(field.label)}${field.unit ? ` <small>(${esc(field.unit)})</small>` : ''}</p>`;
  const pick = (v, on, side = '') => `<button class="chip ${on ? 'on' : ''}" data-a="val" data-f="${id}" data-v="${esc(v)}" data-side="${side}" aria-pressed="${on}">${esc(v)}</button>`;
  const sides = fn => `<div class="lr">${[['d', 'Droite'], ['g', 'Gauche']].map(([s, n]) => `<div><small>${n}</small>${fn(s, value?.[s] ?? '')}</div>`).join('')}</div>`;
  switch (field.type) {
    case 'long': return `${label}<textarea data-field="${id}" rows="3" aria-label="${esc(field.label)}">${esc(value)}</textarea>`;
    case 'text': return `${label}<input data-field="${id}" value="${esc(value)}" aria-label="${esc(field.label)}">`;
    case 'num': return `${label}<input data-field="${id}" inputmode="decimal" value="${esc(value)}" class="short" aria-label="${esc(field.label)}">`;
    case 'lr_num': return label + sides((s, v) => `<input data-field="${id}" data-side="${s}" inputmode="decimal" value="${esc(v)}" class="short" aria-label="${esc(field.label)} ${s === 'd' ? 'droite' : 'gauche'}">`);
    case 'lr_force': return label + sides((s, v) => `<div class="chips">${[0, 1, 2, 3, 4, 5].map(n => pick(n, String(v) === String(n), s)).join('')}</div>`);
    case 'posneg': return `${label}<div class="chips">${['Positif', 'Négatif'].map(o => pick(o, value === o)).join('')}</div>`;
    case 'posneg_lr': return label + sides((s, v) => `<div class="chips">${['Positif', 'Négatif'].map(o => pick(o, v === o, s)).join('')}</div>`);
    case 'eva': return `${label}<div class="eva">${[...Array(11).keys()].map(n => pick(n, String(value) === String(n))).join('')}</div>`;
    case 'choice': return `${label}<div class="chips">${(field.options || []).map(o => pick(o, value === o)).join('')}</div>`;
    case 'multi': return `${label}<div class="chips">${(field.options || []).map(o => pick(o, (value || []).includes(o))).join('')}</div>`;
    default: return '';
  }
}

const bilanHead = (b, step) => `<div class="head"><div><small>${esc(fullName(patientOf(b.patientId)))} · Bilan ${esc(b.type.toLowerCase())} · ${frDate(b.date)}</small><h1>${esc(zoneLabel(b))}</h1></div>${stepper(step)}</div>`;

function viewSaisie() {
  const b = bilanOf(ui.bilanId), sections = b.template.sections, section = sections[ui.section];
  const body = section.id !== 'douleur' ? '' : `<div class="panel figure">
    <div class="chips center">${['face', 'dos'].map(v => `<button class="chip ${ui.bodyView === v ? 'on' : ''}" data-a="bodyview" data-v="${v}">${v === 'face' ? 'Face' : 'Dos'}</button>`).join('')}</div>
    ${bodySvg(ui.bodyView, b.marks)}<p class="muted center">Toucher le corps pour marquer la douleur. Retoucher un point pour l'effacer.</p></div>`;
  const prev = sections[ui.section - 1], next = sections[ui.section + 1];
  return `<section class="sheet">${bilanHead(b, 1)}
    <div class="chips tabs">${sections.map((s, i) => `<button class="chip ${i === ui.section ? 'on' : ''}" data-a="section" data-v="${i}">${esc(s.name)}${s.fields.some(f => formatValue(f, b.values[f.id])) ? ' ✓' : ''}</button>`).join('')}</div>
    <div class="${body ? 'split' : ''}">${body}<div class="panel">${section.fields.map(f => `<div class="field">${fieldHtml(f, b.values[f.id])}</div>`).join('') || '<p class="empty">Aucun champ dans cette section.</p>'}</div></div>
    <footer><button class="ghost" data-a="draft">Enregistrer en brouillon</button><span class="grow"></span>
      ${prev ? `<button class="ghost" data-a="section" data-v="${ui.section - 1}">‹ ${esc(prev.name)}</button>` : ''}
      ${next ? `<button class="primary" data-a="section" data-v="${ui.section + 1}">${esc(next.name)} ›</button>` : '<button class="primary" data-a="saveend">Enregistrer</button>'}</footer></section>`;
}

function viewReview() {
  const b = bilanOf(ui.bilanId);
  const done = b.status === 'termine';
  const summary = b.template.sections.map((s, i) => {
    const rows = s.fields.map(f => [f.label, formatValue(f, b.values[f.id])]).filter(([, v]) => v);
    return `<div class="panel"><div class="toolbar"><b class="grow">${esc(s.name)}</b>${done ? '' : `<button class="small" data-a="section" data-v="${i}">Modifier</button>`}</div>
      ${rows.map(([l, v]) => `<div class="line"><span>${esc(l)}</span><span>${esc(v)}</span></div>`).join('') || '<p class="muted">Non renseigné</p>'}
      ${s.id === 'douleur' && b.marks.length ? `<p class="muted">${b.marks.length} point(s) de douleur sur le schéma</p>` : ''}</div>`;
  }).join('');
  return `<section class="sheet">${bilanHead(b, 2)}${summary}
    ${store.data.profile.name ? '' : '<button class="alert" data-a="nav" data-v="reglages">Votre profil est vide : remplissez-le dans Réglages pour l\'en-tête du PDF.</button>'}
    <footer><button class="ghost" data-a="nav" data-v="bilans">Retour aux bilans</button><button class="ghost red" data-a="delbilan">Supprimer</button><span class="grow"></span>
      ${done ? '<button class="ghost" data-a="reopen">Rouvrir pour modifier</button>' : ''}
      <button class="ghost" data-a="pdf" data-id="${esc(b.id)}">Générer le PDF</button>
      ${done ? '' : '<button class="primary" data-a="finish">Terminer le bilan</button>'}</footer></section>`;
}

function viewReglages() {
  const zone = ZONES.find(z => z.id === ui.zone), tpl = template(ui.zone), section = tpl.sections[ui.tplSection], p = store.data.profile;
  const input = (name, label) => `<label>${label}<input data-profile="${name}" value="${esc(p[name])}"></label>`;
  return shell('reglages', `
    <section class="card"><h2>Mon profil (en-tête des PDF)</h2><div class="cols">${input('name', 'Prénom et nom')}${input('title', 'Titre')}${input('cabinet', 'Cabinet')}${input('address', 'Adresse')}${input('phone', 'Téléphone')}${input('email', 'E-mail')}${input('rpps', 'N° RPPS / ADELI')}</div></section>
    <h2>Formulaires de bilan</h2><p class="muted">Un formulaire par partie du corps. Les bilans déjà créés ne changent pas.</p>
    <div class="split narrow"><section class="card">${ZONES.map(z => `<button class="row ${z.id === ui.zone ? 'sel' : ''}" data-a="tplzone" data-v="${z.id}"><span class="grow">${z.name}</span>${store.data.templates[z.id] ? '<small>modifié</small>' : ''} ›</button>`).join('')}</section>
      <section class="card"><h2>${zone.name}</h2>
        <div class="chips">${tpl.sections.map((s, i) => `<button class="chip ${i === ui.tplSection ? 'on' : ''}" data-a="tplsection" data-v="${i}">${esc(s.name)}</button>`).join('')}</div>
        ${section.fields.map((f, i) => `<div class="hist"><span class="grow"><b>${esc(f.label)}</b><small>${esc(FIELD_TYPES[f.type])}${f.unit ? ' · ' + esc(f.unit) : ''}</small></span>
          <button class="small" data-a="fup" data-v="${i}" ${i ? '' : 'disabled'} aria-label="Monter">↑</button>
          <button class="small" data-a="fdown" data-v="${i}" ${i < section.fields.length - 1 ? '' : 'disabled'} aria-label="Descendre">↓</button>
          <button class="small" data-a="fedit" data-v="${i}">Modifier</button>
          <button class="small red" data-a="fdel" data-v="${i}" aria-label="Supprimer">✕</button></div>`).join('')}
        <button class="add" data-a="fadd">+ Ajouter un champ</button>
        ${store.data.templates[ui.zone] ? '<button class="ghost" data-a="freset">Revenir au modèle d\'origine</button>' : ''}</section></div>`);
}

function viewSauvegarde() {
  const { lastBackup, patients, bilans, reminderDays } = store.data;
  return shell('sauvegarde', `
    <header class="hero violet"><div><small>Vos données restent sur cet appareil</small><h1>Sauvegarde</h1></div>
      <span class="pill">${lastBackup ? 'Dernière : ' + frDate(lastBackup) : 'Jamais sauvegardé'}</span></header>
    <div class="split even"><section class="card"><h2>Sauvegarder</h2><b class="big">${patients.length} patient(s)</b><p class="muted">${bilans.length} bilan(s), vos formulaires et votre profil, dans un fichier chiffré par mot de passe. Enregistrez-le hors de l'iPad.</p><button class="dark" data-a="backup">Sauvegarder maintenant</button></section>
      <section class="card"><h2>Restaurer</h2><p class="muted">Remplace toutes les données de cet appareil par celles d'une sauvegarde. Sans son mot de passe, le fichier est illisible.</p><button class="ghost" data-a="restore">Choisir un fichier</button></section></div>
    <section class="card"><label class="inline">Me rappeler de sauvegarder <select data-reminder>${[[1, 'Chaque jour'], [7, 'Chaque semaine'], [30, 'Chaque mois'], [0, 'Jamais']].map(([v, l]) => `<option value="${v}" ${v === reminderDays ? 'selected' : ''}>${l}</option>`).join('')}</select></label></section>`);
}

const VIEWS = { bilans: viewBilans, patients: viewPatients, zone: viewZone, saisie: viewSaisie, review: viewReview, reglages: viewReglages, sauvegarde: viewSauvegarde };

function render() {
  if (!store.data) return;
  root.innerHTML = VIEWS[ui.view]();
  // Sur téléphone, les onglets défilent : garder l'onglet actif visible.
  const tab = root.querySelector('.tabs .on');
  if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - tab.parentElement.offsetLeft - 8;
}

/* ---------- Verrouillage ---------- */

const CODE_LENGTH = 6;
let pin = '', first = null, hasVault = false, busy = false, failures = 0, waitUntil = 0;

function renderLock(message = '') {
  const title = hasVault ? 'Saisissez votre code' : first ? 'Confirmez le code' : `Choisissez un code à ${CODE_LENGTH} chiffres`;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  root.innerHTML = `<div class="lockscreen"><h1>Bilans kiné</h1><p>${title}</p>
    <p class="dots" aria-label="${pin.length} chiffres saisis">${'●'.repeat(pin.length)}${'○'.repeat(CODE_LENGTH - pin.length)}</p>
    <p class="error" role="alert">${esc(message)}</p>
    <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(k => k === '' ? '<span></span>' : `<button data-a="key" data-v="${k}" aria-label="${k === '⌫' ? 'Effacer' : k}">${k}</button>`).join('')}</div>
    ${hasVault ? '<button class="plain muted" data-a="forgot">Code oublié</button>' : `<p class="muted">Ce code chiffre vos données. S'il est perdu, seule une sauvegarde permet de les récupérer.${standalone ? '' : '<br><b>Sur iPad : ajoutez d\'abord l\'appli à l\'écran d\'accueil (Partager, puis « Sur l\'écran d\'accueil »), puis créez le code depuis l\'icône.</b>'}</p>`}</div>`;
}

async function pressKey(k) {
  if (busy) return;
  if (Date.now() < waitUntil) return renderLock(`Trop d'essais. Patientez ${Math.ceil((waitUntil - Date.now()) / 1000)} s.`);
  pin = k === '⌫' ? pin.slice(0, -1) : (pin + k).slice(0, CODE_LENGTH);
  renderLock();
  if (pin.length < CODE_LENGTH) return;
  const code = pin;
  pin = '';
  busy = true;
  try {
    if (hasVault) {
      if (!await store.unlock(code)) {
        if (++failures >= 5) waitUntil = Date.now() + 30000;
        return renderLock('Code incorrect.');
      }
    } else if (!first) {
      first = code;
      return renderLock();
    } else if (first !== code) {
      first = null;
      return renderLock('Les deux codes sont différents. Recommencez.');
    } else {
      await store.createVault(code);
      hasVault = true;
    }
    failures = 0;
    first = null;
    ui = freshUi();
    render();
  } catch {
    renderLock('Impossible d\'accéder au stockage. La navigation privée n\'est pas prise en charge.');
  } finally {
    busy = false;
  }
}

async function lockNow() {
  if (!store.data) return;
  dialog.close();
  dialog.innerHTML = '';
  root.innerHTML = '';
  await store.lock();
  pin = '';
  ui = freshUi();
  renderLock();
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); if (store.data) persist(); }
  else if (hiddenAt && Date.now() - hiddenAt > 5 * 60000) lockNow();
});

/* ---------- Actions ---------- */

function touch(b) {
  b.updated = now();
  if (b.status === 'brouillon') b.status = 'encours';
}

function editTemplate(change) {
  const tpl = structuredClone(template(ui.zone));
  change(tpl.sections[ui.tplSection].fields);
  store.data.templates[ui.zone] = tpl;
  persist();
  render();
}

function fieldDialog(index) {
  const current = index === undefined ? { label: '', type: 'text' } : template(ui.zone).sections[ui.tplSection].fields[index];
  modal(`<h2>${index === undefined ? 'Nouveau champ' : 'Modifier le champ'}</h2>
    <label>Intitulé<input name="label" required value="${esc(current.label)}"></label>
    <label>Type de réponse<select name="type">${Object.entries(FIELD_TYPES).map(([v, l]) => `<option value="${v}" ${v === current.type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Unité (pour un nombre : °, cm, s, kg)<input name="unit" value="${esc(current.unit)}"></label>
    <label>Choix proposés, séparés par des virgules (pour « choix »)<input name="options" value="${esc((current.options || []).join(', '))}"></label>
    ${actions('Enregistrer')}`, ({ label, type, unit, options }) => {
    const field = { id: current.id || 'c_' + store.uid(), label: label.trim(), type };
    // Changer de type change la forme des valeurs : on crée un nouvel identifiant.
    if (current.id && current.type !== type) field.id = 'c_' + store.uid();
    if (unit.trim() && ['num', 'lr_num'].includes(type)) field.unit = unit.trim();
    if (['choice', 'multi'].includes(type)) {
      field.options = [...new Set(options.split(',').map(o => o.trim()).filter(Boolean))];
      if (!field.options.length) throw new Error('Indiquez au moins un choix.');
    }
    dialog.close();
    editTemplate(fields => { if (index === undefined) fields.push(field); else fields[index] = field; });
  });
}

function pickFile(onText) {
  const input = document.createElement('input');
  input.type = 'file';
  input.onchange = async () => { if (input.files[0]) onText(await input.files[0].text()); };
  input.click();
}

const passwordFields = confirm => `<label>Mot de passe${confirm ? ' (8 caractères minimum)' : ''}<input type="password" name="password" required ${confirm ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}></label>
  ${confirm ? '<label>Confirmer le mot de passe<input type="password" name="again" required autocomplete="new-password"></label>' : ''}`;

function exportEncrypted(title, kind, filename, payload, onDone) {
  modal(`<h2>${esc(title)}</h2><p>Ce fichier sera chiffré. Sans ce mot de passe, il est illisible : notez-le.</p>${passwordFields(true)}${actions('Créer le fichier')}`,
    async ({ password, again }) => {
      if (password !== again) throw new Error('Les deux mots de passe sont différents.');
      const text = await store.encryptFile(kind, payload(), password);
      offerFiles('Fichier prêt', [new File([text], filename, { type: 'text/plain' })], onDone);
    });
}

function importFile(expected, title, apply) {
  pickFile(text => {
    modal(`<h2>${esc(title)}</h2>${passwordFields(false)}${actions('Ouvrir')}`, async ({ password }) => {
      const { kind, payload } = await store.decryptFile(text, password);
      if (kind !== expected) throw new Error(expected === 'sauvegarde' ? 'Ce fichier est un dossier patient, pas une sauvegarde. Importez-le depuis Patients.' : 'Ce fichier est une sauvegarde complète. Utilisez Sauvegarde, puis Restaurer.');
      apply(payload);
    });
  });
}

const HANDLERS = {
  key: el => pressKey(el.dataset.v),
  forgot: () => confirmDialog('Code oublié', 'Sans le code, les données sont illisibles. Vous pouvez tout effacer puis restaurer une sauvegarde. L\'effacement est définitif.', 'Tout effacer', async () => {
    await store.wipe();
    hasVault = false;
    pin = '';
    renderLock();
  }),
  lock: lockNow,
  nav: el => go(el.dataset.v),
  filter: el => { ui.filter = el.dataset.v; ui.selected.clear(); render(); },
  select: () => { ui.select = !ui.select; ui.selected.clear(); render(); },
  selectall: () => { root.querySelectorAll('.row[data-a=check]').forEach(r => ui.selected.add(r.dataset.id)); render(); },
  check: el => { const id = el.dataset.id; ui.selected.has(id) ? ui.selected.delete(id) : ui.selected.add(id); render(); },
  bulk: el => exportPdf(sortedBilans([...ui.selected].map(bilanOf)).map(b => b.id), el.dataset.v === 'merged'),
  pdf: el => exportPdf([el.dataset.id]),
  newbilan: el => startBilan(el.dataset.id),
  open: el => {
    const b = bilanOf(el.dataset.id);
    go(b.status === 'termine' ? 'review' : 'saisie', { bilanId: b.id, section: 0 });
  },
  zone: el => { ui.draft.zone = el.dataset.v; if (!ZONES.find(z => z.id === el.dataset.v).sided) ui.draft.side = ''; render(); },
  side: el => { ui.draft.side = el.dataset.v; render(); },
  type: el => { ui.draft.type = el.dataset.v; render(); },
  create: () => {
    const d = ui.draft;
    if (ZONES.find(z => z.id === d.zone).sided && !d.side) return toast('Choisissez le côté.');
    if (!ZONES.find(z => z.id === d.zone).sided) d.side = '';
    const b = { id: store.uid(), ...d, date: d.date || today(), status: 'brouillon', created: now(), updated: now(), template: structuredClone(template(d.zone)), values: {}, marks: [] };
    store.data.bilans.push(b);
    persist();
    go('saisie', { bilanId: b.id, section: 0, bodyView: 'dos' });
  },
  section: el => go('saisie', { section: +el.dataset.v }),
  saveend: async () => {
    try { await store.save(); }
    catch { return toast('Enregistrement impossible : libérez de l\'espace puis réessayez.'); }
    go('review');
    toast('Bilan enregistré.');
  },
  draft: () => { persist(); go('bilans'); toast('Bilan enregistré.'); },
  finish: () => {
    const b = bilanOf(ui.bilanId);
    b.status = 'termine';
    b.updated = now();
    persist();
    render();
    toast('Bilan terminé.');
  },
  reopen: () => { const b = bilanOf(ui.bilanId); b.status = 'encours'; b.updated = now(); persist(); go('saisie', { section: 0 }); },
  delbilan: () => confirmDialog('Supprimer ce bilan ?', 'La suppression est définitive.', 'Supprimer', async () => {
    store.data.bilans = store.data.bilans.filter(b => b.id !== ui.bilanId);
    await persist();
    go('bilans');
  }),
  val: el => {
    const b = bilanOf(ui.bilanId), id = el.dataset.f, side = el.dataset.side, v = el.dataset.v;
    const field = b.template.sections.flatMap(s => s.fields).find(f => f.id === id);
    // Retoucher la réponse choisie l'efface.
    if (field.type === 'multi') {
      const list = b.values[id] || [];
      b.values[id] = list.includes(v) ? list.filter(x => x !== v) : [...list, v];
    } else if (side) {
      const pair = b.values[id] || {};
      pair[side] = String(pair[side] ?? '') === v ? '' : v;
      b.values[id] = pair;
    } else {
      b.values[id] = String(b.values[id] ?? '') === v ? '' : v;
    }
    touch(b);
    persist();
    render();
  },
  bodyview: el => { ui.bodyView = el.dataset.v; render(); },
  newpatient: () => patientDialog(null, p => { ui.patientId = p.id; go('patients'); }),
  editpatient: el => patientDialog(patientOf(el.dataset.id), () => render()),
  patient: el => { ui.patientId = el.dataset.id; render(); },
  group: el => { ui.group = el.dataset.v; render(); },
  delpatient: el => {
    const p = patientOf(el.dataset.id), n = store.data.bilans.filter(b => b.patientId === p.id).length;
    confirmDialog(`Supprimer ${fullName(p)} ?`, `Le patient et ses ${n} bilan(s) seront supprimés définitivement. Vérifiez vos obligations de conservation.`, 'Supprimer', async () => {
      store.data.patients = store.data.patients.filter(x => x.id !== p.id);
      store.data.bilans = store.data.bilans.filter(b => b.patientId !== p.id);
      await persist();
      render();
    });
  },
  share: el => {
    const p = patientOf(el.dataset.id);
    exportEncrypted(`Partager le dossier de ${fullName(p)}`, 'dossier', `dossier_${slug(fullName(p))}_${today()}.bkine`,
      () => ({ patient: p, bilans: store.data.bilans.filter(b => b.patientId === p.id) }));
  },
  import: () => importFile('dossier', 'Importer un dossier', async payload => {
    await store.mergeDossier(payload);
    dialog.close();
    ui.patientId = payload.patient.id;
    go('patients');
    toast('Dossier importé.');
  }),
  backup: () => exportEncrypted('Sauvegarder', 'sauvegarde', `sauvegarde_bilans_${today()}.bkine`,
    () => store.data, () => { store.data.lastBackup = now(); persist(); }),
  restore: () => importFile('sauvegarde', 'Restaurer une sauvegarde', payload => {
    confirmDialog('Remplacer les données ?', `La sauvegarde contient ${payload.patients.length} patient(s) et ${payload.bilans.length} bilan(s). Les données actuelles de cet appareil seront remplacées définitivement.`, 'Remplacer', async () => {
      await store.replaceData(payload);
      go('bilans');
      toast('Sauvegarde restaurée.');
    });
  }),
  tplzone: el => { ui.zone = el.dataset.v; ui.tplSection = 0; render(); },
  tplsection: el => { ui.tplSection = +el.dataset.v; render(); },
  fadd: () => fieldDialog(),
  fedit: el => fieldDialog(+el.dataset.v),
  fdel: el => editTemplate(fields => fields.splice(+el.dataset.v, 1)),
  fup: el => editTemplate(f => { const i = +el.dataset.v; [f[i - 1], f[i]] = [f[i], f[i - 1]]; }),
  fdown: el => editTemplate(f => { const i = +el.dataset.v; [f[i + 1], f[i]] = [f[i], f[i + 1]]; }),
  freset: () => confirmDialog('Revenir au modèle d\'origine ?', 'Vos changements sur ce formulaire seront perdus. Les bilans déjà créés ne changent pas.', 'Réinitialiser', () => {
    delete store.data.templates[ui.zone];
    persist();
    render();
  }),
};

function bodyTap(svg, e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const b = bilanOf(ui.bilanId);
  const i = b.marks.findIndex(m => m.v === svg.dataset.view && Math.hypot(m.x - p.x, m.y - p.y) < 14);
  if (i >= 0) b.marks.splice(i, 1);
  else b.marks.push({ v: svg.dataset.view, x: Math.round(p.x), y: Math.round(p.y) });
  touch(b);
  persist();
  render();
}

root.addEventListener('click', e => {
  const svg = e.target.closest('svg.body');
  if (svg) return bodyTap(svg, e);
  const el = e.target.closest('[data-a]');
  if (el) HANDLERS[el.dataset.a](el);
});

let saveTimer;
root.addEventListener('input', e => {
  const t = e.target;
  if (t.hasAttribute('data-search')) {
    ui.search = t.value;
    document.getElementById('list').innerHTML = ui.view === 'patients' ? patientRows(patientList()) : bilanRows();
    return;
  }
  if (t.dataset.draft) ui.draft[t.dataset.draft] = t.value;
  else if (t.dataset.profile) store.data.profile[t.dataset.profile] = t.value;
  else if (t.hasAttribute('data-reminder')) store.data.reminderDays = +t.value;
  else if (t.dataset.field) {
    const b = bilanOf(ui.bilanId), id = t.dataset.field;
    if (t.dataset.side) b.values[id] = { ...b.values[id], [t.dataset.side]: t.value };
    else b.values[id] = t.value;
    touch(b);
  } else return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 400);
});

addEventListener('keydown', e => {
  if (store.data || dialog.open) return;
  if (/^\d$/.test(e.key)) pressKey(e.key);
  if (e.key === 'Backspace') pressKey('⌫');
});

dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

store.hasVault().then(v => { hasVault = v; renderLock(); })
  .catch(() => { root.innerHTML = '<p class="empty">Le stockage local est indisponible (navigation privée ?).</p>'; });
