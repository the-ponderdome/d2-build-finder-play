// Custom builds on the page: the build maker (pickers for every slot, with a
// live gear screen), the read-only view of a shared link or a saved build,
// and the "My builds" list. The rules live in draft.js, the link format in
// share.js and the storage in mybuilds.js; the gear screen, score and "how it
// works" text are the finder's own (gear.js, explain.js).
//
// show(container, model, route, api) draws the view the route asks for:
//   route.share  a build from a link, read-only
//   route.mine   'all' the My builds list, otherwise a saved build's id
//   route.make   the maker: 'new', or a build's payload (the hash always
//                holds the build being made, so a reload keeps it)
// api (from app.js): open(route, {push}) go to a route; mirror(patch) change
// the hash without redrawing; back(route) go back, or to route; setArt(path).

import { h, picture, capitalize, pieceSubtitle, pieceFacts } from './ui.js?v=b5486c1';
import * as gear from './gear.js?v=b5486c1';
import * as D from './draft.js?v=b5486c1';
import { encodeDraft, decodeDraft, shareUrl, emptyDraft, LIMITS } from './share.js?v=b5486c1';
import { listBuilds, getBuild, saveBuild, removeBuild } from './mybuilds.js?v=b5486c1';
import { KEYWORDS, PRESETS } from './keywords.js?v=b5486c1';
import { CLASSES } from './engine.js?v=b5486c1';

let current = null; // {key, cleanup: [fn]} the view on screen

const routeKey = (r) => JSON.stringify([r.make, r.share, r.mine, r.from, r.cls]);
const baseUrl = () => `${location.origin}${location.pathname}${location.search}`;

export function stop() {
  if (!current) return;
  for (const fn of current.cleanup) fn();
  current = null;
  gear.stopGear();
  gear.hideZoom();
}

export function show(container, model, route, api) {
  const key = routeKey(route);
  if (current?.key === key && container.firstChild) return;
  stop();
  current = { key, cleanup: [] };
  const ctx = { container, model, route, api };
  if (route.mine === 'all') renderList(ctx);
  else if (route.mine) renderSaved(ctx);
  else if (route.share) renderShared(ctx);
  else renderEditor(ctx);
}

// ---- small helpers ----

function panel(title, text, ...more) {
  return h('div', { class: 'cv-panel' }, h('h1', {}, title), text ? h('p', {}, text) : null, ...more);
}

function classLinks(api, label = (c) => `Make a ${capitalize(c)} build`) {
  return h('div', { class: 'cv-actions' }, CLASSES.map((cls) => h('a', {
    class: 'btn', href: `#class=${cls}&make=new`,
    onclick: (e) => { e.preventDefault(); api.open({ cls, make: 'new' }, { push: true }); },
  }, label(cls))));
}

async function copyText(text, input) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the old way */ }
  try {
    input.focus();
    input.select();
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

// "Copy link" and (where the browser has it) "Share…", with the link shown
// so it can be copied by hand when the browser refuses to copy.
// Returns {buttons: [button], box}.
function shareControls(model, getDraft) {
  const input = h('input', { class: 'share-link', type: 'text', readonly: true, 'aria-label': 'Link to this build' });
  const status = h('span', { class: 'share-status', role: 'status' });
  const box = h('div', { class: 'share-box', hidden: true }, input, status);
  const link = () => {
    const url = shareUrl(getDraft(), baseUrl());
    input.value = url;
    box.hidden = false;
    return url;
  };
  const copy = h('button', {
    type: 'button',
    class: 'btn',
    onclick: async () => {
      const url = link();
      const ok = await copyText(url, input);
      status.textContent = ok ? 'Link copied. Send it to a friend.' : 'Select the link and copy it.';
      if (!ok) input.select();
    },
  }, 'Copy link');
  const buttons = [copy];
  if (typeof navigator.share === 'function') {
    buttons.push(h('button', {
      type: 'button',
      class: 'btn',
      onclick: async () => {
        const url = link();
        try {
          await navigator.share({ title: getDraft().name || 'A Destiny 2 build', text: 'A Destiny 2 build', url });
          status.textContent = 'Shared.';
        } catch (err) {
          if (err?.name !== 'AbortError') status.textContent = 'Could not open the share sheet. Copy the link instead.';
        }
      },
    }, 'Share…'));
  }
  return { buttons, box };
}

function issuesBox(issues, lead) {
  if (!issues.length) return null;
  return h('details', { class: 'cv-issues', open: true },
    h('summary', {}, `${lead}: ${issues.length} piece${issues.length === 1 ? '' : 's'} left out`),
    h('ul', {}, issues.map((i) => h('li', {}, D.issueText(i)))));
}

// A zoom that stays on this page (the maker and the shared views have no
// zoom address): the same zoom view the gear screen uses.
function localZoom(ctx, getBuild) {
  const { model, api } = ctx;
  const zoom = (key, el) => {
    const build = getBuild();
    const target = build && gear.zoomTarget(model, build, key);
    if (!target) return;
    gear.showZoom(model, target, {
      build,
      source: el,
      onClose: () => gear.hideZoom(),
      onZoom: zoom,
      onGoal: (kw) => api.open({ cls: build.subclass.cls, goals: [kw] }, { push: true }),
      onSearch: (text) => api.open({ cls: build.subclass.cls, q: text }, { push: true }),
    });
  };
  return zoom;
}

// Repair a decoded draft against the data. A saved or shared build that
// names pieces the data lacks still opens; the issues list what is missing.
function readPayload(model, payload) {
  const res = decodeDraft(payload);
  if (!res.ok) return { error: res.error };
  const { draft, issues } = D.repairDraft(model, res.draft);
  return { draft, issues, build: D.buildFromDraft(model, draft) };
}

function buildName(model, draft) {
  return draft.name || D.defaultName(model, draft);
}

// ---- a shared link or a saved build, read-only ----

function renderViewer(ctx, { source, entry = null, payload }) {
  const { container, model, api } = ctx;
  const res = readPayload(model, payload);
  const backRoute = source === 'saved' ? { mine: 'all' } : { cls: res.draft?.cls || null };
  const backLabel = source === 'saved' ? '← My builds' : `← ${res.draft?.cls ? `${capitalize(res.draft.cls)} builds` : 'Classes'}`;

  if (res.error) {
    container.replaceChildren(panel('This build cannot be opened', res.error,
      h('div', { class: 'cv-actions' }, h('a', { class: 'btn', href: '#' }, 'Back to the classes'))));
    return;
  }
  const { draft, issues, build } = res;
  const name = buildName(model, draft);

  // Editing a saved build saves back to it; "Edit a copy" of a link starts a new one.
  const edit = () => api.open({ cls: draft.cls, make: encodeDraft(draft), from: source === 'saved' ? entry.id : null }, { push: true });
  const share = shareControls(model, () => draft);
  const status = h('span', { class: 'share-status', role: 'status' });
  const buttons = [];
  if (source === 'link') {
    buttons.push(
      h('button', {
        type: 'button',
        class: 'btn primary',
        onclick: () => {
          const code = encodeDraft(draft);
          const found = listBuilds().find((b) => b.code === code);
          const saved = found || saveBuild({ code });
          if (!saved) { status.textContent = 'This browser will not store builds. Copy the link to keep it.'; return; }
          api.open({ mine: saved.id });
        },
      }, 'Save to my builds'),
      h('button', { type: 'button', class: 'btn', onclick: edit }, 'Edit a copy'),
    );
  } else {
    buttons.push(
      h('button', { type: 'button', class: 'btn primary', onclick: edit }, 'Edit'),
      h('button', {
        type: 'button',
        class: 'btn',
        onclick: () => {
          const copy = D.setText(draft, { name: `${name} (copy)` });
          const saved = saveBuild({ code: encodeDraft(copy) });
          if (!saved) { status.textContent = 'This browser will not store builds.'; return; }
          api.open({ mine: saved.id }, { push: true });
        },
      }, 'Duplicate'),
    );
  }
  buttons.push(...share.buttons);
  if (source === 'saved') buttons.push(deleteButton(() => { removeBuild(entry.id); api.open({ mine: 'all' }); }));

  const banner = h('div', { class: 'cv-banner' },
    h('strong', {}, source === 'link' ? 'A shared build' : 'My build'),
    h('span', {}, source === 'link'
      ? ' Read-only. Save it to My builds, or edit your own copy.'
      : ' Saved on this device only. Copy its link to show a friend.'));
  const actions = h('div', { class: 'cv-tools' }, h('div', { class: 'cv-actions' }, buttons), share.box, status);
  const lead = issuesBox(issues, source === 'link' ? 'This link names pieces the game data does not have (it may have changed)' : 'Some pieces no longer fit the game data');

  if (!build) {
    container.replaceChildren(panel(name, draft.note || null, banner, lead, actions));
    return;
  }
  api.setArt(build.subclass.art);
  const zoom = localZoom(ctx, () => build);
  container.replaceChildren(h('div', { class: 'cv' }, banner, lead,
    gear.renderGear(model, build, {
      title: name, note: draft.note, actions, onZoom: zoom, onBack: () => api.back(backRoute), backLabel,
    })));
}

// A button that asks twice before it deletes.
function deleteButton(onDelete) {
  const ask = h('button', { type: 'button', class: 'btn danger' }, 'Delete');
  const sure = h('span', { class: 'confirm', hidden: true },
    h('span', {}, 'Delete for good?'),
    h('button', { type: 'button', class: 'btn danger', onclick: onDelete }, 'Yes, delete'),
    h('button', { type: 'button', class: 'btn', onclick: () => { sure.hidden = true; ask.hidden = false; ask.focus(); } }, 'Keep it'));
  ask.addEventListener('click', () => {
    ask.hidden = true;
    sure.hidden = false;
    sure.querySelector('.btn.danger').focus();
  });
  return h('span', { class: 'delete-wrap' }, ask, sure);
}

function renderShared(ctx) {
  renderViewer(ctx, { source: 'link', payload: ctx.route.share });
}

function renderSaved(ctx) {
  const entry = getBuild(ctx.route.mine);
  if (!entry) {
    ctx.container.replaceChildren(panel('That build is not on this device', 'It may have been deleted, or it was saved in another browser.',
      h('div', { class: 'cv-actions' }, h('a', { class: 'btn', href: '#mine=all' }, 'My builds'))));
    return;
  }
  renderViewer(ctx, { source: 'saved', entry, payload: entry.code });
}

// ---- My builds ----

function renderList(ctx) {
  const { container, model, api } = ctx;
  const entries = listBuilds();
  const head = h('div', { class: 'mine-head' },
    h('h1', {}, 'My builds'),
    h('p', { class: 'muted' }, 'Saved on this device only. To show a build to a friend, open it and copy its link.'));
  const refresh = () => renderList(ctx);
  const cards = entries.map((entry) => {
    const res = readPayload(model, entry.code);
    const open = `#mine=${entry.id}`;
    if (res.error) {
      return h('article', { class: 'mine-card' },
        h('div', { class: 'mine-text' }, h('h2', {}, 'A build that cannot be read'), h('p', { class: 'muted' }, res.error)),
        h('div', { class: 'mine-tools' }, deleteButton(() => { removeBuild(entry.id); refresh(); })));
    }
    const { draft, build } = res;
    const sc = build?.subclass;
    const bits = [capitalize(draft.cls), sc?.name, build ? (build.slots.aspect || []).map((a) => a.name).join(' + ') : 'subclass missing from the data',
      build?.slots.exoticArmor?.[0]?.name].filter(Boolean);
    return h('article', { class: `mine-card${sc ? ` el-${sc.element}` : ''}`, 'data-id': entry.id },
      sc ? picture(model, [sc.icon], 'mine-icon') : null,
      h('div', { class: 'mine-text' },
        h('h2', {}, h('a', { href: open, onclick: (e) => { e.preventDefault(); api.open({ mine: entry.id }, { push: true }); } }, buildName(model, draft))),
        h('p', { class: 'muted' }, bits.join(' · ')),
        draft.note ? h('p', { class: 'mine-note' }, draft.note) : null),
      build ? h('div', { class: 'mine-score' }, h('b', {}, Math.round(build.score)), h('span', {}, 'score')) : null,
      h('div', { class: 'mine-tools' },
        h('button', { type: 'button', class: 'btn', onclick: () => api.open({ cls: draft.cls, make: encodeDraft(draft), from: entry.id }, { push: true }) }, 'Edit'),
        h('button', {
          type: 'button',
          class: 'btn',
          onclick: () => {
            saveBuild({ code: encodeDraft(D.setText(draft, { name: `${buildName(model, draft)} (copy)` })) });
            refresh();
          },
        }, 'Duplicate'),
        deleteButton(() => { removeBuild(entry.id); refresh(); })));
  });
  container.replaceChildren(h('div', { class: 'mine' }, head,
    cards.length ? h('div', { class: 'mine-list' }, cards)
      : h('div', { class: 'empty' }, 'No builds saved yet. Make one below, or open a friend’s link and save it.'),
    h('h2', { class: 'mine-new' }, 'Make a new build'),
    classLinks(api)));
}

// ---- the maker ----

const GROUPS = [
  { title: 'Abilities', slots: ['super', 'grenade', 'melee', 'classAbility', 'movement'] },
  { title: 'Aspects and fragments', slots: ['aspect', 'fragment'] },
  { title: 'Exotics', slots: ['exoticArmor', 'exoticWeapon'] },
  { title: 'Armor mods', slots: ['mod.helmet', 'mod.arms', 'mod.chest', 'mod.legs', 'mod.classItem'] },
  { title: 'Artifact', slots: ['artifactPerk'] },
  { title: 'Weapon perks', slots: ['perk.kinetic', 'perk.energy', 'perk.power'] },
];

function renderEditor(ctx) {
  const { container, model, route, api } = ctx;
  let draft;
  let issues = [];
  if (route.make === 'new' || !route.make) {
    draft = emptyDraft(CLASSES.includes(route.cls) ? route.cls : null);
  } else {
    const res = readPayload(model, route.make);
    if (res.error) {
      container.replaceChildren(panel('This build cannot be opened', res.error, classLinks(api)));
      return;
    }
    ({ draft, issues } = res);
  }
  if (!draft.cls) {
    container.replaceChildren(panel('Pick a class first', 'Builds are made for one class.', classLinks(api)));
    return;
  }
  let savedId = route.from && getBuild(route.from) ? route.from : null;
  let savedCode = savedId ? getBuild(savedId).code : null;
  let build = null;
  const zoom = localZoom(ctx, () => build);

  // The page pieces.
  const nameInput = h('input', {
    type: 'text', class: 'maker-name', maxlength: LIMITS.name, placeholder: 'Name your build', 'aria-label': 'Build name', autocomplete: 'off',
  });
  const noteInput = h('input', {
    type: 'text', class: 'maker-note', maxlength: LIMITS.note, placeholder: 'A short note (optional)', 'aria-label': 'Build note', autocomplete: 'off',
  });
  nameInput.value = draft.name;
  noteInput.value = draft.note;
  const scoreBox = h('div', { class: 'gear-score maker-score' });
  const state = h('span', { class: 'maker-state', role: 'status' });
  const saveBtn = h('button', { type: 'button', class: 'btn primary', onclick: save }, 'Save');
  const share = shareControls(model, () => ({ ...draft, name: draft.name || D.defaultName(model, draft) }));
  const bar = h('div', { class: 'maker-bar' },
    h('button', { type: 'button', class: 'gear-back', onclick: () => api.back({ cls: draft.cls }) }, `← ${capitalize(draft.cls)} builds`),
    nameInput, scoreBox, saveBtn);
  const meta = h('div', { class: 'maker-meta' },
    noteInput,
    h('div', { class: 'cv-actions' }, share.buttons, h('a', { class: 'btn', href: '#mine=all', onclick: (e) => { e.preventDefault(); api.open({ mine: 'all' }, { push: true }); } }, 'My builds')),
    share.box, state);
  const issueHost = h('div', {});
  const previewHost = h('div', { class: 'maker-preview' });
  const picksHost = h('section', { class: 'maker-picks', 'aria-label': 'Your picks' });
  container.replaceChildren(h('div', { class: 'maker' }, bar, meta, issueHost, previewHost, picksHost));
  if (issues.length) issueHost.append(issuesBox(issues, 'Some pieces in this build do not fit the game data'));

  const picker = createPicker();
  current.cleanup.push(() => picker.close(), () => picker.dlg.remove());

  const code = () => encodeDraft(draft);
  const dirty = () => !savedId || code() !== savedCode;

  function mirror() {
    const next = api.mirror({ cls: draft.cls, make: code(), from: savedId });
    if (current) current.key = routeKey(next);
  }

  function renderState(message) {
    state.textContent = message || (savedId ? (dirty() ? 'Unsaved changes' : 'Saved in My builds') : 'Not saved yet');
  }

  function save() {
    if (!build) { renderState('Pick a subclass first.'); return; }
    if (!draft.name) {
      draft = D.setText(draft, { name: D.defaultName(model, draft) });
      nameInput.value = draft.name;
    }
    const entry = saveBuild({ id: savedId, code: code() });
    if (!entry) { renderState('This browser will not store builds. Copy the link to keep it.'); return; }
    savedId = entry.id;
    savedCode = code();
    mirror();
    renderState('Saved. Find it under My builds.');
  }

  // Redraw what a pick changes: the gear screen with its score and text, and
  // the pick rows. keepFocus: the row to give focus back to.
  function update(keepFocus) {
    build = D.buildFromDraft(model, draft);
    scoreBox.replaceChildren(build ? h('b', {}, Math.round(build.score)) : h('b', {}, '–'), h('span', {}, 'score'));
    renderPreview();
    renderPicks();
    mirror();
    renderState();
    if (keepFocus) picksHost.querySelector(`[data-slot="${keepFocus}"]`)?.focus({ preventScroll: true });
  }

  function renderPreview() {
    if (!build) {
      previewHost.replaceChildren(h('p', { class: 'maker-empty' }, 'Pick a subclass below to start. The gear screen, the score and the “how it works” text appear here and change as you pick.'));
      return;
    }
    api.setArt(build.subclass.art);
    previewHost.replaceChildren(gear.renderGear(model, build, { title: buildName(model, draft), note: draft.note, onZoom: zoom }));
  }

  function setDraft(next, keepFocus) {
    draft = next;
    update(keepFocus);
  }

  nameInput.addEventListener('input', () => {
    draft = D.setText(draft, { name: nameInput.value });
    mirror();
    renderState();
  });
  nameInput.addEventListener('change', renderPreview);
  noteInput.addEventListener('input', () => {
    draft = D.setText(draft, { note: noteInput.value });
    mirror();
    renderState();
  });
  noteInput.addEventListener('change', renderPreview);

  // ---- the pick rows ----

  function slotRow(slot) {
    const info = D.SLOT_INFO[slot];
    const chosen = D.piecesIn(model, draft, slot);
    const cap = D.capacity(model, draft, slot);
    const blocked = cap === 0;
    let note = null;
    if (slot === 'fragment' && blocked) note = 'Pick aspects first: they decide how many fragments fit.';
    else if (blocked) note = `Taken by ${D.piecesIn(model, draft, 'exoticWeapon')[0]?.name || 'the exotic weapon'}.`;
    else if (slot === 'exoticWeapon' && chosen[0]) note = `${capitalize(chosen[0].weaponSlot || 'energy')} slot`;
    else if (slot === 'exoticArmor' && chosen[0]) note = chosen[0].armorSlot || null;
    const count = cap > 1 ? `${chosen.length} of ${cap}` : null;
    return h('button', {
      type: 'button',
      class: `pick-slot${chosen.length ? ' has' : ''}`,
      'data-slot': slot,
      disabled: blocked,
      onclick: (e) => picker.open({ slot, opener: e.currentTarget }),
    },
    h('span', { class: 'ps-label' }, info.label, count ? h('span', { class: 'ps-count' }, count) : null),
    h('span', { class: 'ps-pieces' }, chosen.length
      ? chosen.map((p) => h('span', { class: 'ps-piece' }, picture(model, [p.icon]), h('span', {}, p.name)))
      : h('span', { class: 'ps-empty' }, blocked ? 'Not available' : 'Choose…')),
    note ? h('span', { class: 'ps-note' }, note) : null);
  }

  function renderPicks() {
    const sc = D.subclassOf(model, draft);
    const subclasses = model.subclasses.filter((s) => s.cls === draft.cls);
    const missing = D.missingSlots(model, draft);
    const groups = [h('div', { class: 'pick-group' },
      h('h3', {}, 'Subclass'),
      h('div', { class: 'sc-choices' }, subclasses.map((s) => h('button', {
        type: 'button',
        class: `sc-choice el-${s.element}`,
        'aria-pressed': String(draft.sc === s.id),
        'data-subclass': s.id,
        onclick: () => setDraft(D.setSubclass(model, draft, s.id), null),
      }, picture(model, [s.icon]), h('span', {}, s.name)))))];
    if (sc) {
      for (const g of GROUPS) {
        const rows = g.slots.map(slotRow);
        const fixed = g.title === 'Abilities' && (sc.pools.transcendence?.length || sc.pools.prismGrenade?.length)
          ? h('p', { class: 'muted pick-fixed' }, `Prismatic always brings ${[...(sc.pools.transcendence || []), ...(sc.pools.prismGrenade || [])].map((p) => p.name).join(' and ')}.`)
          : null;
        groups.push(h('div', { class: 'pick-group' }, h('h3', {}, g.title), fixed, h('div', { class: 'pick-rows' }, rows)));
      }
      groups.push(goalsGroup());
    }
    const lead = sc
      ? (missing.length
        ? h('p', { class: 'muted pick-lead' }, `Still to pick: ${missing.map((m) => `${m.label}${m.need > 1 ? ` (${m.have} of ${m.need})` : ''}`).join(', ')}.`)
        : h('p', { class: 'muted pick-lead' }, 'The core is filled. Exotics, mods, artifact and weapon perks are optional.'))
      : null;
    picksHost.replaceChildren(h('h2', {}, 'Build it'), ...(lead ? [lead] : []), ...groups);
  }

  function goalsGroup() {
    const select = h('select', {
      'aria-label': 'Add a goal',
      onchange: () => {
        const id = select.value;
        if (id && !draft.goals.includes(id)) setDraft({ ...draft, goals: [...draft.goals, id] }, null);
      },
    }, h('option', { value: '' }, 'Add a goal…'),
    [...PRESETS, ...KEYWORDS].map((k) => h('option', { value: k.id }, k.label)));
    const labels = new Map([...PRESETS, ...KEYWORDS].map((k) => [k.id, k.label]));
    return h('div', { class: 'pick-group' },
      h('h3', {}, 'Goals (optional)'),
      h('p', { class: 'muted' }, 'Like in the finder: links through a goal count more in the score.'),
      h('div', { class: 'chips' }, draft.goals.map((g) => h('button', {
        type: 'button',
        class: 'chip picked',
        title: 'Remove goal',
        onclick: () => setDraft({ ...draft, goals: draft.goals.filter((x) => x !== g) }, null),
      }, labels.get(g) || g)), select));
  }

  // ---- the picker ----

  function createPicker() {
    const dlg = h('dialog', { class: 'picker', 'aria-label': 'Choose a piece' });
    document.body.append(dlg);
    let slot = null;
    let rows = new Map();
    let hints = new Map();
    let byFit = true;
    let order = [];
    let ui = {};
    let opener = null;
    let openedAt = 0;

    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    // The close event can arrive late: skip one from before the picker was opened again.
    dlg.addEventListener('close', (e) => {
      if (dlg.open || !slot || e.timeStamp < openedAt) return;
      (picksHost.querySelector(`[data-slot="${slot}"]`) || opener)?.focus({ preventScroll: true });
    });

    function rowFor(p) {
      const facts = pieceFacts(p);
      const row = h('button', { type: 'button', class: 'pick-row', 'data-id': p.id },
        h('span', { class: 'pr-icon' }, picture(model, [p.icon])),
        h('span', { class: 'pr-text' },
          h('span', { class: 'pr-name' }, p.name),
          h('span', { class: 'pr-sub' }, [pieceSubtitle(p), ...facts].join(' · ')),
          h('span', { class: 'pr-desc' }, p.desc)),
        h('span', { class: 'pr-fit' }));
      row.querySelector('img')?.setAttribute('loading', 'lazy');
      row.addEventListener('click', () => choose(p, row));
      return row;
    }

    function refreshRows() {
      const info = D.SLOT_INFO[slot];
      hints = D.fitHints(model, draft, slot, order);
      for (const p of order) {
        const row = rows.get(p.id);
        const picked = draft.pieces[slot].includes(p.id);
        const why = picked ? null : D.canPick(model, draft, slot, p);
        const hint = hints.get(p.id);
        row.setAttribute('aria-pressed', String(picked));
        row.classList.toggle('blocked', !!why);
        row.setAttribute('aria-disabled', String(!!why));
        const fit = row.querySelector('.pr-fit');
        const bits = [];
        if (why) {
          bits.push(h('span', { class: 'fit-label blocked' }, why));
        } else {
          bits.push(h('span', { class: `fit-label fit-${hint.level}` }, D.FIT_LABELS[hint.level], hint.value > 0 ? ` +${Math.round(hint.value)}` : ''));
          if (hint.text) bits.push(h('span', { class: 'fit-why' }, hint.text));
          if (hint.warn) bits.push(h('span', { class: 'fit-warn' }, 'Needs an ability or element this build lacks.'));
        }
        fit.replaceChildren(...bits);
      }
      const cap = D.capacity(model, draft, slot);
      ui.count.textContent = info.max === 1 ? '' : `${draft.pieces[slot].length} of ${cap} picked`;
      ui.clear.hidden = !draft.pieces[slot].length;
    }

    function applyFilter() {
      const q = ui.search.value.trim().toLowerCase();
      let shown = 0;
      for (const p of order) {
        const row = rows.get(p.id);
        const hit = !q || p.searchText.includes(q) || pieceSubtitle(p).toLowerCase().includes(q);
        row.hidden = !hit;
        if (hit) shown += 1;
      }
      ui.empty.hidden = shown > 0;
    }

    function sortRows() {
      order = [...order].sort((a, b) => (byFit ? (hints.get(b.id)?.value ?? 0) - (hints.get(a.id)?.value ?? 0) : 0) || a.name.localeCompare(b.name));
      ui.list.append(...order.map((p) => rows.get(p.id)));
      ui.sort.textContent = byFit ? 'Best fit first' : 'A to Z';
      ui.sort.setAttribute('aria-pressed', String(byFit));
    }

    function choose(piece, row) {
      const res = D.pick(model, draft, slot, piece);
      if (res.reason) {
        ui.status.textContent = `${piece.name}: ${res.reason}`;
        return;
      }
      const picked = res.draft.pieces[slot].includes(piece.id);
      ui.status.textContent = `${piece.name} ${picked ? 'picked' : 'removed'}.`;
      const single = D.SLOT_INFO[slot].max === 1;
      draft = res.draft;
      update(null);
      if (single) { dlg.close(); return; }
      refreshRows();
      row.focus({ preventScroll: true });
    }

    function open(spec) {
      slot = spec.slot;
      opener = spec.opener;
      const info = D.SLOT_INFO[slot];
      const candidates = D.pool(model, draft, slot);
      hints = D.fitHints(model, draft, slot, candidates);
      byFit = true;
      order = candidates;
      rows = new Map(candidates.map((p) => [p.id, rowFor(p)]));
      ui = {
        search: h('input', { type: 'search', class: 'picker-search', placeholder: `Search ${info.label.toLowerCase()}…`, 'aria-label': `Search ${info.label.toLowerCase()}`, autocomplete: 'off' }),
        sort: h('button', { type: 'button', class: 'chip', onclick: () => { byFit = !byFit; sortRows(); } }),
        count: h('span', { class: 'picker-count' }),
        status: h('span', { class: 'picker-status', role: 'status' }),
        empty: h('p', { class: 'muted picker-empty', hidden: true }, 'Nothing matches that search.'),
        clear: h('button', { type: 'button', class: 'btn', onclick: () => { setDraft(D.clearSlot(model, draft, slot), null); refreshRows(); } }, 'Clear'),
        list: h('div', { class: 'pick-list' }),
      };
      ui.search.addEventListener('input', applyFilter);
      ui.list.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const visible = [...ui.list.querySelectorAll('.pick-row:not([hidden])')];
        const i = visible.indexOf(document.activeElement);
        const next = visible[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) { e.preventDefault(); next.focus(); }
      });
      ui.search.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); ui.list.querySelector('.pick-row:not([hidden])')?.focus(); }
      });
      dlg.replaceChildren(h('div', { class: 'picker-shell' },
        h('div', { class: 'picker-head' },
          h('h2', {}, info.max === 1 ? `Choose ${info.label.toLowerCase()}` : info.label),
          h('button', { type: 'button', class: 'btn primary', onclick: () => dlg.close() }, 'Done')),
        h('div', { class: 'picker-tools' }, ui.search, ui.sort, ui.clear, ui.count),
        ui.status, ui.empty, ui.list));
      sortRows();
      refreshRows();
      openedAt = performance.now();
      if (!dlg.open) dlg.showModal();
      if (matchMedia('(pointer: fine)').matches) ui.search.focus({ preventScroll: true });
      else dlg.scrollTop = 0;
    }

    return { dlg, open, close: () => { if (dlg.open) dlg.close(); } };
  }

  update(null);
}
