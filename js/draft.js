// Custom builds without the page: what a player may pick for each slot (the
// rules), how a draft is repaired against the game data, and how a draft
// becomes the same build object the finder returns (so the gear screen, the
// score and the "how it works" text are the finder's own).
//
// A draft is the plain object from share.js. Everything here is a pure
// function of (model, draft) and returns a new draft; nothing touches the DOM.

import { describeBuild, resolveQuery } from './engine.js?v=b5486c1';
import {
  scoreBuild, linkKeywords, names, requirementPenalty, buildElements, goalValue, pairValue, NAMED_KINDS,
} from './scoring.js?v=b5486c1';
import { ARMOR_SLOTS, WEAPON_SLOTS, gearSlots, commonWeaponType } from './gear.js?v=b5486c1';
import { SHARE_SLOTS, emptyDraft, cleanText, LIMITS } from './share.js?v=b5486c1';
import { whyLine, capitalize } from './ui.js?v=b5486c1';

export const MAX_MOD_COST = 10;   // energy an armor piece holds
export const MAX_MODS = 3;        // mods on one armor piece
export const MAX_PERKS = 3;       // perks asked of one legendary weapon
export const MAX_ARTIFACT = 12;   // artifact perks that can be unlocked at once

// What each draft slot holds. max is the most pieces; fragment's depends on
// the aspects, and a weapon slot the exotic weapon fills holds none.
export const SLOT_INFO = {
  super: { label: 'Super', kind: 'super', max: 1 },
  grenade: { label: 'Grenade', kind: 'grenade', max: 1 },
  melee: { label: 'Melee', kind: 'melee', max: 1 },
  classAbility: { label: 'Class ability', kind: 'classAbility', max: 1 },
  movement: { label: 'Jump', kind: 'movement', max: 1 },
  aspect: { label: 'Aspects', one: 'Aspect', kind: 'aspect', max: 2 },
  fragment: { label: 'Fragments', one: 'Fragment', kind: 'fragment', max: null },
  exoticArmor: { label: 'Exotic armor', kind: 'exoticArmor', max: 1 },
  exoticWeapon: { label: 'Exotic weapon', kind: 'exoticWeapon', max: 1 },
  artifactPerk: { label: 'Artifact perks', one: 'Artifact perk', kind: 'artifactPerk', max: MAX_ARTIFACT },
};
for (const a of ARMOR_SLOTS) SLOT_INFO[`mod.${a.key}`] = { label: `${a.label} mods`, one: 'Armor mod', kind: 'armorMod', armor: a, max: MAX_MODS };
for (const w of WEAPON_SLOTS) SLOT_INFO[`perk.${w.key}`] = { label: `${w.label} weapon perks`, one: 'Weapon perk', kind: 'weaponPerk', weapon: w.key, max: MAX_PERKS };

// Slots whose pieces come from the chosen subclass.
export const SUBCLASS_SLOTS = new Set(['super', 'grenade', 'melee', 'classAbility', 'movement', 'aspect', 'fragment']);
// The order pieces go into a build (as the finder fills it: engine.js SLOTS).
export const BUILD_ORDER = ['aspect', 'super', 'grenade', 'melee', 'classAbility', 'movement', 'exoticArmor', 'fragment',
  'exoticWeapon', ...ARMOR_SLOTS.map((a) => `mod.${a.key}`), 'artifactPerk', ...WEAPON_SLOTS.map((w) => `perk.${w.key}`)];
// What a finished build has at least (the rest is optional).
const CORE = ['super', 'grenade', 'melee', 'classAbility', 'movement', 'aspect', 'fragment'];

export const slotLabel = (slot) => SLOT_INFO[slot].label;

// ---- reading a draft ----

export function subclassOf(model, draft) {
  return model.subclasses.find((s) => s.id === draft.sc && s.cls === draft.cls) || null;
}

export function piecesIn(model, draft, slot) {
  return (draft.pieces[slot] || []).map((id) => model.byId.get(id)).filter(Boolean);
}

function allChosen(model, draft) {
  return SHARE_SLOTS.flatMap((slot) => piecesIn(model, draft, slot));
}

// Every piece a slot could hold for this draft, before the other picks narrow it.
export function pool(model, draft, slot) {
  const info = SLOT_INFO[slot];
  const sc = subclassOf(model, draft);
  switch (info.kind) {
    case 'exoticArmor': return (model.byKind.exoticArmor || []).filter((p) => p.cls === draft.cls);
    case 'exoticWeapon': return model.byKind.exoticWeapon || [];
    case 'artifactPerk': return model.byKind.artifactPerk || [];
    case 'armorMod':
      return (model.byKind.armorMod || []).filter((p) => (!p.cls || p.cls === draft.cls) && (p.slot === info.armor.mod || p.slot === 'general'));
    case 'weaponPerk': return (model.byKind.weaponPerk || []).filter((p) => p.slotTypes?.[info.weapon]?.length);
    default: return sc?.pools[info.kind] || [];
  }
}

// The weapon slot the exotic weapon takes, or null.
export function exoticWeaponSlot(model, draft) {
  const w = piecesIn(model, draft, 'exoticWeapon')[0];
  return w ? (w.weaponSlot || 'energy') : null;
}

// How many pieces a slot can hold right now.
export function capacity(model, draft, slot) {
  const info = SLOT_INFO[slot];
  if (slot === 'fragment') return piecesIn(model, draft, 'aspect').reduce((s, a) => s + (a.fragmentSlots || 0), 0);
  if (info.kind === 'weaponPerk' && exoticWeaponSlot(model, draft) === info.weapon) return 0;
  return info.max;
}

// Why a piece cannot be added to a slot, or null when it can. replace: the
// slot holds one piece and this pick takes its place.
export function whyNot(model, draft, slot, piece, { replace = false } = {}) {
  const info = SLOT_INFO[slot];
  if (!pool(model, draft, slot).includes(piece)) {
    if (SUBCLASS_SLOTS.has(slot)) return `Not part of ${subclassOf(model, draft)?.name || 'this subclass'}.`;
    if (info.kind === 'exoticArmor') return `Not a ${capitalize(draft.cls)} exotic.`;
    return 'Not available for this build.';
  }
  const mine = new Set(draft.pieces[slot]);
  for (const other of SHARE_SLOTS) {
    if (other === slot && replace) continue;
    for (const p of piecesIn(model, draft, other)) {
      if (p === piece) return other === slot ? 'Already picked.' : `Already in this build (${slotLabel(other).toLowerCase()}).`;
      if (p.kind === piece.kind && p.name === piece.name) return 'A piece with this name is already in this build.';
    }
  }
  const cap = capacity(model, draft, slot);
  if (cap === 0) {
    if (slot === 'fragment') return 'Pick aspects first: they decide how many fragments fit.';
    return `The exotic weapon takes this slot.`;
  }
  const have = replace ? 0 : mine.size;
  if (have >= cap) return cap === 1 ? 'This slot holds one piece.' : `All ${cap} places are taken. Remove one first.`;
  if (info.kind === 'armorMod') {
    const used = piecesIn(model, draft, slot).reduce((s, m) => s + (m.cost || 0), 0);
    if (used + (piece.cost || 0) > MAX_MOD_COST) return `Needs ${piece.cost} energy; this piece has ${MAX_MOD_COST - used} left.`;
  }
  if (info.kind === 'weaponPerk') {
    const list = piecesIn(model, draft, slot);
    if (list.length && !commonWeaponType([...list, piece], info.weapon)) return 'No weapon type rolls this together with the other perks here.';
  }
  return null;
}

// null when the piece can be picked (or is picked and would be removed).
export function canPick(model, draft, slot, piece) {
  if (draft.pieces[slot].includes(piece.id)) return null;
  return whyNot(model, draft, slot, piece, { replace: SLOT_INFO[slot].max === 1 });
}

// ---- changing a draft ----

function withPieces(draft, slot, ids) {
  return { ...draft, pieces: { ...draft.pieces, [slot]: ids } };
}

// Pick a piece (or take it out when it is picked). Returns {draft, reason}:
// reason says why nothing changed. A change that frees capacity (aspects
// that hold fewer fragments, an exotic weapon taking a perk slot) trims
// what no longer fits.
export function pick(model, draft, slot, piece) {
  const reason = canPick(model, draft, slot, piece);
  if (reason) return { draft, reason };
  const list = draft.pieces[slot];
  let next;
  if (list.includes(piece.id)) next = list.filter((id) => id !== piece.id);
  else if (SLOT_INFO[slot].max === 1) next = [piece.id];
  else next = [...list, piece.id];
  return { draft: repairDraft(model, withPieces(draft, slot, next)).draft, reason: null };
}

export function clearSlot(model, draft, slot) {
  return repairDraft(model, withPieces(draft, slot, [])).draft;
}

// Choose the subclass: its own pieces are cleared, the rest stays.
export function setSubclass(model, draft, scId) {
  if (scId === draft.sc) return draft;
  const next = { ...draft, sc: scId, pieces: { ...draft.pieces } };
  for (const slot of SUBCLASS_SLOTS) next.pieces[slot] = [];
  return repairDraft(model, next).draft;
}

export function setText(draft, { name, note }) {
  return {
    ...draft,
    name: name === undefined ? draft.name : cleanText(name, LIMITS.name),
    note: note === undefined ? draft.note : cleanText(note, LIMITS.note),
  };
}

// ---- repairing a draft ----

// A draft (from a link, from storage, after an edit) made to fit the game
// data and the rules. Pieces that do not fit are dropped, and each one is
// listed in issues:
//   {type: 'unknown', id, slot}                      not in the data (the manifest changed)
//   {type: 'invalid', id, name, slot, reason}        in the data, but not allowed here
//   {type: 'orphan', id, name, slot}                 needs a subclass the data no longer has
// Spaces for text are cleaned. Slots are filled in SHARE_SLOTS order, so the
// aspects are in place before the fragments and the exotic weapon before the perks.
export function repairDraft(model, raw) {
  const issues = [];
  const draft = emptyDraft(null, null);
  draft.name = cleanText(raw.name, LIMITS.name);
  draft.note = cleanText(raw.note, LIMITS.note);
  draft.goals = [...new Set((raw.goals || []).map(String))].filter((g) => resolveQuery(model, { goals: [g] }).goals.length).slice(0, LIMITS.goals);

  let cls = ['titan', 'hunter', 'warlock'].includes(raw.cls) ? raw.cls : null;
  let sc = raw.sc ? model.subclasses.find((s) => s.id === String(raw.sc)) : null;
  if (raw.sc && !sc) issues.push({ type: 'unknown', id: String(raw.sc), slot: 'subclass' });
  if (sc && cls && sc.cls !== cls) {
    issues.push({ type: 'invalid', id: sc.id, name: sc.name, slot: 'subclass', reason: `${sc.name} is a ${capitalize(sc.cls)} subclass, but this build is for ${capitalize(cls)}.` });
    sc = null;
  }
  if (sc && !cls) cls = sc.cls;
  draft.cls = cls;
  draft.sc = sc ? sc.id : null;

  for (const slot of SHARE_SLOTS) {
    for (const id of raw.pieces?.[slot] || []) {
      const piece = model.byId.get(String(id));
      if (!piece) {
        issues.push({ type: 'unknown', id: String(id), slot });
        continue;
      }
      if (!sc && SUBCLASS_SLOTS.has(slot)) {
        issues.push({ type: 'orphan', id: piece.id, name: piece.name, slot });
        continue;
      }
      const reason = whyNot(model, draft, slot, piece);
      if (reason) {
        issues.push({ type: 'invalid', id: piece.id, name: piece.name, slot, reason });
        continue;
      }
      draft.pieces[slot].push(piece.id);
    }
  }
  return { draft, issues };
}

// One issue as a sentence.
export function issueText(issue) {
  const where = issue.slot === 'subclass' ? 'subclass' : slotLabel(issue.slot).toLowerCase().replace(/s$/, '');
  switch (issue.type) {
    case 'unknown': return `A ${where} (id ${issue.id}) is not in the game data any more.`;
    case 'orphan': return `${issue.name} needs a subclass that is not in the game data any more.`;
    default: return `${issue.name}: ${issue.reason}`;
  }
}

// ---- draft <-> build ----

// The finder's build object for a draft, or null without a subclass. Mods
// and perks keep the armor piece and weapon slot they were put in
// (build.placement), which the gear screen reads.
export function buildFromDraft(model, draft) {
  const sc = subclassOf(model, draft);
  if (!sc) return null;
  const members = [...(sc.pools.transcendence || []), ...(sc.pools.prismGrenade || [])];
  const placement = { mods: {}, perks: {} };
  for (const slot of BUILD_ORDER) {
    const list = piecesIn(model, draft, slot);
    members.push(...list);
    if (slot.startsWith('mod.')) placement.mods[slot.slice(4)] = list;
    if (slot.startsWith('perk.')) placement.perks[slot.slice(5)] = list;
  }
  const { goals } = resolveQuery(model, { goals: draft.goals });
  const score = scoreBuild(sc, members, goals, { allAbilityNames: model.allAbilityNames });
  const build = describeBuild(model, { subclass: sc, members, score }, goals);
  build.placement = placement;
  return build;
}

// A found build as a draft to customise. Mods and perks go where the gear
// screen put them; a perk the screen could not place on any weapon is left out.
export function draftFromBuild(build, { goals = [], name = '', note = '' } = {}) {
  const sc = build.subclass;
  const draft = emptyDraft(sc.cls, sc.id);
  for (const slot of ['super', 'grenade', 'melee', 'classAbility', 'movement', 'aspect', 'fragment', 'exoticArmor', 'exoticWeapon', 'artifactPerk']) {
    draft.pieces[slot] = (build.slots[slot] || []).map((p) => p.id);
  }
  const { weapons, armor } = gearSlots(build);
  for (const a of armor) draft.pieces[`mod.${a.key}`] = a.pieces.map((p) => p.id);
  for (const w of weapons) if (!w.exotic) draft.pieces[`perk.${w.key}`] = w.pieces.map((p) => p.id);
  draft.goals = goals;
  draft.name = cleanText(name, LIMITS.name);
  draft.note = cleanText(note, LIMITS.note);
  return draft;
}

export function defaultName(model, draft) {
  const sc = subclassOf(model, draft);
  return sc ? `My ${sc.name} build` : `My ${capitalize(draft.cls || 'new')} build`;
}

// The core slots that are not full yet: [{slot, label, have, need}].
export function missingSlots(model, draft) {
  if (!subclassOf(model, draft)) return [];
  return CORE.map((slot) => ({ slot, label: slotLabel(slot), have: draft.pieces[slot].length, need: capacity(model, draft, slot) }))
    .filter((s) => s.have < s.need);
}

// ---- "fits your build" hints ----

// For each candidate piece of a slot: how well it links to the rest of the
// build, from the engine's own links. {value, level, text, warn}. The piece
// the candidate would replace (single-piece slots) is left out.
export function fitHints(model, draft, slot, candidates) {
  const sc = subclassOf(model, draft);
  const info = SLOT_INFO[slot];
  const replaced = info.max === 1 ? new Set(draft.pieces[slot]) : new Set();
  const members = [...(sc?.pools.transcendence || []), ...(sc?.pools.prismGrenade || []), ...allChosen(model, draft).filter((p) => !replaced.has(p.id))];
  const { goals } = resolveQuery(model, { goals: draft.goals });
  const goalKws = new Set(goals.flatMap((g) => g.keywords));
  const ctx = {
    allAbilityNames: model.allAbilityNames,
    abilityNames: new Set(members.filter((p) => NAMED_KINDS.has(p.kind)).map((p) => p.name)),
    elements: sc ? buildElements(sc, members) : new Set(),
  };
  const out = new Map();
  for (const c of candidates) {
    const reasons = [];
    let value = goalValue(c, goals);
    for (const m of members) {
      if (m === c) continue;
      value += pairValue(c, m, goalKws);
      for (const l of linkKeywords(c, m, goalKws)) reasons.push({ value: l.value, type: 'makes', kw: l.kw, other: m });
      for (const l of linkKeywords(m, c, goalKws)) reasons.push({ value: l.value, type: 'uses', kw: l.kw, other: m });
      if (names(c, m)) reasons.push({ value: 5, type: 'boosts', other: m });
      if (names(m, c)) reasons.push({ value: 5, type: 'boostedBy', other: m });
    }
    const warn = sc && requirementPenalty(c, ctx) < 0;
    const level = value >= 8 ? 'great' : value >= 3 ? 'good' : value > 0 ? 'some' : 'none';
    out.set(c.id, { value, level, text: reasons.length ? whyLine(reasons, 2) : '', warn });
  }
  return out;
}

export const FIT_LABELS = { great: 'Great fit', good: 'Good fit', some: 'Some fit', none: 'No link yet' };
