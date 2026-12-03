// The About page: scoring rules and the keyword table, read from the same
// modules the finder uses so the page never drifts from the code.

import { RULES, RULE_NOTES } from './scoring.js?v=b5486c1';
import { KEYWORDS } from './keywords.js?v=b5486c1';
import { loadModel, h, KIND_LABELS } from './ui.js?v=b5486c1';
import { setupMusic } from './music.js?v=b5486c1';

const $ = (id) => document.getElementById(id);

function renderRules() {
  $('rules').tBodies[0].replaceChildren(...Object.entries(RULES).map(([k, v]) => h('tr', {},
    h('td', { title: k }, k.replace(/([A-Z])/g, ' $1').toLowerCase()),
    h('td', { class: 'num' }, String(v)),
    h('td', {}, RULE_NOTES[k] || ''))));
}

// A piece opens in the same zoom view as on the gear screen; its links open
// in place, its keywords and name lead to the finder.
async function openPiece(model, piece, source) {
  const { showZoom, hideZoom } = await import('./gear.js?v=b5486c1');
  const opts = {
    source,
    onClose: hideZoom,
    onZoom: (id) => showZoom(model, { piece: model.byId.get(id) }, { ...opts, source: null }),
    onGoal: (kw) => { location.href = `./#class=any&goals=${encodeURIComponent(kw)}`; },
    onSearch: (text) => { location.href = `./#class=any&q=${encodeURIComponent(text)}`; },
  };
  showZoom(model, { piece }, opts);
}

function renderKeywords(model) {
  const tbody = $('keywords').tBodies[0];
  const makers = (id) => model.pieces.filter((p) => p.tags.makes[id] >= 1);
  const users = (id) => model.pieces.filter((p) => p.tags.uses[id]);
  // Unique names per kind: the same ability exists once per subclass.
  const uniq = (list) => {
    const seen = new Set();
    return list.filter((p) => {
      const k = `${p.kind}|${p.name}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  const rows = [];
  for (const kw of KEYWORDS) {
    const mk = uniq(makers(kw.id));
    const us = uniq(users(kw.id));
    const detail = h('tr', { class: 'kw-detail', hidden: true }, h('td', { colspan: 6 }));
    const fill = () => {
      const list = (title, pieces) => h('div', { style: 'margin:4px 0 8px' },
        h('b', {}, `${title} (${pieces.length}): `),
        pieces.length ? pieces.flatMap((p, i) => [i ? ', ' : '', h('a', {
          href: '#',
          onclick: (e) => { e.preventDefault(); openPiece(model, p, e.currentTarget); },
        }, p.name), h('span', { class: 'muted' }, ` (${KIND_LABELS[p.kind]})`)]) : 'none');
      detail.firstChild.replaceChildren(list('Makes', mk), list('Uses', us));
    };
    const row = h('tr', {
      class: 'kw-row',
      tabindex: 0,
      onclick: () => { if (detail.hidden) fill(); detail.hidden = !detail.hidden; },
      onkeydown: (e) => { if (e.key === 'Enter') { if (detail.hidden) fill(); detail.hidden = !detail.hidden; } },
    },
    h('td', {}, kw.element ? h('span', { class: `dot el-${kw.element}`, style: 'margin-right:6px' }) : null, h('b', {}, kw.label)),
    h('td', {}, kw.group),
    h('td', { class: 'num' }, String(kw.weight)),
    h('td', { class: 'num' }, kw.useOnly && !mk.length ? '—' : String(mk.length)),
    h('td', { class: 'num' }, kw.makeOnly && !us.length ? '—' : String(us.length)),
    h('td', { class: 'hide-phone' }, h('code', {}, kw.match.source)));
    rows.push(row, detail);
  }
  tbody.replaceChildren(...rows);
}

function renderData(model) {
  const counts = {};
  for (const p of model.pieces) counts[p.kind] = (counts[p.kind] || 0) + 1;
  const d = model.data;
  $('data-info').replaceChildren(
    `Manifest version ${d.manifestVersion}, built ${d.builtAt}`,
    d.season ? `, season ${d.season.number} (${d.season.name})` : '',
    `. ${d.subclasses.length} subclasses and ${model.pieces.length} pieces: `,
    Object.entries(counts).map(([k, n]) => `${n} ${KIND_LABELS[k] || k}`).join(', '),
    '. Only current, obtainable things are kept: deprecated and empty plugs are dropped, each exotic appears once (its collection version), the artifact perks are the newest artifact\'s, and weapon perks are the ones legendary weapons can roll today.',
  );
}

async function main() {
  renderRules();
  try {
    const model = await loadModel();
    renderKeywords(model);
    renderData(model);
  } catch (err) {
    $('data-info').textContent = `Could not load the game data: ${err.message}`;
  }
}

setupMusic(document.getElementById('music-btn'));
main();
