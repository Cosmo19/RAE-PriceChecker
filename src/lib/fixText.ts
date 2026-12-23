// Repair text saved as UTF-8 but read as Windows-1252, e.g. "7Â½" for "7½".

/** Windows-1252 characters that are not at their Latin-1 code point, by byte (0x80 to 0x9F). */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

/** The character's Windows-1252 byte, or null if it has none. */
function toByte(ch: string): number | null {
  const i = CP1252.indexOf(ch);
  if (i >= 0) return 0x80 + i;
  const code = ch.charCodeAt(0);
  return code <= 0xff ? code : null;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Decode a suspect run as UTF-8; unchanged if it is not valid UTF-8 (so it was real text). */
function decode(run: string): string {
  const bytes = [...run].map(toByte);
  if (bytes.some((b) => b == null)) return run;
  try {
    return utf8.decode(Uint8Array.from(bytes as number[]));
  } catch {
    return run;
  }
}

// Only the lead characters that turn up in practice, so real accents (É, ü) are never touched:
// Â and Ã plus one character (½ £ é), â plus two (’ – ™).
const RUNS = /[ÂÃ][^\x00-\x7f]|â[^\x00-\x7f]{2}/g;

/** Restore garbled characters; clean text comes back unchanged. */
export function fixText(text: string): string {
  let s = text;
  // Twice, for text that was garbled twice ("Ã‚Â½").
  for (let i = 0; i < 2; i++) s = s.replace(RUNS, decode);
  // An Â left before a space or the end was a non-breaking space.
  return s.replace(/Â(?=\s|$)/g, '');
}
