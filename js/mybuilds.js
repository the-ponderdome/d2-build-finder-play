// "My builds": the builds a player saved on this device (localStorage).
// Each entry is {id, code, updated}: code is the build's link payload
// (share.js), so the name, note and pieces live in one place and a saved
// build can be shared as it is.

const KEY = 'd2bf-builds';
const MAX = 200;

function read(storage) {
  try {
    const data = JSON.parse(storage.getItem(KEY) || 'null');
    if (data?.v === 1 && Array.isArray(data.builds)) {
      return data.builds.filter((b) => b && /^[0-9a-z]+$/.test(b.id) && /^[A-Za-z0-9_-]+$/.test(b.code || ''));
    }
  } catch { /* unreadable: start empty */ }
  return [];
}

function write(storage, builds) {
  storage.setItem(KEY, JSON.stringify({ v: 1, builds }));
}

const defaultStorage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

// Newest first.
export function listBuilds(storage = defaultStorage()) {
  if (!storage) return [];
  return read(storage).sort((a, b) => b.updated - a.updated);
}

export function getBuild(id, storage = defaultStorage()) {
  return storage ? read(storage).find((b) => b.id === id) || null : null;
}

export function countBuilds(storage = defaultStorage()) {
  return storage ? read(storage).length : 0;
}

function newId(existing) {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8);
    if (id.length >= 4 && !existing.some((b) => b.id === id)) return id;
  }
}

// Save a build: a new entry, or the entry with this id. Returns the entry,
// or null when the browser will not store it (private mode, full).
export function saveBuild({ id = null, code }, storage = defaultStorage(), now = Date.now()) {
  if (!storage) return null;
  try {
    const builds = read(storage);
    let entry = id && builds.find((b) => b.id === id);
    if (entry) {
      entry.code = code;
      entry.updated = now;
    } else {
      entry = { id: newId(builds), code, updated: now };
      builds.push(entry);
    }
    write(storage, builds.sort((a, b) => b.updated - a.updated).slice(0, MAX));
    return entry;
  } catch {
    return null;
  }
}

export function removeBuild(id, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    write(storage, read(storage).filter((b) => b.id !== id));
    return true;
  } catch {
    return false;
  }
}
