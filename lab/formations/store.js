// Formations lab storage: everything stays in this browser. Pieces (small JSON) in localStorage; video and music
// files in IndexedDB, which holds big files. No account, no server, nothing in anyone's dancerly data.
import { samplePiece } from './model.js';

const KEY = 'dancerly.lab.formations.v1';

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function writeAll(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
}

// First visit: the sample is there already, so the list is never empty and the first thing to open moves.
export function listPieces() {
  let data = readAll();
  if (!data) { data = { pieces: [samplePiece()] }; writeAll(data); }
  return [...data.pieces].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
export const getPiece = (id) => listPieces().find((p) => p.id === id) || null;

export function savePiece(piece) {
  const data = readAll() || { pieces: [] };
  const next = { ...piece, updatedAt: new Date().toISOString() };
  const i = data.pieces.findIndex((p) => p.id === piece.id);
  if (i >= 0) data.pieces[i] = next; else data.pieces.push(next);
  return writeAll(data) ? next : null;
}

export function deletePiece(id) {
  const data = readAll() || { pieces: [] };
  const piece = data.pieces.find((p) => p.id === id);
  data.pieces = data.pieces.filter((p) => p.id !== id);
  writeAll(data);
  const keys = [piece?.music?.key, ...(piece?.practices || []).map((x) => x.key)].filter(Boolean);
  keys.forEach((k) => deleteMedia(k).catch(() => {}));
}

// ---------- Media files ----------
let dbPromise = null;
function db() {
  dbPromise = dbPromise || new Promise((resolve, reject) => {
    const req = indexedDB.open('dancerly-lab', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('media');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('media', mode);
    const req = fn(t.objectStore('media'));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
};
export const putMedia = (key, blob) => tx('readwrite', (s) => s.put(blob, key));
export const getMedia = (key) => tx('readonly', (s) => s.get(key));
export const deleteMedia = (key) => tx('readwrite', (s) => s.delete(key));

// Object URLs for files, made once per file and page.
const urls = new Map();
export async function mediaUrl(key) {
  if (!key) return null;
  if (urls.has(key)) return urls.get(key);
  const blob = await getMedia(key).catch(() => null);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(key, url);
  return url;
}

// How long a media file plays, read from the file itself.
export function mediaDuration(url, kind) {
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => resolve(null);
    el.src = url;
  });
}
