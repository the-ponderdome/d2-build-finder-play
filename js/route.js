// The page's state lives in the URL hash, so Back works and any view can be
// shared as a link:
//   (empty)                              the class hub
//   #class=titan&element=arc&goals=jolt&q=…   the finder for a search
//   …&build=<code>                       the gear screen for one build
//   …&build=<code>&zoom=helmet           a gear slot zoomed in
//   …&build=<code>&zoom=1234567          one piece zoomed in (its id)
// The build code comes from engine.buildCode.

import { CLASSES, ELEMENTS } from './engine.js?v=ffed3d3';
import { resolveGoal } from './keywords.js?v=ffed3d3';

export const SLOT_KEYS = ['kinetic', 'energy', 'power', 'helmet', 'arms', 'chest', 'legs', 'classItem'];

export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const p = new URLSearchParams(raw);
  const c = p.get('class');
  // Old links without a class (#goals=jolt) open the finder for all classes.
  const cls = CLASSES.includes(c) || c === 'any' ? c : (raw ? 'any' : null);
  const element = ELEMENTS.includes(p.get('element')) ? p.get('element') : null;
  const goals = (p.get('goals') || '').split(',').filter((g) => resolveGoal(g));
  const q = p.get('q') || '';
  const build = cls && /^[0-9a-z.]+$/.test(p.get('build') || '') ? p.get('build') : null;
  const z = p.get('zoom') || '';
  const zoom = build && (SLOT_KEYS.includes(z) || /^\d+$/.test(z)) ? z : null;
  return { cls, element, goals, q, build, zoom };
}

export function formatRoute(r) {
  const p = new URLSearchParams();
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
