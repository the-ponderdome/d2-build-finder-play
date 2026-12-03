// The finder page: filters in, builds out. All searching runs here in the
// browser (engine.js); the only request is data/d2.json.

import { findBuilds, CLASSES, ELEMENTS } from './engine.js';
import { KEYWORDS, PRESETS, resolveGoal } from './keywords.js';
import { loadOwned } from './owned.js';
import {
  loadModel, h, icon, capitalize, firstSentence, pieceSubtitle, pieceFacts, whyLine,
  openPiece, iconUrl,
} from './ui.js';

const QUICK_GOALS = ['jolt', 'devour', 'grenade-spam', 'wovenMail', 'freeze-shatter', 'restoration', 'orbs', 'transcendence', 'melee-spam', 'survival'];

const GROUPS = [
  { title: 'Subclass', kinds: ['transcendence', 'prismGrenade', 'super', 'grenade', 'melee', 'classAbility', 'movement'] },
  { title: 'Aspects', kinds: ['aspect'] },
  { title: 'Fragments', kinds: ['fragment'] },
  { title: 'Exotics', kinds: ['exoticArmor', 'exoticWeapon'] },
  { title: 'Armor mods and artifact', kinds: ['armorMod', 'artifactPerk'] },
  { title: 'Suggested weapon perks (legendary weapons)', kinds: ['weaponPerk'] },
];

const state = { cls: null, element: null, goals: [], q: '' };
let model;
let owned = null;
const $ = (id) => document.getElementById(id);

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  state.cls = CLASSES.includes(p.get('class')) ? p.get('class') : null;
  state.element = ELEMENTS.includes(p.get('element')) ? p.get('element') : null;
  state.goals = (p.get('goals') || '').split(',').filter((g) => resolveGoal(g));
  state.q = p.get('q') || '';
}

function writeHash() {
  const p = new URLSearchParams();
  if (state.cls) p.set('class', state.cls);
  if (state.element) p.set('element', state.element);
  if (state.goals.length) p.set('goals', state.goals.join(','));
  if (state.q) p.set('q', state.q);
  const hash = p.toString();
  history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
}

function goalInfo(id) {
  const r = resolveGoal(id);
  const kw = KEYWORDS.find((k) => k.id === id);
  return { id: r.id, label: r.label, element: kw?.element || null };
}

// ---- controls ----

function renderControls() {
  $('class-seg').replaceChildren(
    ...[null, ...CLASSES].map((c) => h('button', {
      type: 'button',
      'aria-pressed': String(state.cls === c),
      onclick: () => { state.cls = c; update(); },
    }, c ? capitalize(c) : 'Any')),
  );
  $('element-seg').replaceChildren(
    ...[null, ...ELEMENTS].map((e) => h('button', {
      type: 'button',
      'aria-pressed': String(state.element === e),
      onclick: () => { state.element = e; update(); },
    }, e ? h('span', { class: `dot el-${e}` }) : null, e ? capitalize(e) : 'Any')),
  );
  $('goal-picked').replaceChildren(
    ...state.goals.map((g) => {
      const info = goalInfo(g);
      return h('button', {
        type: 'button',
        class: `chip picked kw${info.element ? ` el-${info.element}` : ''}`,
        title: 'Remove goal',
        onclick: () => { state.goals = state.goals.filter((x) => x !== g); update(); },
      }, info.element ? h('span', { class: `dot el-${info.element}` }) : null, info.label);
    }),
  );
  const goalChip = (id) => {
    const info = goalInfo(id);
    return h('button', {
      type: 'button',
      class: `chip small kw${info.element ? ` el-${info.element}` : ''}`,
      onclick: () => addGoal(id),
    }, info.element ? h('span', { class: `dot el-${info.element}` }) : null, info.label);
  };
  $('goal-suggest').replaceChildren(...QUICK_GOALS.filter((g) => !state.goals.includes(g)).map(goalChip));
  const groups = [{ title: 'Playstyles', ids: PRESETS.map((p) => p.id) }];
  for (const kw of KEYWORDS) {
    let g = groups.find((x) => x.title === kw.group);
    if (!g) groups.push(g = { title: kw.group, ids: [] });
    g.ids.push(kw.id);
  }
  $('goal-groups').replaceChildren(...groups.map((g) => h('div', { class: 'goal-group' },
    h('h4', {}, g.title),
    h('div', { class: 'chips' }, g.ids.filter((id) => !state.goals.includes(id)).map(goalChip)))));
  if (document.activeElement !== $('text-input')) $('text-input').value = state.q;
}

function addGoal(word) {
  const r = resolveGoal(word);
  if (!r) return false;
  if (!state.goals.includes(r.id)) state.goals.push(r.id);
  update();
  return true;
}

function setupInputs() {
  const list = $('goal-list');
  for (const p of PRESETS) list.append(h('option', { value: p.label }));
  for (const k of KEYWORDS) list.append(h('option', { value: k.label }));

  const goalInput = $('goal-input');
  const submitGoal = () => {
    const v = goalInput.value.trim();
    if (!v) return;
    if (addGoal(v)) goalInput.value = '';
    else {
      // Not a keyword: search for it as text instead.
      state.q = v;
      goalInput.value = '';
      update();
    }
  };
  goalInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitGoal(); } });
  goalInput.addEventListener('change', () => { if (resolveGoal(goalInput.value)) submitGoal(); });

  let timer;
  $('text-input').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = e.target.value.trim(); update(); }, 350);
  });
  window.addEventListener('hashchange', () => { readHash(); update(false); });
}

// ---- results ----

let runId = 0;
function update(push = true) {
  if (push) writeHash();
  renderControls();
  if (!model) return;
  const id = ++runId;
  $('status').textContent = 'Searching…';
  // Let the status paint before the search blocks the page.
  setTimeout(() => {
    if (id !== runId) return;
    const t0 = performance.now();
    const result = findBuilds(model, { cls: state.cls, element: state.element, goals: state.goals, text: state.q, owned });
    const ms = Math.round(performance.now() - t0);
    renderResults(result, ms);
  }, 20);
}

function renderResults(result, ms) {
  const { builds, goals, textMatches } = result;
  const bits = [`${builds.length} builds`, `${ms} ms`];
  if (goals.length) bits.push(`goals: ${goals.map((g) => g.label).join(', ')}`);
  if (textMatches) bits.push(`“${state.q}” matches ${textMatches.size} pieces`);
  if (!goals.length && !textMatches) bits.push('no goal picked: ranked by synergy alone');
  $('status').textContent = bits.join(' · ');
  if (!builds.length) {
    $('results').replaceChildren(h('div', { class: 'empty' }, 'No builds for these filters.'));
    return;
  }
  $('results').replaceChildren(...builds.map((b, i) => renderBuild(b, i === 0)));
}

function renderBuild(build, open) {
  const sc = build.subclass;
  const names = (kind) => (build.slots[kind] || []).map((p) => p.name).join(' + ');
  const headline = [names('aspect'), names('exoticArmor')].filter(Boolean).join(' · ');
  const parts = build.parts;
  const meta = [
    ...build.goalStatus.map((g) => {
      const ok = g.made && g.used;
      const txt = ok ? 'made and used' : g.made ? 'made' : g.used ? 'used' : 'missing';
      return h('span', { class: g.made || g.used ? 'ok' : 'bad' }, `${ok ? '✓' : g.made || g.used ? '•' : '✗'} ${g.label}: ${txt}`);
    }),
    h('span', {}, `links ${Math.round(parts.links)}`),
    h('span', {}, `loops ${Math.round(parts.loops)}`),
    parts.named ? h('span', {}, `named ${Math.round(parts.named)}`) : null,
    h('span', { title: 'Share of what the build makes that it also uses (and the other way round)' }, `coverage ${Math.round(build.coverage * 100)}%`),
    parts.penalties ? h('span', { class: 'bad' }, `penalties ${Math.round(parts.penalties)}`) : null,
  ];
  return h('details', { class: `build el-${sc.element}`, open },
    h('summary', {},
      h('img', { class: 'build-icon', src: iconUrl(model, sc.icon), alt: '', width: 48, height: 48 }),
      h('div', {},
        h('div', { class: 'build-title' }, `${sc.name}`, h('span', { class: 'build-sub' }, ` · ${capitalize(sc.cls)}`)),
        h('div', { class: 'build-sub' }, headline)),
      h('div', { class: 'build-score' }, h('b', {}, Math.round(build.score)), h('span', {}, 'score'))),
    h('div', { class: 'build-meta' }, meta),
    h('div', { class: 'build-body' },
      GROUPS.map((g) => {
        const pieces = g.kinds.flatMap((k) => build.slots[k] || []);
        if (!pieces.length) return null;
        return h('section', { class: 'group' },
          h('h3', {}, g.title),
          h('div', { class: 'pieces' }, pieces.map((p) => renderPiece(p, build))));
      })));
}

function renderPiece(piece, build) {
  const reasons = build.reasons.get(piece.index) || [];
  const linked = reasons.filter((r) => r.type !== 'loner' && r.type !== 'unmet');
  const why = linked.length ? whyLine(linked) : (reasons.length ? whyLine(reasons, 1) : 'fills the slot');
  const facts = pieceFacts(piece);
  return h('button', {
    type: 'button',
    class: 'piece',
    onclick: () => openPiece(model, piece, {
      build,
      onGoal: (kw) => addGoal(kw),
      onSearch: (text) => { state.q = text; $('text-input').value = text; update(); },
    }),
  },
  icon(model, piece),
  h('div', {},
    h('div', { class: 'name' }, piece.name, h('span', { class: 'kind' }, pieceSubtitle(piece))),
    h('div', { class: 'desc' }, firstSentence(piece.perks?.[0]?.desc || piece.desc)),
    facts.length ? h('div', { class: 'extra' }, facts.join(' · ')) : null,
    h('div', { class: `why${linked.length ? '' : ' weak'}` }, why)));
}

async function main() {
  readHash();
  setupInputs();
  renderControls();
  $('status').textContent = 'Loading game data…';
  try {
    [model, owned] = await Promise.all([loadModel(), loadOwned()]);
  } catch (err) {
    $('status').textContent = `Could not load the game data: ${err.message}`;
    return;
  }
  $('data-version').textContent = `Manifest ${model.data.manifestVersion}, built ${model.data.builtAt}.`;
  update(false);
}

main();
