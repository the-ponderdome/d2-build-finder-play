// The build finder: prepares the data once, then searches for the builds
// whose pieces feed each other best. Runs in the browser and in Node tests.

import { tagPiece, findNameRefs, buildNameRegex } from './tagger.js?v=b5486c1';
import { resolveGoal } from './keywords.js?v=b5486c1';
import {
  RULES, NAMED_KINDS, OPTIONAL_KINDS, pairValue, goalValue, scoreBuild,
  requirementPenalty, buildElements, linkKeywords,
} from './scoring.js?v=b5486c1';

export const CLASSES = ['titan', 'hunter', 'warlock'];
export const ELEMENTS = ['solar', 'arc', 'void', 'stasis', 'strand', 'prismatic'];

// The order a build is filled in, and how many of each.
// fragment count comes from the chosen aspects.
export const SLOTS = [
  { slot: 'aspect', count: 2 },
  { slot: 'super', count: 1 },
  { slot: 'grenade', count: 1 },
  { slot: 'melee', count: 1 },
  { slot: 'classAbility', count: 1 },
  { slot: 'movement', count: 1 },
  { slot: 'exoticArmor', count: 1 },
  { slot: 'fragment', count: 'aspects' },
  { slot: 'exoticWeapon', count: 1 },
  { slot: 'armorMod', count: 3 },
  { slot: 'artifactPerk', count: 2 },
  { slot: 'weaponPerk', count: 3 },
];

const BEAM = 6;
const PREFILTER = 40;

export function prepare(data) {
  const pieces = data.pieces.map((p, index) => ({ ...p, index }));
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const abilityNames = pieces.filter((p) => NAMED_KINDS.has(p.kind)).map((p) => p.name);
  const nameRegex = buildNameRegex(abilityNames);
  for (const p of pieces) {
    p.tags = tagPiece(p);
    p.refs = findNameRefs(p, nameRegex);
    p.searchText = `${p.name}\n${p.desc}`.toLowerCase();
  }
  const subclasses = data.subclasses.map((sc) => ({
    ...sc,
    pools: Object.fromEntries(Object.entries(sc.options).map(([slot, ids]) => [slot, ids.map((id) => byId.get(id)).filter(Boolean)])),
  }));
  const byKind = {};
  for (const p of pieces) (byKind[p.kind] ??= []).push(p);
  return {
    data,
    pieces,
    byId,
    byKind,
    subclasses,
    allAbilityNames: new Set(abilityNames),
    pairCache: new Map(), // goal signature -> Float32Array
  };
}

// Pieces that can go in a slot for this subclass.
function pool(model, sc, slot, owned) {
  let list;
  if (sc.pools[slot]) list = sc.pools[slot];
  else if (slot === 'exoticArmor') list = (model.byKind.exoticArmor || []).filter((p) => p.cls === sc.cls);
  else list = (model.byKind[slot] || []).filter((p) => !p.cls || p.cls === sc.cls);
  if (owned && (slot === 'exoticArmor' || slot === 'exoticWeapon')) list = list.filter((p) => owned.has(p.id));
  return list;
}

// Turn the finder's inputs into goals and text matches.
export function resolveQuery(model, { goals = [], text = '' } = {}) {
  const resolved = [];
  for (const g of goals) {
    const r = resolveGoal(g);
    if (r && !resolved.some((x) => x.id === r.id)) resolved.push(r);
  }
  let textMatches = null;
  const t = text.trim().toLowerCase();
  if (t) {
    const asGoal = resolveGoal(t);
    if (asGoal) {
      if (!resolved.some((x) => x.id === asGoal.id)) resolved.push(asGoal);
    } else {
      // index -> weight: 1 when the name matches, 1/3 when only the text does.
      textMatches = new Map();
      for (const p of model.pieces) {
        if (p.name.toLowerCase().includes(t)) textMatches.set(p.index, 1);
        else if (p.searchText.includes(t)) textMatches.set(p.index, 1 / 3);
      }
    }
  }
  return { goals: resolved, textMatches };
}

function pairGetter(model, goals) {
  const sig = goals.flatMap((g) => g.keywords).sort().join(',');
  const n = model.pieces.length;
  let cache = model.pairCache.get(sig);
  if (!cache) {
    if (model.pairCache.size > 8) model.pairCache.clear();
    cache = new Float32Array(n * n).fill(NaN);
    model.pairCache.set(sig, cache);
  }
  const goalKws = new Set(goals.flatMap((g) => g.keywords));
  return (a, b) => {
    const k = a.index * n + b.index;
    let v = cache[k];
    if (Number.isNaN(v)) {
      v = pairValue(a, b, goalKws);
      cache[k] = v;
      cache[b.index * n + a.index] = v;
    }
    return v;
  };
}

// Search one subclass with a beam: fill slots in order, keep the best few
// partial builds after each pick.
function searchSubclass(model, sc, goals, textMatches, owned, pair, aspects = null) {
  const fixed = [...(sc.pools.transcendence || []), ...(sc.pools.prismGrenade || []), ...(aspects || [])];
  const goalCache = new Map();
  const gv = (p) => {
    let v = goalCache.get(p.index);
    if (v === undefined) { v = goalValue(p, goals, textMatches); goalCache.set(p.index, v); }
    return v;
  };
  const start = fixed.reduce((s, p) => s + gv(p), 0);
  let beam = [{ members: [...fixed], score: start }];

  for (const step of SLOTS) {
    if (aspects && step.slot === 'aspect') continue;
    let candidates = pool(model, sc, step.slot, owned);
    if (!candidates.length) continue;
    // Big pools (weapon perks, mods, exotic weapons): keep the ones that fit
    // the best partial build so far, so the beam stays fast.
    if (candidates.length > PREFILTER) {
      const lead = beam[0].members;
      candidates = candidates
        .map((c) => ({ c, v: gv(c) + lead.reduce((s, m) => s + pair(c, m), 0) }))
        .sort((a, b) => b.v - a.v)
        .slice(0, PREFILTER)
        .map((x) => x.c);
    }
    const count = step.count === 'aspects' ? null : step.count;
    const picks = (state) => (count ?? state.members.filter((p) => p.kind === 'aspect')
      .reduce((s, p) => s + (p.fragmentSlots || 0), 0));
    const maxPicks = Math.max(...beam.map(picks));
    for (let round = 0; round < maxPicks; round++) {
      const next = [];
      for (const state of beam) {
        if (round >= picks(state)) { next.push(state); continue; }
        const memberSet = new Set(state.members.map((p) => p.index));
        const names = new Set(state.members.filter((p) => NAMED_KINDS.has(p.kind)).map((p) => p.name));
        // A subclass has one of each ability; don't pick two copies of a name.
        const takenNames = new Set(state.members.map((p) => p.name));
        const ctx = {
          allAbilityNames: model.allAbilityNames,
          abilityNames: names,
          elements: buildElements(sc, state.members),
        };
        for (const c of candidates) {
          if (memberSet.has(c.index) || takenNames.has(c.name)) continue;
          let delta = gv(c);
          let linked = false;
          for (const m of state.members) {
            const v = pair(c, m);
            if (v > 0) linked = true;
            delta += v;
          }
          if (OPTIONAL_KINDS.has(c.kind)) {
            if (!linked) delta += RULES.loner;
            delta += requirementPenalty(c, ctx);
          }
          next.push({ members: [...state.members, c], score: state.score + delta, add: c });
        }
      }
      next.sort((a, b) => b.score - a.score);
      const seen = new Set();
      beam = [];
      for (const s of next) {
        const sig = s.members.map((p) => p.index).sort((a, b) => a - b).join(',');
        if (seen.has(sig)) continue;
        seen.add(sig);
        beam.push(s);
        if (beam.length >= BEAM) break;
      }
    }
  }
  return { beam, gv };
}

// The search objective for a whole build: the same sums as scoreBuild,
// minus coverage and goal bonuses, using the pair cache.
function objective(model, sc, members, pair, gv) {
  let total = 0;
  const linked = new Array(members.length).fill(false);
  for (let i = 0; i < members.length; i++) {
    total += gv(members[i]);
    for (let j = i + 1; j < members.length; j++) {
      const v = pair(members[i], members[j]);
      if (v > 0) { linked[i] = true; linked[j] = true; }
      total += v;
    }
  }
  const ctx = {
    allAbilityNames: model.allAbilityNames,
    abilityNames: new Set(members.filter((p) => NAMED_KINDS.has(p.kind)).map((p) => p.name)),
    elements: buildElements(sc, members),
  };
  for (let i = 0; i < members.length; i++) {
    total += requirementPenalty(members[i], ctx);
    if (!linked[i] && OPTIONAL_KINDS.has(members[i].kind)) total += RULES.loner;
  }
  return total;
}

// One pass of single swaps: try each other candidate in the main slots and
// keep a swap when the objective goes up. Fixes choices the slot order got
// wrong (an ability picked before the exotic that names it, say).
function improve(model, sc, members, owned, pair, gv, keepAspects = false) {
  let best = objective(model, sc, members, pair, gv);
  for (const slot of ['aspect', 'super', 'grenade', 'melee', 'classAbility', 'exoticArmor', 'exoticWeapon']) {
    if (slot === 'aspect' && keepAspects) continue;
    const candidates = pool(model, sc, slot, owned);
    for (let i = 0; i < members.length; i++) {
      if (members[i].kind !== slot) continue;
      for (const c of candidates) {
        if (members.some((m) => m.index === c.index || m.name === c.name)) continue;
        // Aspects set fragment capacity: only swap for equal capacity.
        if (slot === 'aspect' && (c.fragmentSlots || 0) !== (members[i].fragmentSlots || 0)) continue;
        const trial = members.slice();
        trial[i] = c;
        const v = objective(model, sc, trial, pair, gv);
        if (v > best + 1e-6) {
          members = trial;
          best = v;
        }
      }
    }
  }
  return members;
}

function aspectPairs(sc) {
  const list = sc.pools.aspect || [];
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.push([list[i], list[j]]);
  return out;
}

function signature(sc, members) {
  const pick = (kind) => members.filter((p) => p.kind === kind).map((p) => p.name).sort().join('+');
  return `${sc.id}|${pick('aspect')}|${pick('exoticArmor')}`;
}

// The finder. query: {cls, element, goals:[ids or words], text, owned:Set of
// piece ids (optional: limits exotics to what the player has), limit}.
export function findBuilds(model, query = {}) {
  const { cls = null, element = null, owned = null, limit = 6 } = query;
  const { goals, textMatches } = resolveQuery(model, query);
  const pair = pairGetter(model, goals);
  const subclasses = model.subclasses.filter((sc) => (!cls || sc.cls === cls) && (!element || sc.element === element));

  // With one or two subclasses in play, try every aspect pair so the
  // results differ in more than their weapon perks.
  const explore = subclasses.length <= 2;
  const finished = [];
  for (const sc of subclasses) {
    const runs = explore ? aspectPairs(sc).map((pairOf) => ({ aspects: pairOf, take: 1 })) : [{ aspects: null, take: 3 }];
    for (const run of runs) {
      const { beam, gv } = searchSubclass(model, sc, goals, textMatches, owned, pair, run.aspects);
      for (const state of beam.slice(0, run.take)) {
        const members = improve(model, sc, state.members, owned, pair, gv, explore);
        const score = scoreBuild(sc, members, goals, { textMatches, allAbilityNames: model.allAbilityNames });
        finished.push({ subclass: sc, members, score });
      }
    }
  }
  finished.sort((a, b) => b.score.total - a.score.total);

  const out = [];
  const seen = new Set();
  const perSubclass = new Map();
  for (const b of finished) {
    const sig = signature(b.subclass, b.members);
    if (seen.has(sig)) continue;
    const n = perSubclass.get(b.subclass.id) || 0;
    if (n >= (explore ? limit : 2)) continue;
    seen.add(sig);
    perSubclass.set(b.subclass.id, n + 1);
    out.push(describeBuild(model, b, goals));
    if (out.length >= limit) break;
  }
  return { goals, textMatches, builds: out };
}

// Group a build's pieces by slot and write a WHY line for each.
export function describeBuild(model, { subclass, members, score }, goals) {
  const byIndex = new Map(members.map((p) => [p.index, p]));
  const reasons = new Map(members.map((p) => [p.index, []]));
  for (const l of score.links) {
    const from = byIndex.get(l.from);
    const to = byIndex.get(l.to);
    if (l.named) {
      reasons.get(l.from).push({ value: l.value, type: 'boosts', other: to });
      reasons.get(l.to).push({ value: l.value, type: 'boostedBy', other: from });
    } else {
      reasons.get(l.from).push({ value: l.value, type: 'makes', kw: l.kw, other: to });
      reasons.get(l.to).push({ value: l.value, type: 'uses', kw: l.kw, other: from });
    }
  }
  const goalKws = new Set(goals.flatMap((g) => g.keywords));
  for (const p of members) {
    for (const kw of goalKws) {
      if (p.tags.makes[kw]) reasons.get(p.index).push({ value: RULES.goalMakes, type: 'goalMakes', kw });
      else if (p.tags.uses[kw]) reasons.get(p.index).push({ value: RULES.goalUses, type: 'goalUses', kw });
    }
  }
  for (const pr of score.problems) {
    reasons.get(pr.piece).push({ value: pr.value, type: pr.loner ? 'loner' : 'unmet' });
  }
  const slots = {};
  for (const p of members) (slots[p.kind] ??= []).push(p);
  return {
    subclass,
    score: score.total,
    parts: score.parts,
    coverage: score.coverage,
    goalStatus: score.goalStatus,
    goalKeywords: [...goalKws],
    links: score.links,
    slots,
    members,
    reasons,
  };
}

// A build as a short code for links: the subclass id, then every piece id,
// in base 36 and joined by dots. buildFromCode turns it back into the same
// build (scored again with the query's goals), or null when the code does
// not fit the data.
export function buildCode(build) {
  return [build.subclass.id, ...build.members.map((p) => p.id)].map((id) => Number(id).toString(36)).join('.');
}

export function buildFromCode(model, code, query = {}) {
  const parts = String(code || '').split('.');
  if (parts.length < 2 || parts.some((s) => !/^[0-9a-z]+$/.test(s))) return null;
  const ids = parts.map((s) => String(parseInt(s, 36)));
  const subclass = model.subclasses.find((sc) => sc.id === ids[0]);
  if (!subclass) return null;
  const members = ids.slice(1).map((id) => model.byId.get(id));
  if (members.some((p) => !p || (p.cls && p.cls !== subclass.cls))) return null;
  if (new Set(members).size !== members.length) return null;
  const { goals, textMatches } = resolveQuery(model, query);
  const score = scoreBuild(subclass, members, goals, { textMatches, allAbilityNames: model.allAbilityNames });
  return describeBuild(model, { subclass, members, score }, goals);
}

// Pieces that link best with one piece, across the whole game (respecting
// class). Used by the "what does this link to" panel.
export function partners(model, piece, { limit = 12, cls = null } = {}) {
  const out = [];
  const pieceCls = piece.cls || cls;
  for (const q of model.pieces) {
    if (q === piece || q.name === piece.name) continue;
    if (pieceCls && q.cls && q.cls !== pieceCls) continue;
    const feeds = linkKeywords(piece, q);
    const fedBy = linkKeywords(q, piece);
    const boosts = piece.refs.includes(q.name);
    const boostedBy = q.refs.includes(piece.name);
    const value = feeds.reduce((s, l) => s + l.value, 0) + fedBy.reduce((s, l) => s + l.value, 0)
      + (boosts || boostedBy ? RULES.named : 0);
    if (value <= 0) continue;
    out.push({ piece: q, value, feeds: feeds.map((l) => l.kw), fedBy: fedBy.map((l) => l.kw), boosts, boostedBy });
  }
  out.sort((a, b) => b.value - a.value);
  // Same-named copies (one per subclass) clutter the list: keep the first.
  const seen = new Set();
  return out.filter((o) => {
    const k = `${o.piece.kind}|${o.piece.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, limit);
}
