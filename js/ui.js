// Shared page helpers: loading the data, small DOM helpers, and the piece
// dialog ("what does this link to").

import { prepare, partners } from './engine.js';
import { KEYWORD_BY_ID } from './keywords.js';

export const KIND_LABELS = {
  super: 'Super',
  grenade: 'Grenade',
  melee: 'Melee',
  classAbility: 'Class ability',
  movement: 'Jump',
  aspect: 'Aspect',
  fragment: 'Fragment',
  transcendence: 'Transcendence',
  prismGrenade: 'Prismatic grenade',
  exoticArmor: 'Exotic armor',
  exoticWeapon: 'Exotic weapon',
  armorMod: 'Armor mod',
  artifactPerk: 'Artifact perk',
  weaponPerk: 'Weapon perk',
};

const MOD_SLOT_LABELS = { general: 'General', head: 'Helmet', arms: 'Arms', chest: 'Chest', legs: 'Legs', classItem: 'Class item', artifact: 'Artifact' };

let modelPromise = null;
export function loadModel() {
  modelPromise ??= fetch('data/d2.json')
    .then((r) => {
      if (!r.ok) throw new Error(`data/d2.json: HTTP ${r.status}`);
      return r.json();
    })
    .then((data) => prepare(data));
  return modelPromise;
}

export function iconUrl(model, path) {
  return path ? `${model.data.iconBase}${path}` : '';
}

// h('div', {class: 'x', onclick}, child, 'text', ...)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function icon(model, piece, cls = '') {
  const src = iconUrl(model, piece.icon);
  if (!src) return h('div', { class: `noicon ${cls}` });
  // Offline or blocked bungie.net: show an empty tile, not a broken image.
  return h('img', {
    src, alt: '', loading: 'lazy', class: cls, width: 44, height: 44,
    onerror: (e) => e.target.replaceWith(h('div', { class: `noicon ${cls}` })),
  });
}

export function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

export function keywordLabel(id) {
  return KEYWORD_BY_ID[id]?.label || id;
}

export function keywordChip(id, onclick) {
  const kw = KEYWORD_BY_ID[id];
  const el = kw?.element ? ` el-${kw.element}` : '';
  return h('button', { class: `chip small kw${el}`, type: 'button', onclick, title: 'Find builds for this' },
    kw?.element ? h('span', { class: `dot el-${kw.element}` }) : null, keywordLabel(id));
}

export function firstSentence(text) {
  const t = String(text || '').split('\n')[0];
  const m = t.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : t).trim();
}

// One line under a piece's name: its type and a useful fact.
export function pieceSubtitle(piece) {
  const bits = [KIND_LABELS[piece.kind] || piece.kind];
  if (piece.cls) bits.push(capitalize(piece.cls));
  if (piece.element && !['exoticArmor'].includes(piece.kind)) bits.push(capitalize(piece.element));
  if (piece.armorSlot) bits.push(piece.armorSlot);
  if (piece.weaponType) bits.push(piece.weaponType);
  if (piece.slot && MOD_SLOT_LABELS[piece.slot]) bits.push(MOD_SLOT_LABELS[piece.slot]);
  if (piece.perkType === 'origin') bits.push('Origin trait');
  return bits.join(' · ');
}

export function pieceFacts(piece) {
  const facts = [];
  if (piece.fragmentSlots) facts.push(`${piece.fragmentSlots} fragment slots`);
  if (piece.stats) facts.push(Object.entries(piece.stats).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k}`).join(', '));
  if (piece.cost) facts.push(`cost ${piece.cost}`);
  if (piece.weaponTypes) {
    const shown = piece.weaponTypes.slice(0, 4).join(', ');
    const more = piece.weaponTypes.length > 4 ? ` +${piece.weaponTypes.length - 4} more` : '';
    facts.push(`rolls on ${shown}${more}`);
  }
  if (piece.ammo) facts.push(`${capitalize(piece.ammo)} ammo`);
  return facts;
}

// Text for one reason (see engine.describeBuild).
export function reasonText(r) {
  switch (r.type) {
    case 'makes': return `makes ${keywordLabel(r.kw)} for ${r.other.name}`;
    case 'uses': return `uses ${keywordLabel(r.kw)} from ${r.other.name}`;
    case 'boosts': return `improves ${r.other.name}`;
    case 'boostedBy': return `improved by ${r.other.name}`;
    case 'goalMakes': return `makes ${keywordLabel(r.kw)} (your goal)`;
    case 'goalUses': return `uses ${keywordLabel(r.kw)} (your goal)`;
    case 'loner': return 'fills the slot; links to nothing else here';
    case 'unmet': return 'needs an ability or element this build lacks';
    default: return '';
  }
}

// Merge reasons into a short line: "makes Jolt for Voltshot, Flow State".
export function whyLine(reasons, max = 2) {
  const groups = new Map();
  for (const r of [...reasons].sort((a, b) => b.value - a.value)) {
    const key = r.other ? `${r.type}|${r.kw || ''}` : `${r.type}|${r.kw || ''}|solo`;
    if (!groups.has(key)) groups.set(key, { r, others: [], value: 0 });
    const g = groups.get(key);
    g.value += r.value;
    if (r.other && !g.others.includes(r.other.name)) g.others.push(r.other.name);
  }
  const top = [...groups.values()].sort((a, b) => b.value - a.value).slice(0, max);
  return top.map(({ r, others }) => {
    if (!r.other) return reasonText(r);
    const names = others.length > 2 ? `${others.slice(0, 2).join(', ')} +${others.length - 2}` : others.join(', ');
    return reasonText({ ...r, other: { name: names } });
  }).join('; ');
}

// ---- piece dialog ----

let dialog;
function getDialog() {
  if (!dialog) {
    dialog = document.getElementById('piece-dialog') || document.body.appendChild(h('dialog', { id: 'piece-dialog' }));
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }
  return dialog;
}

// opts: {build, onGoal(kwId), onSearch(text)}
export function openPiece(model, piece, opts = {}) {
  const dlg = getDialog();
  const { build, onGoal, onSearch } = opts;
  const reopen = (p) => openPiece(model, p, opts);
  const tags = piece.tags;
  const makes = Object.keys(tags.makes).filter((k) => tags.makes[k] >= 1);
  const statMakes = Object.keys(tags.makes).filter((k) => tags.makes[k] < 1);
  const uses = Object.keys(tags.uses);
  const chip = (id) => keywordChip(id, onGoal ? () => { dlg.close(); onGoal(id); } : null);

  const desc = piece.perks?.length
    ? piece.perks.map((p) => h('div', {}, h('b', {}, p.name), ` — ${p.desc}`))
    : [piece.desc.replace(/\n{2,}/g, '\n')];

  const inBuild = build ? (build.reasons.get(piece.index) || []).filter((r) => r.other) : [];
  const partnerList = partners(model, piece, { cls: build?.subclass.cls });

  const body = h('div', { class: 'dlg-body' },
    h('div', { class: 'full-desc' }, desc),
    pieceFacts(piece).length ? h('div', { class: 'build-sub' }, pieceFacts(piece).join(' · ')) : null,
    h('div', {},
      h('h3', {}, 'Tags (best guess from the text)'),
      h('div', { class: 'tagline' }, h('span', {}, 'Makes'), makes.length ? makes.map(chip) : h('span', { class: 'build-sub' }, '—'),
        statMakes.length ? h('span', { class: 'build-sub' }, `(stat: ${statMakes.map(keywordLabel).join(', ')})`) : null),
      h('div', { class: 'tagline', style: 'margin-top:6px' }, h('span', {}, 'Uses'), uses.length ? uses.map(chip) : h('span', { class: 'build-sub' }, '—')),
      piece.refs.length ? h('div', { class: 'tagline', style: 'margin-top:6px' }, h('span', {}, 'Names'), piece.refs.join(', ')) : null,
      tags.reqElement ? h('div', { class: 'build-sub', style: 'margin-top:6px' }, `Needs a ${capitalize(tags.reqElement)} Super or subclass.`) : null),
    inBuild.length ? h('div', {},
      h('h3', {}, 'In this build'),
      h('div', { class: 'links-list' }, inBuild.sort((a, b) => b.value - a.value).slice(0, 12).map((r) => h('button', { class: 'link-row', type: 'button', onclick: () => reopen(r.other) },
        icon(model, r.other), h('div', {}, h('div', { class: 't' }, r.other.name), h('div', { class: 'r' }, reasonText(r)))))))
      : null,
    h('div', {},
      h('h3', {}, piece.cls || build ? `Works with (${capitalize(piece.cls || build.subclass.cls)})` : 'Works with'),
      partnerList.length
        ? h('div', { class: 'links-list' }, partnerList.map((o) => h('button', { class: 'link-row', type: 'button', onclick: () => reopen(o.piece) },
          icon(model, o.piece),
          h('div', {},
            h('div', { class: 't' }, o.piece.name, ' ', h('span', { class: 'kind' }, `· ${pieceSubtitle(o.piece)}`)),
            h('div', { class: 'r' }, partnerReason(o))))))
        : h('div', { class: 'build-sub' }, 'No links found from its text.')),
    onSearch ? h('div', { class: 'dlg-actions' },
      h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); onSearch(piece.name); } }, `Find builds with ${piece.name}`)) : null,
  );

  dlg.replaceChildren(
    h('div', { class: 'dlg-head' },
      icon(model, piece),
      h('div', {}, h('h2', {}, piece.name), h('div', { class: 'sub' }, pieceSubtitle(piece))),
      h('button', { class: 'close', type: 'button', onclick: () => dlg.close(), 'aria-label': 'Close' }, 'Close')),
    body,
  );
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

// Read from the partner's side: "uses Jolt from it" (it = the open piece).
function partnerReason(o) {
  const bits = [];
  if (o.feeds.length) bits.push(`uses ${o.feeds.map(keywordLabel).join(', ')} from it`);
  if (o.fedBy.length) bits.push(`makes ${o.fedBy.map(keywordLabel).join(', ')} for it`);
  if (o.boosts) bits.push('named by it');
  if (o.boostedBy) bits.push('names it');
  return bits.join('; ');
}
