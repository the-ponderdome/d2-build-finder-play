// Tags a piece with what it MAKES and what it USES, from its description and
// its kind. Reads the keyword table in keywords.js. Pure functions: the same
// code runs in the browser and in the Node tests.

import { KEYWORDS } from './keywords.js?v=ffed3d3';

// "While X, Y" / "After X, Y": X is the condition (uses), Y the effect.
const LEAD = /^(while|when|whenever|after|if|upon|during|each time|every time|once|on|for each|until|as long as|before|with|whilst)\b/i;
// Sentences that start with a command ("Throw a grenade that...") have no
// condition part.
const IMPERATIVE = /^(throw|summon|fire|hurl|form|unleash|cast|dodge|hold|activate|create|weave|chain|thrust|release|conjure|shoot|slam|launch|leap|strike|grant|make|emit|deploy|call|charge|perform|send|become|transform|blink|dash|glide|jump|teleport|swing|project|overcharge|sprint|convert|raise|fly|surround|engulf|infuse|detonate|rush|twist|encase|bestow|imbue|manifest|harness|instantly|quickly|toss|plant|tear|rip|an?|this|the weapon|fires|shoots|tap|press|reactivate|consume|achieve|gain|increases?|improves?|provides?)\b/i;
// "Defeat X to do Y": X is the condition.
const IMPERATIVE_TO = /^(defeat|destroy|shatter|collect|pick up|damage|kill|land|hit|deal|apply|freeze|suspend|sever|jolt|use|stand)\b/i;
// The verb that ends the condition in "Defeating a jolted target makes you
// amplified" or "Your Arc grenades jolt targets".
const MAIN_VERB = /\b(grants?|gives?|creates?|makes?|causes?|spawns?|generates?|restores?|refunds?|reduces?|increases?|extends?|emits?|releases?|triggers?|heals?|cures?|appl(y|ies)|inflicts?|ha(s|ve) a chance|becomes?|recharges?|returns?|overcharges?|boosts?|unleash(es)?|consumes?|summons?|will|also|temporarily|briefly|partially|fully|immediately|starts?|activates?|is|are|deals?|explodes?|detonates?|may|can|gains?|jolt|jolts|blinds?|scorch(es)?|ignites?|weakens?|suppress(es)?|slows?|freezes?|shatters?|suspends?|severs?|unravels?|reloads?|fills?|amplifies|charges?|stores?|has|do|does)\b/i;
// Effects that make an existing buff better ("Frost Armor has increased
// duration") use the buff, they do not make it.
const IMPROVES = /(increased duration|extend\w* (the |its )?duration|lasts? (longer|twice as long)|(is|are) improved|(is|are) enhanced|have enhanced|more effective|increased (maximum )?stack|from all sources|effects applied to you)/i;
const CONSUME_BEFORE = /(consum\w*|drain\w*|expend\w*|spend\w*|lose|remov\w*)\s+(an?\s+|your\s+|all\s+|one\s+|the\s+|\w+\s+)?$/i;
const CONSUME_AFTER = /^\s*(is|are)?\s*(consumed|expended|depleted|drained)/i;
const PICKUP_BEFORE = /(pick(s|ing|ed)?\s+up|collect(s|ing|ed)?|absorb(s|ing|ed)?|grab(s|bing)?|destroy(s|ing)?|walk\w* (over|through)|pass\w* through)\s+(an?\s+|the\s+|your\s+|nearby\s+|any\s+|one\s+|\w+\s+)?$/i;

const ELEMENT_REQ = /(?:while|with|when|if)\s+(?:you\s+have\s+|using\s+)?(?:an?\s+|your\s+)?(arc|solar|void|stasis|strand)\s+(super|subclass)\b/i;

const STAT_KEYWORDS = { Grenade: 'grenadeEnergy', Melee: 'meleeEnergy', Class: 'classEnergy', Super: 'superEnergy' };
const RESOURCES = new Set(['grenadeEnergy', 'meleeEnergy', 'classEnergy', 'superEnergy']);

// A list like "grenade, melee, and class ability regeneration" makes all of them.
const ENERGY_LIST = /((?:grenade|melee|class ability|super)(?:,\s*|,?\s+(?:and|or)\s+))+(?:grenade|melee|class ability|super)\s+(energy|regen\w*|recharge|cooldowns?)/gi;
const ALL_ABILITIES = /\b(ability energy|abilities (regenerate|recharge)|ability (regeneration|recharge|cooldowns?))\b/i;

export function sentences(text) {
  return String(text || '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?;])\s+/))
    // Drop short button labels: "Grenade: Hold to...", "Light Attack: Throw..."
    .map((s) => s.replace(/^([A-Z][\w'’ -]{0,24}):\s+/, ''))
    .map((s) => s.trim())
    .filter(Boolean);
}

// Split one sentence into [condition, effect].
export function splitSentence(s) {
  if (LEAD.test(s)) {
    const comma = s.indexOf(',');
    if (comma > 0) return [s.slice(0, comma), s.slice(comma + 1)];
    return [s, ''];
  }
  if (IMPERATIVE_TO.test(s)) {
    const to = s.search(/\bto\b/);
    if (to > 0) return [s.slice(0, to), s.slice(to)];
  }
  if (IMPERATIVE.test(s)) return ['', s];
  // Skip the first word so a sentence that starts with a verb-like noun
  // ("Shattering...") is not cut at once.
  const firstSpace = s.indexOf(' ');
  if (firstSpace < 0) return ['', s];
  const rest = s.slice(firstSpace);
  const m = rest.match(MAIN_VERB);
  if (!m) return ['', s];
  const cut = firstSpace + m.index;
  return [s.slice(0, cut), s.slice(cut)];
}

function add(map, id, strength = 1) {
  map[id] = Math.max(map[id] || 0, strength);
}

// Classify every mention of keyword kw in an effect clause.
function effectMentions(kw, clause, fullSentence) {
  let makes = false;
  let uses = false;
  const re = new RegExp(kw.match.source, 'gi');
  let m;
  while ((m = re.exec(clause))) {
    const before = clause.slice(0, m.index);
    const after = clause.slice(m.index + m[0].length);
    const around = clause.slice(Math.max(0, m.index - 40), m.index + m[0].length + 30);
    const isState = kw.state && new RegExp(kw.state.source, 'i').test(around)
      && stateCovers(kw.state, clause, m.index, m[0].length);
    const isUse = kw.use && stateCovers(kw.use, clause, m.index, m[0].length);
    const isMake = kw.make && stateCovers(kw.make, clause, m.index, m[0].length);
    if (isMake && !isUse) makes = true;
    else if (isUse || isState) uses = true;
    else if (CONSUME_BEFORE.test(before) || CONSUME_AFTER.test(after)) uses = true;
    else if (kw.pickup && PICKUP_BEFORE.test(before)) uses = true;
    else if (IMPROVES.test(fullSentence)) uses = true;
    else if (RESOURCES.has(kw.id) && stateCovers(ENERGY_LIST, clause, m.index, m[0].length)) makes = true;
    else if (RESOURCES.has(kw.id)) uses = true;
    else makes = true;
  }
  return { makes, uses };
}

// Does regex re match a span of text that overlaps [start, start+len)?
function stateCovers(re, text, start, len) {
  const g = new RegExp(re.source, 'gi');
  let m;
  while ((m = g.exec(text))) {
    const a = m.index;
    const b = m.index + m[0].length;
    if (a < start + len && b > start) return true;
    if (m[0].length === 0) g.lastIndex++;
  }
  return false;
}

// Tag the text alone. Returns { makes: {id: strength}, uses: {id: strength} }.
export function tagText(text) {
  const makes = {};
  const uses = {};
  for (const s of sentences(text)) {
    const [cond, effect] = splitSentence(s);
    for (const kw of KEYWORDS) {
      if (cond && kw.match.test(cond)) {
        if (kw.make && kw.make.test(cond) && !kw.useOnly && !RESOURCES.has(kw.id)) add(makes, kw.id);
        else if (!kw.makeOnly) add(uses, kw.id);
      }
      if (effect && kw.match.test(effect)) {
        const r = effectMentions(kw, effect, s);
        if (r.makes) {
          if (kw.useOnly) add(uses, kw.id);
          else add(makes, kw.id);
        }
        if (r.uses && !kw.makeOnly) add(uses, kw.id);
      }
    }
    // Energy lists and "ability energy" make several resources at once.
    const target = effect || s;
    for (const m of target.matchAll(ENERGY_LIST)) {
      for (const word of m[0].match(/grenade|melee|class ability|super/gi)) {
        add(makes, { grenade: 'grenadeEnergy', melee: 'meleeEnergy', 'class ability': 'classEnergy', super: 'superEnergy' }[word.toLowerCase()]);
      }
    }
    if (ALL_ABILITIES.test(effect) && !/(class|grenade|melee|super) ability (energy|regen|recharge|cooldown)/i.test(effect)) {
      for (const id of ['grenadeEnergy', 'meleeEnergy', 'classEnergy']) add(makes, id);
    }
  }
  return { makes, uses };
}

// Text that describes what the piece does (exotics: their perks only).
export function pieceText(piece) {
  if (piece.perks?.length) return piece.perks.map((p) => p.desc).join('\n');
  // Plain stat mods ("+10 Grenade") have no text worth reading; stats count below.
  if (piece.stats && /^[+-]\d+ \w+(, [+-]\d+ \w+)*$/.test(piece.desc || '')) return '';
  return piece.desc || '';
}

// Full tags for a piece: text tags plus rules from its kind and stats.
export function tagPiece(piece) {
  const { makes, uses } = tagText(pieceText(piece));
  switch (piece.kind) {
    case 'grenade': case 'prismGrenade': add(uses, 'grenadeEnergy'); break;
    case 'melee': add(uses, 'meleeEnergy'); break;
    case 'classAbility': add(uses, 'classEnergy'); break;
    case 'super': add(uses, 'superEnergy'); break;
    case 'transcendence': add(makes, 'transcendence'); break;
    case 'exoticWeapon':
      if (piece.element && piece.element !== 'kinetic') add(makes, `${piece.element}Weapons`);
      break;
    default: break;
  }
  // Stat bonuses (fragments, stat mods) are a weak way of making energy.
  for (const [stat, value] of Object.entries(piece.stats || {})) {
    const id = STAT_KEYWORDS[stat];
    if (id && value > 0) add(makes, id, 0.5);
  }
  // Implied tags: making Jolt also makes a debuff, etc.
  for (const kw of KEYWORDS) {
    if (!makes[kw.id]) continue;
    for (const other of kw.implies || []) add(makes, other, makes[kw.id]);
    for (const other of kw.makerUses || []) add(uses, other, makes[kw.id]);
  }
  const req = pieceText(piece).match(ELEMENT_REQ);
  return {
    makes,
    uses,
    reqElement: req ? req[1].toLowerCase() : null,
  };
}

// Names of other abilities a piece mentions ("Thunderclap", "Arc Staff").
// abilityNames: list of names to look for. Case-sensitive, whole words.
export function findNameRefs(piece, nameRegex) {
  if (!nameRegex) return [];
  const text = pieceText(piece);
  const found = new Set();
  for (const m of text.matchAll(nameRegex)) {
    if (m[0] !== piece.name) found.add(m[0]);
  }
  return [...found];
}

export function buildNameRegex(names) {
  const list = [...new Set(names)].filter((n) => n && n.length > 3)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!list.length) return null;
  return new RegExp(`(?<![\\w'])(${list.join('|')})(?![\\w'])`, 'g');
}
