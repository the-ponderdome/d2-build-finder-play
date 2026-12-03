// "How this build works" in plain words, made from the links the scorer
// found (engine.describeBuild). No DOM here: the text is a list of segments,
// each a string or {piece}, so the page can show piece icons inline and the
// tests can read it as text.
//
// explainBuild(build) -> {
//   summary:  segments              one line: what the build runs on
//   loop:     {closed, steps}       the core loop (or chain), step by step;
//                                   each step {from, to, kw, text: segments}
//   extras:   [segments]            other links worth knowing
//   details:  {score, links, loops, coverage, goals: [text], loose: [segments]}
// }

import { KEYWORD_BY_ID } from './keywords.js?v=b5486c1';
import { RULES } from './scoring.js?v=b5486c1';

// For each keyword: what a piece does when it MAKES it, and the moment a
// piece that USES it kicks in.
const PHRASES = {
  scorch: ['scorches targets', 'When targets are scorched'],
  ignition: ['sets off ignitions', 'When something ignites'],
  radiant: ['makes you Radiant', 'While you are Radiant'],
  restoration: ['gives you Restoration', 'While you have Restoration'],
  cure: ['cures you', 'When you are cured'],
  sunspot: ['creates Sunspots', 'While you stand in a Sunspot'],
  firesprite: ['creates Firesprites', 'When you pick up a Firesprite'],
  jolt: ['jolts targets', 'When targets are jolted'],
  blind: ['blinds targets', 'When targets are blinded'],
  amplified: ['makes you Amplified', 'While you are Amplified'],
  speedBooster: ['gives you Speed Booster', 'With Speed Booster'],
  ionicTrace: ['creates Ionic Traces', 'When you pick up Ionic Traces'],
  boltCharge: ['builds Bolt Charge', 'When Bolt Charge fires'],
  volatile: ['makes targets volatile', 'When volatile targets explode'],
  devour: ['gives you Devour', 'While Devour is active'],
  invisibility: ['turns you invisible', 'While you are invisible'],
  overshield: ['gives you an overshield', 'While you have an overshield'],
  weaken: ['weakens targets', 'When targets are weakened'],
  suppression: ['suppresses targets', 'When targets are suppressed'],
  voidBreach: ['creates Void Breaches', 'When you pick up a Void Breach'],
  slow: ['slows targets', 'When targets are slowed'],
  freeze: ['freezes targets', 'When targets are frozen'],
  shatter: ['shatters frozen targets and crystals', 'When something shatters'],
  stasisCrystal: ['grows Stasis crystals', 'When Stasis crystals form'],
  stasisShard: ['creates Stasis Shards', 'When you pick up Stasis Shards'],
  frostArmor: ['gives you Frost Armor', 'While you have Frost Armor'],
  suspend: ['suspends targets', 'When targets are suspended'],
  sever: ['severs targets', 'When targets are severed'],
  unravel: ['unravels targets', 'When targets are unraveled'],
  wovenMail: ['gives you Woven Mail', 'While you have Woven Mail'],
  threadling: ['spawns Threadlings', 'When your Threadlings attack'],
  tangle: ['creates Tangles', 'When you use a Tangle'],
  transcendence: ['builds Transcendence', 'While you are Transcendent'],
  grenadeEnergy: ['gives grenade energy back', 'With grenade energy back'],
  meleeEnergy: ['gives melee energy back', 'With melee energy back'],
  classEnergy: ['gives class ability energy back', 'With class ability energy back'],
  superEnergy: ['charges your Super faster', 'As your Super charges'],
  orbs: ['makes Orbs of Power', 'When you pick up Orbs of Power'],
  armorCharge: ['gives you Armor Charge', 'While you have Armor Charge'],
  healing: ['heals you', 'When you heal'],
  damageBuff: ['boosts your damage', 'With the damage boost'],
  debuff: ['debuffs targets', 'When targets are debuffed'],
  finalBlows: ['gets final blows', 'On final blows'],
  precision: ['lands precision hits', 'On precision hits'],
  barrier: ['breaks Barrier Champions', 'Against Barrier Champions'],
  overload: ['stuns Overload Champions', 'Against Overload Champions'],
  unstoppable: ['stuns Unstoppable Champions', 'Against Unstoppable Champions'],
  arcWeapons: ['deals Arc weapon damage', 'With Arc weapons'],
  solarWeapons: ['deals Solar weapon damage', 'With Solar weapons'],
  voidWeapons: ['deals Void weapon damage', 'With Void weapons'],
  stasisWeapons: ['deals Stasis weapon damage', 'With Stasis weapons'],
  strandWeapons: ['deals Strand weapon damage', 'With Strand weapons'],
};

const label = (kw) => KEYWORD_BY_ID[kw]?.label || kw;
export const makes = (kw) => PHRASES[kw]?.[0] || `makes ${label(kw)}`;
export const when = (kw) => PHRASES[kw]?.[1] || `With ${label(kw)}`;

// The loop starts at the thing the player does.
const START_ORDER = ['grenade', 'prismGrenade', 'melee', 'super', 'classAbility', 'transcendence', 'movement',
  'aspect', 'exoticArmor', 'exoticWeapon', 'fragment', 'weaponPerk', 'armorMod', 'artifactPerk'];
const ACT = {
  grenade: ['Throw', 'you throw'], prismGrenade: ['Throw', 'you throw'], melee: ['Strike with', 'you can strike with'],
  super: ['Cast', 'you can cast'], classAbility: ['Use', 'you can use'], movement: ['Use', 'you can use'],
  transcendence: ['Enter', 'you can enter'],
};
const ABILITY = new Set(Object.keys(ACT));

const weightOf = (kw) => KEYWORD_BY_ID[kw]?.weight ?? 1;

// Feed edges between pieces: from -> to -> [{kw, value}], best first.
function feedGraph(build, minWeight) {
  const byIndex = new Map(build.members.map((p) => [p.index, p]));
  const goalKws = new Set(build.goalKeywords || []);
  const out = new Map();
  for (const l of build.links) {
    if (l.named || l.from === l.to) continue;
    if (weightOf(l.kw) < minWeight && !goalKws.has(l.kw)) continue;
    const from = byIndex.get(l.from);
    const to = byIndex.get(l.to);
    if (!out.has(from)) out.set(from, new Map());
    const m = out.get(from);
    if (!m.has(to)) m.set(to, []);
    m.get(to).push({ kw: l.kw, value: l.value });
  }
  for (const m of out.values()) for (const list of m.values()) list.sort((a, b) => b.value - a.value);
  return out;
}

const rank = (p) => {
  const i = START_ORDER.indexOf(p.kind);
  return i < 0 ? START_ORDER.length : i;
};

// Score a path of edges [{from, to, kw, value}]: each keyword counts once,
// abilities and aspects make a loop worth telling, and each step past two
// costs a point so a short, strong loop beats a long, loose one.
function pathScore(edges) {
  const seen = new Set();
  let s = 0;
  for (const e of edges) {
    if (!seen.has(e.kw)) s += e.value;
    seen.add(e.kw);
  }
  const pieces = new Set(edges.flatMap((e) => [e.from, e.to]));
  if ([...pieces].some((p) => ABILITY.has(p.kind))) s += 2;
  if ([...pieces].some((p) => p.kind === 'aspect')) s += 1;
  return s - Math.max(0, edges.length - 2);
}

// Pick the keyword for one edge: the best one the path has not used yet.
function pickKw(list, used) {
  return list.find((x) => !used.has(x.kw)) || list[0];
}

// The best feed cycle of 2 to 4 pieces, or null.
function bestCycle(graph, maxLen = 4) {
  let best = null;
  const nodes = [...graph.keys()];
  for (const start of nodes) {
    const walk = (node, path, used, visited) => {
      for (const [next, list] of graph.get(node) || []) {
        const pick = pickKw(list, used);
        const edge = { from: node, to: next, kw: pick.kw, value: pick.value };
        if (next === start && path.length >= 1) {
          const edges = [...path, edge];
          const s = pathScore(edges);
          if (!best || s > best.score) best = { edges, score: s };
          continue;
        }
        if (visited.has(next) || path.length + 1 >= maxLen) continue;
        // Each cycle is found once: from its lowest-index piece.
        if (next.index < start.index) continue;
        visited.add(next);
        used.add(pick.kw);
        walk(next, [...path, edge], used, visited);
        used.delete(pick.kw);
        visited.delete(next);
      }
    };
    walk(start, [], new Set(), new Set([start]));
  }
  if (!best) return null;
  // Start the loop at the thing you do (grenade, melee...), else the aspect.
  const edges = best.edges;
  let at = 0;
  edges.forEach((e, i) => { if (rank(e.from) < rank(edges[at].from)) at = i; });
  return [...edges.slice(at), ...edges.slice(0, at)];
}

// No loop: the best chain of up to 3 links.
function bestChain(graph) {
  let best = null;
  for (const start of graph.keys()) {
    const walk = (node, path, used, visited) => {
      if (path.length) {
        const s = pathScore(path) + (ABILITY.has(path[0].from.kind) ? 1 : 0);
        if (!best || s > best.score) best = { edges: path, score: s };
      }
      if (path.length >= 3) return;
      for (const [next, list] of graph.get(node) || []) {
        if (visited.has(next)) continue;
        const pick = pickKw(list, used);
        visited.add(next);
        used.add(pick.kw);
        walk(next, [...path, { from: node, to: next, kw: pick.kw, value: pick.value }], used, visited);
        used.delete(pick.kw);
        visited.delete(next);
      }
    };
    walk(start, [], new Set(), new Set([start]));
  }
  return best?.edges || [];
}

function joinPieces(pieces, out = []) {
  pieces.forEach((p, i) => {
    if (i) out.push(i === pieces.length - 1 ? ' and ' : ', ');
    out.push({ piece: p });
  });
  return out;
}

function joinWords(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function cap(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function stepText(edge, i, edges) {
  const seg = [];
  const { from, kw } = edge;
  if (i === 0) {
    const act = ACT[from.kind];
    if (act) seg.push(`${act[0]} `, { piece: from }, `: it ${makes(kw)}.`);
    else seg.push({ piece: from }, ` ${makes(kw)}.`);
  } else {
    seg.push(`${when(edges[i - 1].kw)}, `, { piece: from }, ` ${makes(kw)}.`);
  }
  return seg;
}

function closingText(last, first) {
  const p = first.from;
  const act = ACT[p.kind];
  const seg = [`${when(last.kw)}, `];
  if (act) seg.push(`${act[1]} `, { piece: p }, ' again, and the loop repeats.');
  else seg.push({ piece: p }, ' kicks in again, and the loop repeats.');
  return seg;
}

export function explainBuild(build) {
  const sc = build.subclass;
  const cls = cap(sc.cls);
  const name = sc.name.includes(cls) ? sc.name : `${sc.name} ${cls}`;
  const a = /^[aeiou]/i.test(name) ? 'An' : 'A';

  // Loop: strong keywords first; generic ones (final blows, debuffs) only
  // when nothing else links up.
  let graph = feedGraph(build, 2);
  let edges = bestCycle(graph);
  if (!edges) {
    graph = feedGraph(build, 1);
    edges = bestCycle(graph);
  }
  const closed = !!edges;
  if (!edges) edges = bestChain(graph);

  const steps = edges.map((e, i) => ({ from: e.from, to: e.to, kw: e.kw, text: stepText(e, i, edges) }));
  // A loop that starts at an aspect or exotic which names an ability starts
  // with that ability: "Throw Lightning Grenade, upgraded by Touch of Thunder".
  const first = edges[0]?.from;
  if (first && !ACT[first.kind]) {
    const named = build.links.find((l) => l.named && l.from === first.index && ACT[build.members.find((p) => p.index === l.to)?.kind]);
    const ability = named && build.members.find((p) => p.index === named.to);
    if (ability) steps[0].text = [`${ACT[ability.kind][0]} `, { piece: ability }, ', upgraded by ', { piece: first }, `: it ${makes(edges[0].kw)}.`];
  }
  if (closed && edges.length) steps.push({ from: edges[edges.length - 1].to, to: null, kw: edges[edges.length - 1].kw, text: closingText(edges[edges.length - 1], edges[0]), closing: true });
  else if (edges.length) {
    const last = edges[edges.length - 1];
    const act = ACT[last.to.kind];
    steps.push({
      from: last.to, to: null, kw: last.kw, closing: true,
      text: act ? [`${when(last.kw)}, ${act[1]} `, { piece: last.to }, ' more often.'] : [`${when(last.kw)}, `, { piece: last.to }, ' kicks in.'],
    });
  }

  // Summary.
  const loopKws = [...new Set(edges.map((e) => e.kw))];
  const core = [...new Set(edges.map((e) => e.from))];
  const summary = [];
  if (loopKws.length) {
    summary.push(`${a} ${name} build that runs on ${joinWords(loopKws.map(label))}: `);
    if (closed && core.length > 1) joinPieces(core, summary).push(' keep feeding each other.');
    else if (closed) summary.push({ piece: core[0] }, ' feeds itself.');
    else joinPieces([...core, edges[edges.length - 1].to], summary).push(' pass it along.');
  } else {
    summary.push(`${a} ${name} build whose pieces barely link up: each one stands on its own.`);
  }
  for (const g of build.goalStatus) {
    if (g.made && g.used) summary.push(` It both makes and uses ${g.label}, your goal.`);
    else if (g.made) summary.push(` It makes ${g.label} (your goal), but little here uses it.`);
    else if (g.used) summary.push(` It uses ${g.label} (your goal), but nothing here makes it.`);
    else summary.push(` Nothing here makes or uses ${g.label}.`);
  }

  // Other links worth knowing: the strongest maker of each keyword, with
  // the pieces that use it, plus pieces that name each other.
  const inLoop = new Set(edges.map((e) => `${e.from.index}>${e.to.index}`));
  const byIndex = new Map(build.members.map((p) => [p.index, p]));
  const goalKws = new Set(build.goalKeywords || []);
  const groups = new Map();
  for (const l of build.links) {
    if (inLoop.has(`${l.from}>${l.to}`)) continue;
    const from = byIndex.get(l.from);
    const to = byIndex.get(l.to);
    if (l.named) {
      groups.set(`n${l.from}>${l.to}`, { named: true, from, to: [to], value: l.value });
      continue;
    }
    if (weightOf(l.kw) < 2 && !goalKws.has(l.kw)) continue;
    const key = `${l.from}|${l.kw}`;
    if (!groups.has(key)) groups.set(key, { from, kw: l.kw, to: [], value: 0 });
    const g = groups.get(key);
    if (!g.to.includes(to)) g.to.push(to);
    g.value += l.value;
  }
  // One line per piece and at most two per keyword, so the list shows
  // different ways the build connects.
  const usedFrom = new Set();
  const perKw = new Map();
  const extras = [];
  for (const g of [...groups.values()].sort((a, b) => b.value - a.value)) {
    const k = g.named ? 'named' : g.kw;
    if (usedFrom.has(g.from) || (perKw.get(k) || 0) >= 2 || extras.length >= 6) continue;
    usedFrom.add(g.from);
    perKw.set(k, (perKw.get(k) || 0) + 1);
    if (g.named) {
      extras.push([{ piece: g.from }, ' powers up ', { piece: g.to[0] }, '.']);
    } else {
      const users = g.to.slice(0, 3);
      const more = g.to.length - users.length;
      const seg = [{ piece: g.from }, ` ${makes(g.kw)}, which `];
      joinPieces(users, seg);
      if (more) seg.push(` (and ${more} more)`);
      seg.push(users.length > 1 || more ? ' use.' : ' uses.');
      extras.push(seg);
    }
  }

  // Numbers.
  const pairs = new Set(build.links.filter((l) => !l.named).map((l) => `${Math.min(l.from, l.to)}-${Math.max(l.from, l.to)}`));
  const loose = [];
  for (const [index, reasons] of build.reasons) {
    const p = byIndex.get(index);
    if (reasons.some((r) => r.type === 'loner')) loose.push([{ piece: p }, ' links to nothing else here.']);
    else if (reasons.some((r) => r.type === 'unmet')) loose.push([{ piece: p }, ' wants an ability or element this build lacks.']);
  }
  const details = {
    score: Math.round(build.score),
    links: pairs.size,
    loops: Math.round((build.parts.loops || 0) / RULES.loop),
    coverage: Math.round(build.coverage * 100),
    goals: build.goalStatus.map((g) => `${g.label}: ${g.made && g.used ? 'made and used' : g.made ? 'made only' : g.used ? 'used only' : 'missing'}`),
    loose,
  };

  return { summary, loop: { closed, steps }, extras, details };
}

// Segments as plain text (piece names in place of the icons).
export function segmentsText(segments) {
  return segments.map((s) => (typeof s === 'string' ? s : s.piece.name)).join('');
}
