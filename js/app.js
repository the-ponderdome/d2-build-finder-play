// The finder page and its views, routed by the URL hash (route.js):
//   hub     three class cards with their Ghosts
//   finder  filters, then the builds as hexagon tiles
//   gear    one build's gear screen, with the zoom view on top (gear.js)
//   custom  the build maker, a shared link, My builds (maker.js draws them)
// All searching runs in the browser (engine.js); the only request is
// data/d2.json. The gear screen's and the maker's code load when first opened.

import { findBuilds, buildCode, buildFromCode, CLASSES, ELEMENTS } from './engine.js?v=b5486c1';
import { KEYWORDS, PRESETS, resolveGoal } from './keywords.js?v=b5486c1';
import { parseRoute, formatRoute } from './route.js?v=b5486c1';
import { loadOwned } from './owned.js?v=b5486c1';
import { countBuilds } from './mybuilds.js?v=b5486c1';
import { setupMusic } from './music.js?v=b5486c1';
import { loadModel, h, capitalize, iconUrl, picture } from './ui.js?v=b5486c1';

const QUICK_GOALS = ['jolt', 'devour', 'grenade-spam', 'wovenMail', 'freeze-shatter', 'restoration', 'orbs', 'transcendence', 'melee-spam', 'survival'];

// The class hub comes first: cls null shows it, 'any' is the finder over all
// classes, otherwise the finder for one class.
const CLASS_INFO = {
  titan: { tag: 'Shields, barricades and heavy hits.', artX: '52%', ghost: 'left' },
  hunter: { tag: 'Speed, dodges and precision.', artX: '26%', ghost: 'right' },
  warlock: { tag: 'Rifts, healing and raw ability power.', artX: '78%', ghost: 'left' },
};
const HUB_ART = '/img/destiny_content/pgcr/tower.jpg';

let state = parseRoute(location.hash);
let model;
let owned = null;
const $ = (id) => document.getElementById(id);

// ---- routing ----

// Change the route. push adds a history entry (Back undoes it); otherwise
// the current entry is replaced. histState rides along in history.state.
function setRoute(patch, { push = false, histState } = {}) {
  state = { ...state, ...patch };
  const hash = formatRoute(state);
  const url = hash ? `#${hash}` : location.pathname + location.search;
  if (push) history.pushState(histState ?? null, '', url);
  else history.replaceState(histState ?? history.state, '', url);
  render();
}

function changeFilters(patch) {
  setRoute({ ...patch, build: null, zoom: null });
}

// Go to a whole new route (every other field cleared), for the custom views.
// pushed marks entries made here, so Back inside the site goes back in history.
function openRoute(route, { push = false } = {}) {
  setRoute({ ...parseRoute(''), ...route }, { push, histState: push ? { inApp: true } : undefined });
}

// Change the hash without redrawing: the maker keeps the build it is making
// in the address, so a reload or a copied address brings it back.
function mirrorRoute(patch) {
  state = { ...state, ...patch };
  const hash = formatRoute(state);
  history.replaceState(history.state, '', hash ? `#${hash}` : location.pathname + location.search);
  renderedHash = location.hash;
  return state;
}

function backTo(route) {
  if (history.state?.inApp) history.back();
  else openRoute(route);
}

let renderedHash = null;
function onLocationChange() {
  if (location.hash === renderedHash) return;
  state = parseRoute(location.hash);
  render();
}

let shownView = null;
let finderScroll = 0;
function render() {
  renderedHash = location.hash;
  const custom = state.share || state.mine || state.make;
  const view = custom ? 'custom' : !state.cls ? 'hub' : state.build ? 'gear' : 'finder';
  const from = shownView;
  if (from === 'finder' && view !== 'finder') finderScroll = scrollY;
  $('hub').hidden = view !== 'hub';
  $('finder').hidden = view !== 'finder';
  $('gear').hidden = view !== 'gear';
  $('custom').hidden = view !== 'custom';
  shownView = view;
  if (view !== 'gear' && gearMod) {
    gearMod.stopGear();
    gearMod.hideZoom();
    shownZoom = null;
  }
  if (view !== 'custom' && makerMod) makerMod.stop();
  setBackdrop();
  if (view === 'custom') renderCustomView();
  if (view === 'hub') renderHub();
  if (view === 'finder') {
    renderControls();
    runSearch(from === 'gear' ? finderScroll : 0);
  }
  if (view === 'gear') renderGearView(from !== 'gear');
  if (from && from !== view && !(view === 'finder' && from === 'gear')) scrollTo(0, 0);
}

function goalInfo(id) {
  const r = resolveGoal(id);
  const kw = KEYWORDS.find((k) => k.id === id);
  return { id: r.id, label: r.label, element: kw?.element || null };
}

// ---- controls ----

function renderControls() {
  $('class-current').replaceChildren(
    h('span', { class: `class-badge cls-${state.cls}` }, state.cls === 'any' ? 'All classes' : capitalize(state.cls)),
    h('a', { class: 'change-class', href: '#' }, 'Change class'),
  );
  $('element-seg').replaceChildren(
    ...[null, ...ELEMENTS].map((e) => h('button', {
      type: 'button',
      'aria-pressed': String(state.element === e),
      onclick: () => changeFilters({ element: e }),
    }, e ? h('span', { class: `dot el-${e}` }) : null, e ? capitalize(e) : 'Any')),
  );
  $('mine-link').replaceChildren(`My builds${countBuilds() ? ` (${countBuilds()})` : ''}`);
  $('goal-picked').replaceChildren(
    ...state.goals.map((g) => {
      const info = goalInfo(g);
      return h('button', {
        type: 'button',
        class: `chip picked kw${info.element ? ` el-${info.element}` : ''}`,
        title: 'Remove goal',
        onclick: () => changeFilters({ goals: state.goals.filter((x) => x !== g) }),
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

function addGoal(word, opts) {
  const r = resolveGoal(word);
  if (!r) return false;
  setRoute({ goals: state.goals.includes(r.id) ? state.goals : [...state.goals, r.id], build: null, zoom: null }, opts);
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
    goalInput.value = '';
    // Not a keyword: search for it as text instead.
    if (!addGoal(v)) changeFilters({ q: v });
  };
  goalInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitGoal(); } });
  goalInput.addEventListener('change', () => { if (resolveGoal(goalInput.value)) submitGoal(); });

  let timer;
  $('text-input').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => changeFilters({ q: e.target.value.trim() }), 350);
  });
  addEventListener('hashchange', onLocationChange);
  addEventListener('popstate', onLocationChange);
}

// ---- results: the hexagon grid ----

let runId = 0;
let searchKey = null;
function runSearch(restoreScroll = 0) {
  if (!model) return;
  const key = JSON.stringify([state.cls, state.element, state.goals, state.q]);
  if (key === searchKey) {
    // Same search as shown (coming back from a gear screen): keep it.
    if (restoreScroll) requestAnimationFrame(() => scrollTo(0, restoreScroll));
    return;
  }
  searchKey = key;
  const id = ++runId;
  $('status').textContent = 'Searching…';
  // Let the status paint before the search blocks the page.
  setTimeout(() => {
    if (id !== runId) return;
    const t0 = performance.now();
    const result = findBuilds(model, { cls: state.cls === 'any' ? null : state.cls, element: state.element, goals: state.goals, text: state.q, owned });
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
  const tiles = builds.map((b, i) => renderHex(b, i));
  if (CLASSES.includes(state.cls)) tiles.unshift(renderMakeHex());
  $('results').replaceChildren(
    ...(builds.length ? [] : [h('div', { class: 'empty' }, 'No builds for these filters.')]),
    h('div', { class: 'hexes' }, tiles));
}

// The first hexagon: start a build of your own for this class.
function renderMakeHex() {
  return h('a', {
    class: 'hex make',
    href: `#class=${state.cls}&make=new`,
    title: `Make your own ${capitalize(state.cls)} build`,
    onclick: (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openRoute({ cls: state.cls, make: 'new' }, { push: true });
    },
  },
  h('span', { class: 'hex-frame' }, h('span', { class: 'hex-in' },
    h('span', { class: 'hex-plus', 'aria-hidden': 'true' }, '+'),
    h('span', { class: 'hex-name' }, 'Make your own build'),
    h('span', { class: 'hex-aspects' }, `Pick every piece of a ${capitalize(state.cls)} build, then save and share it`))));
}

function renderHex(build, i) {
  const sc = build.subclass;
  const code = buildCode(build);
  const aspects = (build.slots.aspect || []).map((a) => a.name).join(' + ');
  const exo = build.slots.exoticArmor?.[0]?.name;
  const href = `#${formatRoute({ ...state, build: code, zoom: null })}`;
  return h('a', {
    class: `hex el-${sc.element}${i === 0 ? ' best' : ''}`,
    href,
    'data-build': code,
    title: `${sc.name}: ${[aspects, exo].filter(Boolean).join(' · ')}`,
    onclick: (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      setRoute({ build: code, zoom: null }, { push: true, histState: { fromFinder: true } });
    },
  },
  h('span', { class: 'hex-frame' }, h('span', { class: 'hex-in' },
    picture(model, [sc.icon], 'hex-icon'),
    h('span', { class: 'hex-name' }, sc.name),
    state.cls === 'any' ? h('span', { class: 'hex-cls' }, capitalize(sc.cls)) : null,
    h('span', { class: 'hex-aspects' }, aspects),
    exo ? h('span', { class: 'hex-exo' }, exo) : null,
    h('span', { class: 'hex-score' }, h('b', {}, Math.round(build.score)), ' score'))));
}

// ---- gear screen ----

let gearMod = null;
let gearKey = null;
let gearBuild = null;
let shownZoom = null;
let pendingSource = null;
let gearRun = 0;

async function renderGearView(entering) {
  if (!model) return;
  const run = ++gearRun;
  if (!gearMod) {
    $('gear').replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
    gearMod = await import('./gear.js?v=b5486c1');
    if (run !== gearRun || shownView !== 'gear') return;
  }
  const g = gearMod;
  const key = JSON.stringify([state.build, state.goals, state.q]);
  if (key !== gearKey || !$('gear').querySelector('.gear')) {
    const build = buildFromCode(model, state.build, { goals: state.goals, text: state.q });
    if (!build) {
      // A link to a build the data no longer has: show the search instead.
      setRoute({ build: null, zoom: null });
      return;
    }
    gearKey = key;
    gearBuild = build;
    shownZoom = null;
    $('gear').replaceChildren(g.renderGear(model, build, { onZoom: openZoom, onBack: backToBuilds, actions: editActions() }));
  } else if (entering) {
    g.startTilt($('gear').querySelector('.gear'));
  }
  if (state.zoom && state.zoom !== shownZoom) {
    const target = g.zoomTarget(model, gearBuild, state.zoom);
    if (!target) {
      setRoute({ zoom: null });
      return;
    }
    const source = pendingSource || $('gear').querySelector(`[data-zoom="${state.zoom}"]`);
    pendingSource = null;
    shownZoom = state.zoom;
    g.showZoom(model, target, {
      build: gearBuild,
      source,
      onClose: closeZoom,
      onZoom: openZoom,
      onGoal: (kw) => addGoal(kw, { push: true }),
      onSearch: (text) => setRoute({ q: text, build: null, zoom: null }, { push: true }),
    });
  } else if (!state.zoom && shownZoom) {
    shownZoom = null;
    g.hideZoom();
  }
}

// "Edit / customise": the build opens in the maker, ready to change.
function editActions() {
  return h('div', { class: 'cv-actions' }, h('button', {
    type: 'button',
    class: 'btn primary',
    onclick: async () => {
      const [{ draftFromBuild }, { encodeDraft }] = await Promise.all([import('./draft.js?v=b5486c1'), import('./share.js?v=b5486c1')]);
      const draft = draftFromBuild(gearBuild, { goals: state.goals });
      openRoute({ cls: gearBuild.subclass.cls, make: encodeDraft(draft) }, { push: true });
    },
  }, 'Edit / customise'));
}

function openZoom(key, el) {
  if (key === state.zoom) return;
  pendingSource = el;
  const depth = (history.state?.zoomDepth || 0) + 1;
  setRoute({ zoom: key }, { push: true, histState: { ...history.state, zoomDepth: depth } });
}

// Esc, a click outside or Close: back to the gear screen, through history
// when the zoom views were opened here, so Back and Forward stay in step.
function closeZoom() {
  const depth = history.state?.zoomDepth || 0;
  if (depth > 0) history.go(-depth);
  else setRoute({ zoom: null });
}

function backToBuilds() {
  if (history.state?.fromFinder && !history.state?.zoomDepth) history.back();
  else setRoute({ build: null, zoom: null });
}

// ---- custom builds: the maker, shared links, My builds ----

let makerMod = null;
let customRun = 0;
const makerApi = {
  open: openRoute,
  mirror: mirrorRoute,
  back: backTo,
  setArt: (art) => setBackdropArt(art),
};

async function renderCustomView() {
  if (!model) return;
  const run = ++customRun;
  if (!makerMod) {
    $('custom').replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
    makerMod = await import('./maker.js?v=b5486c1');
    if (run !== customRun || shownView !== 'custom') return;
  }
  makerMod.show($('custom'), model, state, makerApi);
}

// ---- class hub ----

let hubBuilt = false;
function renderHub() {
  if (hubBuilt || !model) return;
  hubBuilt = true;
  const cards = CLASSES.map((cls) => {
    const info = CLASS_INFO[cls];
    const subs = model.subclasses.filter((sc) => sc.cls === cls);
    const prism = subs.find((sc) => sc.element === 'prismatic');
    const canvas = h('canvas', { class: `ghost ghost-${info.ghost}`, 'aria-hidden': 'true' });
    const card = h('a', { class: `hub-card cls-${cls}`, href: `#class=${cls}` },
      h('div', { class: 'card-art', style: prism?.art ? `background-image:url("${iconUrl(model, prism.art)}");background-position:${info.artX} 18%` : null }),
      canvas,
      h('div', { class: 'card-text' },
        h('h2', {}, capitalize(cls)),
        h('p', {}, info.tag),
        h('div', { class: 'card-subs' }, subs.map((sc) => h('img', {
          src: iconUrl(model, sc.icon), alt: sc.name, title: sc.name, width: 28, height: 28, loading: 'lazy',
        }))),
        h('span', { class: 'card-go' }, `Find ${capitalize(cls)} builds →`)));
    return { cls, card, canvas };
  });
  $('hub-cards').replaceChildren(...cards.map((c) => c.card));
  import('./ghost.js?v=b5486c1')
    .then(({ mountGhost }) => {
      for (const c of cards) if (!mountGhost(c.canvas, c.cls, c.card)) c.card.classList.add('no-ghost');
    })
    .catch(() => cards.forEach((c) => c.card.classList.add('no-ghost')));
}

// The page background: the Tower on the hub, the chosen subclass's art in
// the finder, the build's subclass on its gear screen.
function setBackdropArt(art) {
  const el = $('backdrop');
  if (art && el.dataset.art !== art) {
    el.dataset.art = art;
    el.style.backgroundImage = `url("${iconUrl(model, art)}")`;
  }
  el.classList.remove('is-hub');
}

function setBackdrop() {
  if (!model) return;
  // The custom views set their own (the build's subclass) once they know it.
  if (state.share || state.mine || state.make) {
    $('backdrop').classList.remove('is-hub');
    return;
  }
  let art = HUB_ART;
  if (state.cls) {
    const el = state.element || (state.cls === 'any' ? null : 'prismatic');
    const sc = el && model.subclasses.find((x) => (state.cls === 'any' || x.cls === state.cls) && x.element === el);
    if (sc?.art) art = sc.art;
  }
  if (state.build) {
    const scId = String(parseInt(state.build.split('.')[0], 36));
    const sc = model.subclasses.find((x) => x.id === scId);
    if (sc?.art) art = sc.art;
  }
  const el = $('backdrop');
  if (el.dataset.art !== art) {
    el.dataset.art = art;
    el.style.backgroundImage = `url("${iconUrl(model, art)}")`;
  }
  el.classList.toggle('is-hub', !state.cls);
}

// The maker's bar sticks just under the header, whatever height that has.
function trackHeaderHeight() {
  const set = () => document.documentElement.style.setProperty('--top-h', `${document.querySelector('.top').offsetHeight}px`);
  set();
  addEventListener('resize', set);
}

async function main() {
  setupInputs();
  trackHeaderHeight();
  setupMusic($('music-btn'));
  $('status').textContent = 'Loading game data…';
  render();
  try {
    [model, owned] = await Promise.all([loadModel(), loadOwned()]);
  } catch (err) {
    $('status').textContent = `Could not load the game data: ${err.message}`;
    return;
  }
  $('data-version').textContent = `Manifest ${model.data.manifestVersion}, built ${model.data.builtAt}.`;
  render();
}

main();
