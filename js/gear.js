// The gear screen for one build, laid out like Destiny's character screen:
// weapons on the left, the subclass art in the middle, armor on the right,
// then the subclass (abilities, aspects, fragments, artifact) and the plain
// words on how the build works. Clicking a slot or piece zooms it in: the
// picture flies to the front with its perks floating beside it.
//
// gearSlots(build)              -> {weapons, armor}: what goes in each slot (no DOM)
// renderGear(model, build, opts)-> the screen's element
// showZoom(model, target, opts) / hideZoom()   the zoom view (also used by the About page)

import { partners } from './engine.js?v=b5486c1';
import { explainBuild } from './explain.js?v=b5486c1';
import {
  h, picture, iconUrl, capitalize, pieceSubtitle, pieceFacts, whyInBuild, reasonText,
  partnerReason, keywordChip, KIND_LABELS,
} from './ui.js?v=b5486c1';

// ---- what goes in each slot ----

export const WEAPON_SLOTS = [
  { key: 'kinetic', label: 'Kinetic' },
  { key: 'energy', label: 'Energy' },
  { key: 'power', label: 'Power' },
];
export const ARMOR_SLOTS = [
  { key: 'helmet', label: 'Helmet', armorSlot: 'Helmet', mod: 'head' },
  { key: 'arms', label: 'Gauntlets', armorSlot: 'Gauntlets', mod: 'arms' },
  { key: 'chest', label: 'Chest Armor', armorSlot: 'Chest Armor', mod: 'chest' },
  { key: 'legs', label: 'Leg Armor', armorSlot: 'Leg Armor', mod: 'legs' },
  { key: 'classItem', label: 'Class Item', armorSlot: null, mod: 'classItem' },
];
const CLASS_ITEM = { titan: 'Titan Mark', hunter: 'Hunter Cloak', warlock: 'Warlock Bond' };
// When several weapon types roll the suggested perks, name the most common.
const WEAPON_ORDER = ['Hand Cannon', 'Pulse Rifle', 'Auto Rifle', 'Scout Rifle', 'Submachine Gun', 'Sidearm', 'Combat Bow',
  'Shotgun', 'Fusion Rifle', 'Sniper Rifle', 'Grenade Launcher', 'Glaive', 'Trace Rifle', 'Rocket Launcher',
  'Machine Gun', 'Linear Fusion Rifle', 'Sword'];
// Damage types each slot can hold.
const SLOT_ELEMENTS = { kinetic: ['stasis', 'strand'], energy: ['arc', 'solar', 'void'], power: ['arc', 'solar', 'void', 'stasis', 'strand'] };

const typeRank = (t) => {
  const i = WEAPON_ORDER.indexOf(t);
  return i < 0 ? WEAPON_ORDER.length : i;
};

// The weapon type that rolls every perk in one slot (the most common one
// when several do), or null.
export function commonWeaponType(list, slot) {
  if (!list.length) return null;
  let common = list[0].slotTypes?.[slot] || [];
  for (const p of list.slice(1)) common = common.filter((t) => p.slotTypes?.[slot]?.includes(t));
  return [...common].sort((a, b) => typeRank(a) - typeRank(b))[0] || null;
}

// Spread the suggested weapon perks over the slots the exotic leaves free:
// every perk in a slot must roll on one weapon type there.
function placePerks(perks, free) {
  let best = null;
  const pick = new Array(perks.length);
  const visit = (i) => {
    if (i === perks.length) {
      const bySlot = {};
      perks.forEach((p, j) => { if (pick[j]) (bySlot[pick[j]] ??= []).push(p); });
      const types = {};
      for (const [slot, list] of Object.entries(bySlot)) {
        types[slot] = commonWeaponType(list, slot);
        if (!types[slot]) return;
      }
      const placed = pick.filter(Boolean).length;
      const score = placed * 10 + Object.keys(bySlot).length * 3
        - Object.values(types).reduce((s, t) => s + typeRank(t) / 100, 0);
      if (!best || score > best.score) best = { score, bySlot, types };
      return;
    }
    for (const slot of [...free, null]) {
      if (slot && !perks[i].slotTypes?.[slot]?.length) continue;
      pick[i] = slot;
      visit(i + 1);
    }
  };
  visit(0);
  return best || { bySlot: {}, types: {} };
}

// The element the build wants its weapons in ("Arc weapons" in its text).
function wantedElement(build) {
  const counts = {};
  for (const p of build.members) {
    for (const el of SLOT_ELEMENTS.power) if (p.tags.uses[`${el}Weapons`]) counts[el] = (counts[el] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

// build.placement ({mods: {helmet: [pieces]...}, perks: {kinetic: [pieces]...}})
// is where a player put mods and perks in a custom build; found builds have
// none and get the spread worked out here.
export function gearSlots(build) {
  const cls = build.subclass.cls;
  const exoWeapon = build.slots.exoticWeapon?.[0] || null;
  const exoSlot = exoWeapon ? (exoWeapon.weaponSlot || 'energy') : null;
  const free = WEAPON_SLOTS.map((s) => s.key).filter((k) => k !== exoSlot);
  let bySlot;
  let types;
  if (build.placement) {
    bySlot = build.placement.perks;
    types = Object.fromEntries(Object.entries(bySlot).map(([slot, list]) => [slot, commonWeaponType(list, slot)]));
  } else {
    ({ bySlot, types } = placePerks(build.slots.weaponPerk || [], free));
  }
  const element = wantedElement(build);

  const weapons = WEAPON_SLOTS.map(({ key, label }) => {
    if (key === exoSlot) {
      return {
        key, label, exotic: exoWeapon, pieces: [], title: exoWeapon.name,
        sub: [exoWeapon.weaponType, capitalize(exoWeapon.element)].filter(Boolean).join(' · '),
      };
    }
    const perks = bySlot[key] || [];
    const el = element && SLOT_ELEMENTS[key].includes(element) ? `${capitalize(element)} ` : '';
    if (!perks.length) {
      return {
        key, label, exotic: null, pieces: [], title: `Any ${el}${key === 'power' ? 'Power' : label} weapon`,
        sub: build.placement ? 'No perks picked' : 'Your pick: nothing here needs this slot',
      };
    }
    return {
      key, label, exotic: null, pieces: perks, weaponType: types[key],
      title: `Any legendary ${el}${types[key] || 'weapon'}`,
      sub: `with ${perks.map((p) => p.name).join(', ')}`,
    };
  });

  // Mods go on their own armor piece; general mods fill the emptiest one.
  const exoArmor = build.slots.exoticArmor?.[0] || null;
  let mods = Object.fromEntries(ARMOR_SLOTS.map((s) => [s.key, []]));
  if (build.placement) {
    mods = Object.fromEntries(ARMOR_SLOTS.map((s) => [s.key, build.placement.mods[s.key] || []]));
  } else {
    const general = [];
    for (const m of build.slots.armorMod || []) {
      const slot = ARMOR_SLOTS.find((s) => s.mod === m.slot);
      if (slot) mods[slot.key].push(m);
      else general.push(m);
    }
    for (const m of general) {
      const key = ARMOR_SLOTS.map((s) => s.key).sort((a, b) => mods[a].length - mods[b].length)[0];
      mods[key].push(m);
    }
  }
  const armor = ARMOR_SLOTS.map((s) => {
    const label = s.key === 'classItem' ? CLASS_ITEM[cls] || s.label : s.label;
    const exotic = exoArmor && exoArmor.armorSlot === s.armorSlot ? exoArmor : null;
    const pieces = mods[s.key];
    const modLine = pieces.length ? `Mods: ${pieces.map((m) => m.name).join(', ')}` : (build.placement ? 'No mods picked' : 'No mods needed here');
    return {
      key: s.key, label, exotic, pieces,
      title: exotic ? exotic.name : `Any legendary ${label}`,
      sub: exotic ? `Exotic ${label}${pieces.length ? ` · ${modLine}` : ''}` : modLine,
    };
  });
  return { weapons, armor };
}

// ---- small pictures ----

const GLYPHS = {
  weapon: 'M2 9h13l2-2h5v4h-3l-1 1h-5l-1.5 4h-3.5l1.5-4H6l-1.5 3H2z',
  helmet: 'M12 3C7 3 4 6.5 4 11v6l3 3h3v-5h4v5h3l3-3v-6c0-4.5-3-8-8-8zM7 10h10v2.5H7z',
  arms: 'M8 3h7l2 4v6l-2 2v6H9v-6l-2-2V7z',
  chest: 'M6 3l3 2h6l3-2 3 4-3 3v11H6V10L3 7z',
  legs: 'M6 3h12l-1 9-1 9h-3l-1-8-1 8H8l-1-9z',
  classItem: 'M8 3h8l2 18-6-3-6 3z',
};

function glyph(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'glyph');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', GLYPHS[name] || GLYPHS.weapon);
  svg.append(path);
  return svg;
}

// The picture in a gear slot. Every slot visual comes from here, so a 3D
// model viewer can later replace the icon in one place.
export function renderSlotVisual(model, slot, { big = false } = {}) {
  const isWeapon = WEAPON_SLOTS.some((s) => s.key === slot.key);
  if (slot.exotic) {
    const paths = big ? [slot.exotic.shot, slot.exotic.icon] : [slot.exotic.icon];
    // The glyph sits under the picture and shows when bungie.net is out of reach.
    return h('div', { class: `slot-visual exotic${big && slot.exotic.shot ? ' wide' : ''}` },
      glyph(isWeapon ? 'weapon' : slot.key), picture(model, paths, '', slot.exotic.name));
  }
  return h('div', { class: 'slot-visual legendary' },
    glyph(isWeapon ? 'weapon' : slot.key),
    slot.pieces.length ? h('div', { class: 'slot-badges' }, slot.pieces.slice(0, 3).map((p) => picture(model, [p.icon]))) : null);
}

// ---- the gear screen ----

const ABILITY_ORDER = ['super', 'classAbility', 'movement', 'melee', 'grenade', 'prismGrenade', 'transcendence'];

function slotButton(model, slot) {
  return h('button', { type: 'button', class: `slot${slot.exotic ? ' is-exotic' : ''}`, 'data-zoom': slot.key, 'data-slot': slot.key },
    renderSlotVisual(model, slot),
    h('span', { class: 'slot-text' },
      h('span', { class: 'slot-label' }, slot.label),
      h('span', { class: 'slot-title' }, slot.title),
      h('span', { class: 'slot-sub' }, slot.sub)));
}

function scTile(model, piece, extra = '') {
  return h('button', { type: 'button', class: `sc-tile k-${piece.kind}${extra}`, 'data-zoom': piece.id, title: piece.name },
    h('span', { class: 'sc-icon' }, picture(model, [piece.icon])),
    h('span', { class: 'sc-name' }, piece.name),
    h('span', { class: 'sc-kind' }, KIND_LABELS[piece.kind] || piece.kind));
}

// Text segments from explain.js: strings, and pieces shown as small chips.
function segments(model, list) {
  return list.map((s) => (typeof s === 'string' ? s
    : h('button', { type: 'button', class: 'ref', 'data-zoom': s.piece.id }, picture(model, [s.piece.icon]), s.piece.name)));
}

function renderExplain(model, build) {
  const ex = explainBuild(build);
  const d = ex.details;
  return h('section', { class: 'explain', 'aria-labelledby': 'explain-title' },
    h('h2', { id: 'explain-title' }, 'How this build works'),
    h('p', { class: 'explain-summary' }, segments(model, ex.summary)),
    ex.loop.steps.length ? h('div', {},
      h('h3', {}, ex.loop.closed ? 'The loop' : 'The chain'),
      h('ol', { class: `loop${ex.loop.closed ? ' closed' : ''}` }, ex.loop.steps.map((s) => h('li', {}, segments(model, s.text)))))
      : null,
    ex.extras.length ? h('div', {},
      h('h3', {}, 'Also working together'),
      h('ul', { class: 'extras' }, ex.extras.map((s) => h('li', {}, segments(model, s))))) : null,
    h('details', { class: 'numbers' },
      h('summary', {}, 'Details'),
      h('dl', {},
        h('dt', {}, 'Score'), h('dd', {}, d.score),
        h('dt', {}, 'Linked pairs'), h('dd', {}, d.links),
        h('dt', {}, 'Two-way loops'), h('dd', {}, d.loops),
        h('dt', {}, 'Coverage'), h('dd', { title: 'Share of what the build makes that it also uses (and the other way round)' }, `${d.coverage}%`),
        d.goals.length ? [h('dt', {}, 'Goals'), h('dd', {}, d.goals.join('; '))] : null),
      d.loose.length ? h('ul', { class: 'loose' }, d.loose.map((s) => h('li', {}, segments(model, s)))) : null));
}

// opts: {onZoom(key, el), onBack(), backLabel, title (replaces the subclass
// name as the heading), note (plain text under the top row), actions (an
// element for the row's buttons)}
export function renderGear(model, build, opts = {}) {
  const sc = build.subclass;
  const { weapons, armor } = gearSlots(build);
  const pick = (kinds) => kinds.flatMap((k) => build.slots[k] || []);
  const aspects = pick(['aspect']);
  const exo = build.slots.exoticArmor?.[0];
  const headline = [aspects.map((a) => a.name).join(' + '), exo?.name].filter(Boolean).join(' · ');

  const stage = h('div', { class: 'gear-stage' },
    h('div', { class: 'gear-col gear-weapons' }, h('h2', {}, 'Weapons'), weapons.map((s) => slotButton(model, s))),
    h('div', { class: 'gear-center' },
      h('div', { class: 'gear-art', style: sc.art ? `background-image:url("${iconUrl(model, sc.art)}")` : null }),
      h('div', { class: 'gear-emblem' }, picture(model, [sc.icon]), h('span', {}, sc.name))),
    h('div', { class: 'gear-col gear-armor' }, h('h2', {}, 'Armor'), armor.map((s) => slotButton(model, s))));

  const abilities = pick(ABILITY_ORDER);
  const root = h('div', { class: `gear el-${sc.element}` },
    h('div', { class: 'gear-top' },
      opts.onBack ? h('button', { type: 'button', class: 'gear-back', onclick: () => opts.onBack() }, opts.backLabel || '← Builds') : h('span'),
      h('div', { class: 'gear-title' },
        picture(model, [sc.icon]),
        h('div', {},
          h('h1', {}, opts.title || sc.name),
          h('div', { class: 'gear-sub' }, `${opts.title ? `${sc.name} · ` : ''}${capitalize(sc.cls)} · ${capitalize(sc.element)}${headline ? ` · ${headline}` : ''}`))),
      h('div', { class: 'gear-score' }, h('b', {}, Math.round(build.score)), h('span', {}, 'score'))),
    opts.actions || null,
    opts.note ? h('p', { class: 'gear-note' }, opts.note) : null,
    h('div', { class: 'gear-scene' }, stage),
    h('section', { class: 'gear-subclass', 'aria-label': 'Subclass' },
      h('div', { class: 'sc-group abilities' }, h('h3', {}, 'Abilities'),
        h('div', { class: 'sc-tiles' }, abilities.map((p) => scTile(model, p, p.kind === 'super' ? ' big' : '')))),
      h('div', { class: 'sc-group' }, h('h3', {}, 'Aspects'), h('div', { class: 'sc-tiles' }, aspects.map((p) => scTile(model, p)))),
      h('div', { class: 'sc-group' }, h('h3', {}, 'Fragments'), h('div', { class: 'sc-tiles' }, pick(['fragment']).map((p) => scTile(model, p)))),
      (build.slots.artifactPerk || []).length
        ? h('div', { class: 'sc-group' }, h('h3', {}, 'Artifact'), h('div', { class: 'sc-tiles' }, pick(['artifactPerk']).map((p) => scTile(model, p))))
        : null),
    renderExplain(model, build));

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-zoom]');
    if (el && root.contains(el)) opts.onZoom?.(el.dataset.zoom, el);
  });
  startTilt(root);
  return root;
}

// The stage floats and leans toward the pointer. Only a transform changes,
// once a frame, and only while the stage is on screen.
let tilt = null;
export function startTilt(root) {
  tilt?.stop();
  const stage = root.querySelector('.gear-stage');
  if (!stage || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = { x: 0, y: 0 };
  const cur = { x: 0, y: 0 };
  let raf = 0;
  let running = true;
  const onMove = (e) => {
    if (e.pointerType === 'touch') return;
    target.x = (e.clientX / innerWidth) * 2 - 1;
    target.y = (e.clientY / innerHeight) * 2 - 1;
  };
  const frame = (t) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!stage.isConnected || root.offsetParent === null) return;
    cur.x += (target.x - cur.x) * 0.06;
    cur.y += (target.y - cur.y) * 0.06;
    const ry = cur.x * 5 + Math.sin(t / 2700) * 1.2;
    const rx = -cur.y * 4 + Math.sin(t / 2100) * 0.8;
    const ty = Math.sin(t / 1600) * 5;
    stage.style.transform = `translateY(${ty.toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
  };
  addEventListener('pointermove', onMove, { passive: true });
  raf = requestAnimationFrame(frame);
  tilt = {
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      tilt = null;
    },
  };
}

export function stopGear() {
  tilt?.stop();
}

// ---- the zoom view ----

let zoomDlg = null;
let zoomOpts = {};
let closing = null;
let wantOpen = false;
let closeAsked = false;

// Ask the page to close the zoom (it decides how: history or hideZoom), once.
function askClose() {
  if (closeAsked) return;
  closeAsked = true;
  zoomOpts.onClose?.();
}

function getZoom() {
  if (zoomDlg) return zoomDlg;
  zoomDlg = h('dialog', { class: 'zoom', 'aria-label': 'Gear details' });
  document.body.append(zoomDlg);
  zoomDlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    askClose();
  });
  // The browser may close the dialog itself (a second Esc): keep the page in step.
  // The browser may close the dialog itself (Esc, even when the cancel is
  // refused): keep the page in step. Its close event can arrive late, after
  // the zoom has been hidden or opened again, so only a closed dialog the
  // page still wants open counts.
  zoomDlg.addEventListener('close', () => {
    if (wantOpen && !zoomDlg.open) askClose();
  });
  zoomDlg.addEventListener('click', (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) { zoomOpts.onZoom?.(z.dataset.zoom, z); return; }
    // A click on the empty space around the content closes.
    if (e.target === zoomDlg || e.target.classList.contains('zoom-shell') || e.target.classList.contains('zoom-close')) askClose();
  });
  return zoomDlg;
}


function perkCard(model, { name, icon, desc, why, zoom }) {
  const body = [
    h('span', { class: 'perk-icon' }, picture(model, [icon])),
    h('span', { class: 'perk-text' },
      h('span', { class: 'perk-name' }, name),
      h('span', { class: 'perk-desc' }, desc),
      why ? h('span', { class: `perk-why${why.linked ? '' : ' weak'}` }, why.text) : null),
  ];
  return zoom
    ? h('button', { type: 'button', class: 'perk-card', 'data-zoom': zoom }, body)
    : h('div', { class: 'perk-card' }, body);
}

function linkRow(model, piece, text) {
  return h('button', { type: 'button', class: 'link-row', 'data-zoom': piece.id },
    picture(model, [piece.icon]),
    h('span', {}, h('span', { class: 't' }, piece.name, ' ', h('span', { class: 'kind' }, `· ${pieceSubtitle(piece)}`)), h('span', { class: 'r' }, text)));
}

// What one piece links to: inside the build, and across the game.
function pieceLinks(model, piece, build, opts) {
  const tags = piece.tags;
  const makes = Object.keys(tags.makes).filter((k) => tags.makes[k] >= 1);
  const uses = Object.keys(tags.uses);
  const chip = (id) => keywordChip(id, opts.onGoal ? () => opts.onGoal(id) : null);
  // Links inside the build, one row per partner piece, strongest first.
  const byOther = new Map();
  for (const r of (build?.reasons.get(piece.index) || []).filter((x) => x.other).sort((x, y) => y.value - x.value)) {
    if (!byOther.has(r.other)) byOther.set(r.other, { other: r.other, texts: [] });
    byOther.get(r.other).texts.push(reasonText(r));
  }
  const inBuild = [...byOther.values()];
  const cls = piece.cls || build?.subclass.cls;
  const partnerList = partners(model, piece, { cls });
  return [
    inBuild.length ? h('div', { class: 'zoom-sec' },
      h('h3', {}, 'In this build'),
      h('div', { class: 'links-list' }, inBuild.slice(0, 10).map(({ other, texts }) => linkRow(model, other, texts.join('; '))))) : null,
    h('div', { class: 'zoom-sec' },
      h('h3', {}, cls ? `Works with (${capitalize(cls)})` : 'Works with'),
      partnerList.length
        ? h('div', { class: 'links-list' }, partnerList.map((o) => linkRow(model, o.piece, partnerReason(o))))
        : h('div', { class: 'muted' }, 'No links found from its text.')),
    h('div', { class: 'zoom-sec' },
      h('h3', {}, 'Tags (best guess from the text)'),
      h('div', { class: 'tagline' }, h('span', {}, 'Makes'), makes.length ? makes.map(chip) : h('span', { class: 'muted' }, '—')),
      h('div', { class: 'tagline' }, h('span', {}, 'Uses'), uses.length ? uses.map(chip) : h('span', { class: 'muted' }, '—')),
      piece.refs.length ? h('div', { class: 'tagline' }, h('span', {}, 'Names'), piece.refs.join(', ')) : null,
      tags.reqElement ? h('div', { class: 'muted' }, `Needs a ${capitalize(tags.reqElement)} Super or subclass.`) : null),
    opts.onSearch ? h('div', { class: 'zoom-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => opts.onSearch(piece.name) }, `Find builds with ${piece.name}`)) : null,
  ];
}

// target: {slot} from gearSlots, or {piece}.
function zoomContent(model, target, build, opts) {
  const { slot, piece } = target;
  const main = slot ? slot.exotic : piece;
  const why = main && build ? whyInBuild(build, main) : null;
  let figure;
  let label;
  let title;
  let sub;
  const cards = [];
  if (slot) {
    figure = renderSlotVisual(model, slot, { big: true });
    label = slot.label;
    title = slot.title;
    sub = slot.exotic ? pieceSubtitle(slot.exotic) : slot.sub;
    if (slot.exotic) {
      (slot.exotic.perks || []).forEach((p, i) => cards.push(perkCard(model, { ...p, why: i === 0 ? why : null })));
    } else if (slot.weaponType) {
      cards.push(h('p', { class: 'zoom-note' }, `Any legendary ${slot.weaponType} that rolls these perks fits. Pick a card to see what it links to.`));
    } else if (!slot.pieces.length) {
      cards.push(h('p', { class: 'zoom-note' }, slot.sub));
    }
    for (const p of slot.pieces) {
      cards.push(perkCard(model, { name: p.name, icon: p.icon, desc: p.desc, why: whyInBuild(build, p), zoom: p.id }));
    }
  } else {
    figure = h('div', { class: 'slot-visual exotic' }, picture(model, [piece.shot, piece.icon], '', piece.name));
    if (piece.shot) figure.classList.add('wide');
    label = KIND_LABELS[piece.kind] || piece.kind;
    title = piece.name;
    sub = pieceSubtitle(piece);
    const inBuild = build?.members.includes(piece);
    if (piece.perks?.length) piece.perks.forEach((p, i) => cards.push(perkCard(model, { ...p, why: i === 0 && inBuild ? why : null })));
    else cards.push(perkCard(model, { name: piece.name, icon: piece.icon, desc: piece.desc, why: inBuild ? why : null }));
  }
  const facts = main ? pieceFacts(main) : [];
  return h('div', { class: 'zoom-shell' },
    h('button', { type: 'button', class: 'zoom-close', 'aria-label': 'Close' }, 'Close ✕'),
    h('div', { class: 'zoom-grid' },
      h('div', { class: 'zoom-main' },
        h('div', { class: 'zoom-figure' }, figure),
        h('div', { class: 'zoom-head' },
          h('div', { class: 'zoom-label' }, label),
          h('h2', {}, title),
          h('div', { class: 'zoom-sub' }, sub),
          facts.length ? h('div', { class: 'zoom-facts' }, facts.join(' · ')) : null,
          why && !cards.some((c) => c.querySelector?.('.perk-why')) ? h('div', { class: 'perk-why' }, why.text) : null)),
      h('div', { class: 'zoom-cards' }, cards),
      main ? h('div', { class: 'zoom-links' }, pieceLinks(model, main, build, opts)) : null));
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// opts: {build, source (element the zoom flies from), onClose, onZoom(key, el), onGoal(kw), onSearch(text)}
export function showZoom(model, target, opts = {}) {
  const dlg = getZoom();
  zoomOpts = opts;
  closeAsked = false;
  wantOpen = true;
  if (closing) { closing.cancel(); closing = null; }
  const el = target.slot?.exotic?.element || target.piece?.element || opts.build?.subclass.element;
  dlg.className = `zoom${el ? ` el-${el}` : ''}`;
  dlg.replaceChildren(zoomContent(model, target, opts.build, opts));
  const wasOpen = dlg.open;
  if (!wasOpen) dlg.showModal();
  dlg.scrollTop = 0;
  dlg.querySelector('.zoom-close').focus({ preventScroll: true });
  if (reduced()) return;

  // Fly the picture from its slot to its place, then float the cards in.
  const fig = dlg.querySelector('.zoom-figure');
  const src = opts.source && opts.source.isConnected
    ? (opts.source.querySelector('.slot-visual, .sc-icon, img') || opts.source).getBoundingClientRect() : null;
  const dst = fig.getBoundingClientRect();
  if (src && src.width && dst.width) {
    const sx = src.width / dst.width;
    const sy = src.height / dst.height;
    fig.animate([
      { transformOrigin: '0 0', transform: `translate(${src.left - dst.left}px, ${src.top - dst.top}px) scale(${sx}, ${sy})`, opacity: 0.6 },
      { transformOrigin: '0 0', transform: 'none', opacity: 1 },
    ], { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)' });
  } else {
    fig.animate([{ transform: 'scale(.85) translateZ(0)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  dlg.querySelectorAll('.zoom-head, .perk-card, .zoom-note').forEach((c, i) => {
    c.animate([
      { opacity: 0, transform: 'perspective(800px) translateX(40px) rotateY(-18deg)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 480, delay: 160 + i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
  });
}

export function hideZoom() {
  const dlg = zoomDlg;
  wantOpen = false;
  if (!dlg?.open || closing) return;
  if (reduced()) { dlg.close(); return; }
  closing = dlg.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.97)' }], { duration: 160, easing: 'ease-in' });
  closing.onfinish = () => {
    closing = null;
    dlg.close();
  };
}

export function zoomOpen() {
  return !!zoomDlg?.open && !closing;
}

// Find what a zoom key means for a build: a slot key or a piece id.
export function zoomTarget(model, build, key) {
  if (!key) return null;
  if (/^\d+$/.test(key)) {
    const piece = model.byId.get(key);
    return piece ? { piece } : null;
  }
  if (!build) return null;
  const { weapons, armor } = gearSlots(build);
  const slot = [...weapons, ...armor].find((s) => s.key === key);
  return slot ? { slot } : null;
}
