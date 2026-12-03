// Shared page helpers: loading the data, small DOM helpers and the words
// used for pieces and their links.

import { prepare } from './engine.js?v=b5486c1';
import { KEYWORD_BY_ID } from './keywords.js?v=b5486c1';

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
  modelPromise ??= fetch('data/d2.json?v=b5486c1')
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

// A Bungie picture that falls back to a smaller one (the icon), then to an
// empty tile, so a blocked bungie.net never leaves a broken image.
export function picture(model, paths, cls = '', alt = '') {
  const list = paths.filter(Boolean).map((p) => iconUrl(model, p));
  if (!list.length) return h('div', { class: `noicon ${cls}` });
  let i = 0;
  const img = h('img', {
    src: list[0], alt, class: cls, decoding: 'async',
    onerror: () => {
      i += 1;
      if (i < list.length) img.src = list[i];
      else img.replaceWith(h('div', { class: `noicon ${cls}` }));
    },
  });
  return img;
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

// Why a piece is in a build, in one line.
export function whyInBuild(build, piece) {
  const reasons = build?.reasons.get(piece.index) || [];
  const linked = reasons.filter((r) => r.type !== 'loner' && r.type !== 'unmet');
  if (linked.length) return { text: whyLine(linked), linked: true };
  return { text: reasons.length ? whyLine(reasons, 1) : 'fills the slot', linked: false };
}

// Read from the partner's side: "uses Jolt from it" (it = the open piece).
export function partnerReason(o) {
  const bits = [];
  if (o.feeds.length) bits.push(`uses ${o.feeds.map(keywordLabel).join(', ')} from it`);
  if (o.fedBy.length) bits.push(`makes ${o.fedBy.map(keywordLabel).join(', ')} for it`);
  if (o.boosts) bits.push('named by it');
  if (o.boostedBy) bits.push('names it');
  return bits.join('; ');
}
