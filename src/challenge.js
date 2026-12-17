// Friend challenges without a server.
// The link carries the sender's found words as a bitmask over that day's word list
// (the list is the same for everyone in the same build), so it stays short:
//   ?c=77.oadefhr.Ab3x_Q.Ana.2.33  →  day . letters . words . name . hints used . list size
// letters + list size tell us the link was made with the same word list (bit positions match).

const NAME_MAX = 14;

export const cleanName = (s) => String(s || '')
  .replace(/[^\p{L}\p{N} _-]/gu, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, NAME_MAX);

export const puzzleLetters = (p) => (p.center + [...p.outer].sort().join('')).toLowerCase();

function toB64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Code for the share link. */
export function encodeChallenge(puzzle, found, name, hints = 0) {
  const bytes = new Uint8Array(Math.ceil(puzzle.words.length / 8));
  puzzle.words.forEach((w, i) => { if (found.has(w)) bytes[i >> 3] |= 1 << (i & 7); });
  // cleanName() strips dots, so the name can't break the format.
  return [puzzle.day, puzzleLetters(puzzle), toB64url(bytes), encodeURIComponent(cleanName(name)), hints | 0, puzzle.words.length].join('.');
}

/** Splits a code. Returns null if it is malformed (checked against the puzzle later). */
export function parseChallenge(code) {
  if (!code) return null;
  const [day, letters, bits, rawName = '', rawHints, rawSize] = String(code).split('.');
  if (!/^\d{1,5}$/.test(day) || !/^[a-z]{7}$/.test(letters) || !/^[\w-]*$/.test(bits || '')) return null;
  let name = '';
  try { name = cleanName(decodeURIComponent(rawName)); } catch { name = cleanName(rawName); }
  const hints = /^\d{1,3}$/.test(rawHints || '') ? Number(rawHints) : null; // null = unknown
  const size = /^\d{1,3}$/.test(rawSize || '') ? Number(rawSize) : null;
  return { day: Number(day), letters, bits, name, hints, size };
}

/** The sender's words for this puzzle, or null if the link is for a different puzzle. */
export function challengeWords(ch, puzzle) {
  if (ch.letters !== puzzleLetters(puzzle)) return null;
  // Made with a different word list (words added/removed since): positions don't match.
  if (ch.size == null || ch.size !== puzzle.words.length) return null;
  let bytes;
  try { bytes = fromB64url(ch.bits); } catch { return null; }
  return puzzle.words.filter((_, i) => bytes[i >> 3] & (1 << (i & 7)));
}
