// Session files, shared by the app and the Claude page.
const isSession = name => /\.fractal(\.json)?$/i.test(name);
const nameOf = path => path.split(/[\\\/]/).pop().replace(/\.(pdf|fractal|fractal\.json)$/i, '');

/* Session files: the word FRACTAL and a line break, the length of the description
   (4 bytes), the description as JSON, then the PDFs exactly as they were. */
const MAGIC = 'FRACTAL\n', VERSION = 1;
function pack({ tabs, ...rest }) {
  const blobs = [], list = tabs.map(({ pdf, ...tab }) => { if (!pdf) return tab; blobs.push(pdf); return { ...tab, bytes: pdf.byteLength }; });
  const head = new TextEncoder().encode(JSON.stringify({ version: VERSION, ...rest, tabs: list }));
  const out = new Uint8Array(12 + head.length + blobs.reduce((n, b) => n + b.byteLength, 0));
  out.set(new TextEncoder().encode(MAGIC)); new DataView(out.buffer).setUint32(8, head.length, true);
  out.set(head, 12);
  let at = 12 + head.length;
  for (const b of blobs) { out.set(b, at); at += b.byteLength; }
  return out;
}
function unpack(b) {
  const bad = { code: 'bad_session' };
  if (b[0] === 123) return unpackJson(new TextDecoder().decode(b));       // it starts with {
  if (b.length < 12 || new TextDecoder().decode(b.subarray(0, 8)) !== MAGIC) throw bad;
  let at = 12 + new DataView(b.buffer, b.byteOffset).getUint32(8, true), head;
  try { head = JSON.parse(new TextDecoder().decode(b.subarray(12, at))); } catch { throw bad; }
  check(head);
  for (const t of head.tabs) if (t.bytes) {
    if (at + t.bytes > b.length) throw bad;
    t.pdf = b.slice(at, at += t.bytes); delete t.bytes;
  }
  return head;
}

// The same session as plain JSON, for the Claude page, which may not save .fractal files.
function check(head) {
  if (!head || !Array.isArray(head.tabs)) throw { code: 'bad_session' };
  if (head.version > VERSION) throw { code: 'newer_session' };
}
function toBase64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const packJson = ({ tabs, ...rest }) => JSON.stringify({ app: 'Fractal', version: VERSION, ...rest, tabs: tabs.map(({ pdf, ...tab }) => pdf ? { ...tab, pdf: toBase64(pdf) } : tab) });
function unpackJson(text) {
  let head;
  try {
    head = JSON.parse(text);
    for (const t of head.tabs) if (t.pdf) t.pdf = Uint8Array.from(atob(t.pdf), c => c.charCodeAt(0));
  } catch { throw { code: 'bad_session' }; }
  check(head);
  return head;
}
