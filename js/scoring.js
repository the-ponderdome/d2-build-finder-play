// How builds are scored. Every number that decides a ranking lives in RULES;
// change them here and the tests in test/scoring.test.mjs show what moved.
//
// A build is a set of pieces. Each piece has tags (see tagger.js):
//   makes: {keywordId: strength}   strength 1 = from its text, 0.5 = from a stat bonus
//   uses:  {keywordId: strength}
//   refs:  names of other abilities it mentions ("Thunderclap")
//
// The score adds up:
//   links     A makes X and B uses X ("Spark of Shock makes Jolt for Flow State")
//   loops     A feeds B and B feeds A (a piece refunds what another spends)
//   named     A names B ("Point-Contact Cannon Brace" names "Thunderclap")
//   goals     pieces that make or use what you asked for
//   coverage  share of what the build makes that it also uses, and of what it
//             uses that it also makes: a build that only makes (or only
//             uses) loses up to RULES.coverage of its points
//   penalties pieces that link to nothing, exotics whose named ability or
//             element is missing

import { KEYWORD_BY_ID } from './keywords.js?v=b5486c1';

export const RULES = {
  link: 1,              // × keyword weight (keywords.js) × strength
  goalLinkBoost: 3,     // a link through a goal keyword counts this many times
  offGoalLink: 0.4,     // with goals picked, other links count this much
  maxLinksPerPair: 3,   // only the best 3 keywords between two pieces count
  loop: 2,              // A feeds B and B feeds A
  named: 5,             // A names B
  goalMakes: 5,         // a piece makes a goal keyword
  goalUses: 3,          // a piece uses a goal keyword
  goalBothSides: 6,     // the build both makes and uses a goal keyword
  goalMissing: -20,     // nothing in the build makes or uses a goal
  textMatch: 30,        // a piece's name matches the free-text search (a third for its text)
  coverage: 0.3,        // a build that feeds none of its own keywords loses 30% of its points
  loner: -2,            // an optional piece (fragment, exotic, mod, perk) with no link
  unmetName: -6,        // a piece names abilities and the build has none of them
  wrongElement: -12,    // a piece needs a Void Super (say) and the build has none
};

// Plain-words notes for the About page, one per rule.
export const RULE_NOTES = {
  link: 'Points for each link (A makes X, B uses X), times the keyword weight and the tag strength.',
  goalLinkBoost: 'A link through one of your goals counts this many times.',
  offGoalLink: 'With goals picked, links through other keywords count this much.',
  maxLinksPerPair: 'Between two pieces, only the best this-many keywords count.',
  loop: 'Bonus when two pieces feed each other both ways (a loop).',
  named: 'A piece names another by name ("Point-Contact Cannon Brace" names Thunderclap).',
  goalMakes: 'A piece makes one of your goals.',
  goalUses: 'A piece uses one of your goals.',
  goalBothSides: 'The build both makes and uses a goal.',
  goalMissing: 'Nothing in the build makes or uses a goal.',
  textMatch: 'A piece whose name matches your free-text search (a third of this when only its description matches).',
  coverage: 'Share of points lost when nothing in the build uses what it makes (and nothing makes what it uses).',
  loner: 'An optional piece (fragment, exotic, mod, perk) that links to nothing.',
  unmetName: 'A piece names abilities and the build has none of them.',
  wrongElement: 'A piece needs a Super or subclass of an element the build lacks.',
};

// Pieces the build has to fill anyway: a loner penalty makes no sense there.
export const OPTIONAL_KINDS = new Set(['fragment', 'exoticArmor', 'exoticWeapon', 'armorMod', 'artifactPerk', 'weaponPerk']);
// Ability kinds whose names other pieces refer to.
export const NAMED_KINDS = new Set(['super', 'grenade', 'melee', 'classAbility', 'movement', 'aspect', 'prismGrenade']);

function weightOf(id) {
  return KEYWORD_BY_ID[id]?.weight ?? 1;
}

// Keywords through which a feeds b, best first: [{kw, value}].
const NO_GOALS = new Set();

function makesList(piece) {
  // Cached [keyword, strength] pairs: this runs millions of times per search.
  if (!piece.tags.makesList) piece.tags.makesList = Object.entries(piece.tags.makes);
  return piece.tags.makesList;
}

function keywordValue(kw, strength, goalKws) {
  let value = RULES.link * weightOf(kw) * strength;
  if (goalKws.size) value *= goalKws.has(kw) ? RULES.goalLinkBoost : RULES.offGoalLink;
  return value;
}

export function linkKeywords(a, b, goalKws = NO_GOALS) {
  if (a === b) return [];
  const out = [];
  for (const [kw, ms] of makesList(a)) {
    const us = b.tags.uses[kw];
    if (!us) continue;
    out.push({ kw, value: keywordValue(kw, Math.min(ms, us), goalKws) });
  }
  out.sort((x, y) => y.value - x.value);
  return out.length > RULES.maxLinksPerPair ? out.slice(0, RULES.maxLinksPerPair) : out;
}

// Same sum as linkKeywords, without building arrays (hot path).
export function linkValue(a, b, goalKws = NO_GOALS) {
  if (a === b) return 0;
  let v1 = 0; let v2 = 0; let v3 = 0; // best three
  for (const [kw, ms] of makesList(a)) {
    const us = b.tags.uses[kw];
    if (!us) continue;
    const v = keywordValue(kw, ms < us ? ms : us, goalKws);
    if (v > v1) { v3 = v2; v2 = v1; v1 = v; } else if (v > v2) { v3 = v2; v2 = v; } else if (v > v3) v3 = v;
  }
  return RULES.maxLinksPerPair >= 3 ? v1 + v2 + v3 : [v1, v2, v3].slice(0, RULES.maxLinksPerPair).reduce((s, x) => s + x, 0);
}

export function names(a, b) {
  return a !== b && a.refs.length > 0 && a.refs.includes(b.name);
}

// Everything two pieces give each other.
export function pairValue(a, b, goalKws) {
  const ab = linkValue(a, b, goalKws);
  const ba = linkValue(b, a, goalKws);
  let v = ab + ba;
  if (ab > 0 && ba > 0) v += RULES.loop;
  if (names(a, b)) v += RULES.named;
  if (names(b, a)) v += RULES.named;
  return v;
}

// goals: [{id, label, keywords: [kwId]}]
export function goalValue(piece, goals, textMatches = null) {
  let v = 0;
  for (const g of goals) {
    let gv = 0;
    for (const kw of g.keywords) {
      if (piece.tags.makes[kw]) gv += RULES.goalMakes * piece.tags.makes[kw];
      if (piece.tags.uses[kw]) gv += RULES.goalUses * piece.tags.uses[kw];
    }
    v += gv / Math.sqrt(g.keywords.length);
  }
  if (textMatches?.has(piece.index)) v += RULES.textMatch * textMatches.get(piece.index);
  return v;
}

// Does the build satisfy a piece's needs? ctx: {abilityNames:Set, elements:Set}
export function requirementPenalty(piece, ctx) {
  let p = 0;
  if (!NAMED_KINDS.has(piece.kind) || piece.kind === 'aspect') {
    const wanted = piece.refs.filter((n) => ctx.allAbilityNames.has(n));
    if (wanted.length && !wanted.some((n) => ctx.abilityNames.has(n))) p += RULES.unmetName;
  }
  if (piece.tags.reqElement && !ctx.elements.has(piece.tags.reqElement)) p += RULES.wrongElement;
  return p;
}

// Elements a build counts as having: the subclass element, and on Prismatic
// the element of the chosen Super.
export function buildElements(subclass, pieces) {
  const out = new Set([subclass.element]);
  for (const p of pieces) if (p.kind === 'super' && p.element) out.add(p.element);
  return out;
}

// Full score of a finished build, with a breakdown and the links found.
// pieces: piece objects; goals: resolved goals; ctx.allAbilityNames: Set.
export function scoreBuild(subclass, pieces, goals, { textMatches = null, allAbilityNames = new Set() } = {}) {
  const goalKws = new Set(goals.flatMap((g) => g.keywords));
  const parts = { links: 0, loops: 0, named: 0, goals: 0, coverage: 0, penalties: 0 };
  const links = []; // {from, to, kw, value} and {from, to, named:true}
  const linkedCount = new Map(pieces.map((p) => [p.index, 0]));

  for (let i = 0; i < pieces.length; i++) {
    for (let j = 0; j < pieces.length; j++) {
      if (i === j) continue;
      const a = pieces[i];
      const b = pieces[j];
      const ks = linkKeywords(a, b, goalKws);
      for (const l of ks) {
        parts.links += l.value;
        links.push({ from: a.index, to: b.index, kw: l.kw, value: l.value });
      }
      if (ks.length) {
        linkedCount.set(a.index, linkedCount.get(a.index) + 1);
        linkedCount.set(b.index, linkedCount.get(b.index) + 1);
      }
      if (i < j && ks.length && linkKeywords(b, a, goalKws).length) parts.loops += RULES.loop;
      if (names(a, b)) {
        parts.named += RULES.named;
        links.push({ from: a.index, to: b.index, named: true, value: RULES.named });
        linkedCount.set(a.index, linkedCount.get(a.index) + 1);
        linkedCount.set(b.index, linkedCount.get(b.index) + 1);
      }
    }
  }

  for (const p of pieces) parts.goals += goalValue(p, goals, textMatches);
  const goalStatus = goals.map((g) => {
    const made = pieces.some((p) => g.keywords.some((k) => p.tags.makes[k]));
    const used = pieces.some((p) => g.keywords.some((k) => p.tags.uses[k]));
    if (!made && !used) parts.goals += RULES.goalMissing;
    if (made && used) parts.goals += RULES.goalBothSides;
    return { id: g.id, label: g.label, made, used };
  });

  // Coverage counts text tags only (strength 1), not stat bonuses.
  const made = new Set();
  const used = new Set();
  for (const p of pieces) {
    for (const [k, s] of Object.entries(p.tags.makes)) if (s >= 1) made.add(k);
    for (const [k, s] of Object.entries(p.tags.uses)) if (s >= 1) used.add(k);
  }
  const madeUsed = [...made].filter((k) => used.has(k)).length;
  const usedMade = [...used].filter((k) => made.has(k)).length;
  const share = ((made.size ? madeUsed / made.size : 0) + (used.size ? usedMade / used.size : 0)) / 2;
  const positive = parts.links + parts.loops + parts.named + Math.max(0, parts.goals);
  parts.coverage = -positive * RULES.coverage * (1 - share);

  const ctx = {
    allAbilityNames,
    abilityNames: new Set(pieces.filter((p) => NAMED_KINDS.has(p.kind)).map((p) => p.name)),
    elements: buildElements(subclass, pieces),
  };
  const problems = [];
  for (const p of pieces) {
    const rp = requirementPenalty(p, ctx);
    if (rp) problems.push({ piece: p.index, value: rp });
    parts.penalties += rp;
    if (OPTIONAL_KINDS.has(p.kind) && linkedCount.get(p.index) === 0) {
      parts.penalties += RULES.loner;
      problems.push({ piece: p.index, value: RULES.loner, loner: true });
    }
  }

  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { total, parts, links, goalStatus, coverage: share, problems };
}
