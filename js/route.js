// The page's state lives in the URL hash, so Back works and any view can be
// shared as a link:
//   (empty)                              the class hub
//   #class=titan&element=arc&goals=jolt&q=…   the finder for a search
//   …&build=<code>                       the gear screen for one build
//   …&build=<code>&zoom=helmet           a gear slot zoomed in
//   …&build=<code>&zoom=1234567          one piece zoomed in (its id)
//   #class=titan&make=new                the build maker, empty (&from=<id> when editing a saved build)
//   #class=titan&make=<payload>          the maker with a build in it
//   #share=<payload>                     a build from a link, read-only
//   #mine=all / #mine=<id>               My builds / one saved build
// The build code comes from engine.buildCode, the payload from share.js.

import { CLASSES, ELEMENTS } from './engine.js?v=b5486c1';
import { resolveGoal } from './keywords.js?v=b5486c1';

export const SLOT_KEYS = ['kinetic', 'energy', 'power', 'helmet', 'arms', 'chest', 'legs', 'classItem'];

const PAYLOAD = /^[A-Za-z0-9_-]{1,4000}$/;
const SAVED_ID = /^[0-9a-z]{1,12}$/;

export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const p = new URLSearchParams(raw);
  const c = p.get('class');
  const own = p.has('share') || p.has('mine');
  // Old links without a class (#goals=jolt) open the finder for all classes.
  const cls = CLASSES.includes(c) || c === 'any' ? c : (raw && !own ? 'any' : null);
  const share = PAYLOAD.test(p.get('share') || '') ? p.get('share') : null;
  const mineRaw = p.get('mine');
  const mine = p.has('mine') ? (SAVED_ID.test(mineRaw || '') && mineRaw !== 'all' ? mineRaw : 'all') : null;
  const make = !share && !mine && PAYLOAD.test(p.get('make') || '') ? p.get('make') : null;
  const from = make && SAVED_ID.test(p.get('from') || '') ? p.get('from') : null;
  const element = ELEMENTS.includes(p.get('element')) ? p.get('element') : null;
  const goals = (p.get('goals') || '').split(',').filter((g) => resolveGoal(g));
  const q = p.get('q') || '';
  const build = cls && !make && !own && /^[0-9a-z.]+$/.test(p.get('build') || '') ? p.get('build') : null;
  const z = p.get('zoom') || '';
  const zoom = build && (SLOT_KEYS.includes(z) || /^\d+$/.test(z)) ? z : null;
  return { cls, element, goals, q, build, zoom, make, from, share, mine };
}

export function formatRoute(r) {
  const p = new URLSearchParams();
  if (r.share) return `share=${r.share}`;
  if (r.mine) return `mine=${r.mine}`;
  if (r.make) {
    if (r.cls) p.set('class', r.cls);
    p.set('make', r.make);
    if (r.from) p.set('from', r.from);
    return p.toString();
  }
  if (r.cls) p.set('class', r.cls);
  if (r.element) p.set('element', r.element);
  if (r.goals?.length) p.set('goals', r.goals.join(','));
  if (r.q) p.set('q', r.q);
  if (r.cls && r.build) {
    p.set('build', r.build);
    if (r.zoom) p.set('zoom', r.zoom);
  }
  return p.toString();
}
