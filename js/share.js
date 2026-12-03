// The build link format. A custom build is a plain "draft" (no game data
// needed to read or write it) that travels in the URL hash as base64url:
//
//   <site>#share=<payload>
//
// draft = {
//   cls:    'titan' | 'hunter' | 'warlock' | null,
//   sc:     subclass id (string) | null,
//   pieces: { <slot>: [piece id, ...] }    slots are SHARE_SLOTS, ids are strings,
//   goals:  [goal id, ...]                 optional finder goals the build is scored with
//   name:   string (<= 40 characters), note: string (<= 140 characters)
// }
//
// Payload, version 1 (all numbers big-endian):
//   u8   version (1)
//   u8   class: 0 none, 1 titan, 2 hunter, 3 warlock
//   u32  subclass id (0 = none)
//   for each slot in SHARE_SLOTS, in that order:  u8 count, then count x u32 piece ids
//   u8   goal count, then per goal: u8 length + ASCII
//   u16  name length in bytes + UTF-8,  u16 note length in bytes + UTF-8
//   (anything after that is ignored, so a later version can append fields)
//
// The format is stable: SHARE_SLOTS and the field order never change within a
// version. A new slot or field means a new version, and the decoder keeps a
// reader for every old version (READERS). Names and notes are text only; the
// page shows them with textContent, never as HTML.

export const FORMAT_VERSION = 1;

// Piece slots in link order. Armor mods are kept per armor piece, weapon
// perks per weapon slot, so the gear screen shows them where they were put.
export const SHARE_SLOTS = [
  'super', 'grenade', 'melee', 'classAbility', 'movement', 'aspect', 'fragment',
  'exoticArmor', 'exoticWeapon', 'artifactPerk',
  'mod.helmet', 'mod.arms', 'mod.chest', 'mod.legs', 'mod.classItem',
  'perk.kinetic', 'perk.energy', 'perk.power',
];

export const CLASS_CODES = [null, 'titan', 'hunter', 'warlock'];
export const LIMITS = { name: 40, note: 140, goals: 6, goalLength: 40, payload: 4000 };

// Plain text of at most max characters: control and direction-changing
// characters are not kept, runs of spaces are folded. (Angle brackets stay:
// the page only ever shows text with textContent.)
export function cleanText(value, max) {
  const s = String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(s).slice(0, max).join('').trim();
}

export function emptyDraft(cls = null, sc = null) {
  return {
    cls: CLASS_CODES.includes(cls) ? cls : null,
    sc: sc ? String(sc) : null,
    pieces: Object.fromEntries(SHARE_SLOTS.map((s) => [s, []])),
    goals: [],
    name: '',
    note: '',
  };
}

// ---- base64url ----

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// ---- writing ----

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

function u32(n) {
  const v = Number(n) >>> 0;
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
}

// A draft as a link payload. Unknown slots are ignored; ids that are not
// whole numbers are left out; counts are capped at 255.
export function encodeDraft(draft) {
  const out = [FORMAT_VERSION, Math.max(0, CLASS_CODES.indexOf(draft.cls)), ...u32(/^\d+$/.test(draft.sc || '') ? draft.sc : 0)];
  for (const slot of SHARE_SLOTS) {
    const ids = (draft.pieces?.[slot] || []).filter((id) => /^\d{1,10}$/.test(String(id)) && Number(id) <= 0xffffffff).slice(0, 255);
    out.push(ids.length);
    for (const id of ids) out.push(...u32(id));
  }
  const goals = (draft.goals || []).map((g) => String(g)).filter((g) => /^[\w-]{1,40}$/.test(g)).slice(0, LIMITS.goals);
  out.push(goals.length);
  for (const g of goals) out.push(g.length, ...enc.encode(g));
  for (const [text, max] of [[draft.name, LIMITS.name], [draft.note, LIMITS.note]]) {
    const bytes = enc.encode(cleanText(text, max));
    out.push((bytes.length >> 8) & 255, bytes.length & 255, ...bytes);
  }
  return toBase64Url(Uint8Array.from(out));
}

// ---- reading ----

class Reader {
  constructor(bytes) { this.b = bytes; this.i = 0; }

  u8() {
    if (this.i >= this.b.length) throw new RangeError('short');
    return this.b[this.i++];
  }

  u16() { return (this.u8() << 8) | this.u8(); }

  u32() { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }

  text(n) {
    if (this.i + n > this.b.length) throw new RangeError('short');
    const s = dec.decode(this.b.subarray(this.i, this.i + n));
    this.i += n;
    return s;
  }
}

// One reader per format version. A reader gets the bytes after the version
// byte and returns a draft.
const READERS = {
  1(r) {
    const draft = emptyDraft(CLASS_CODES[r.u8()] ?? null);
    const sc = r.u32();
    draft.sc = sc ? String(sc) : null;
    for (const slot of SHARE_SLOTS) {
      const n = r.u8();
      for (let i = 0; i < n; i++) draft.pieces[slot].push(String(r.u32()));
    }
    const goals = r.u8();
    for (let i = 0; i < goals; i++) {
      const g = r.text(r.u8());
      if (/^[\w-]{1,40}$/.test(g) && draft.goals.length < LIMITS.goals) draft.goals.push(g);
    }
    draft.name = cleanText(r.text(r.u16()), LIMITS.name);
    draft.note = cleanText(r.text(r.u16()), LIMITS.note);
    return draft;
  },
};

// A link payload as a draft: {ok: true, draft, version} or {ok: false,
// error, newer?}. Never throws. The draft is not checked against the game
// data yet (see draft.js repairDraft).
export function decodeDraft(payload) {
  const text = String(payload ?? '');
  if (!text) return { ok: false, error: 'This link has no build in it.' };
  if (text.length > LIMITS.payload || !/^[A-Za-z0-9_-]+$/.test(text)) return { ok: false, error: 'This is not a build link.' };
  let bytes;
  try {
    bytes = fromBase64Url(text);
  } catch {
    return { ok: false, error: 'This is not a build link.' };
  }
  const version = bytes[0];
  if (!version) return { ok: false, error: 'This is not a build link.' };
  if (version > FORMAT_VERSION) {
    return { ok: false, newer: true, version, error: 'This build was shared from a newer version of the site. Open the site again later to see it.' };
  }
  const read = READERS[version];
  if (!read) return { ok: false, version, error: `Build link version ${version} is no longer supported.` };
  try {
    return { ok: true, version, draft: read(new Reader(bytes.subarray(1))) };
  } catch {
    return { ok: false, version, error: 'This link is cut short or damaged, so the build cannot be read.' };
  }
}

// The link for a draft. base is the page address without a hash.
export function shareUrl(draft, base) {
  return `${base}#share=${encodeDraft(draft)}`;
}
