// The page's only door to the computer, with the same handles the first Fractal had.
// API keys never come through it towards the page.
{
const { invoke, Channel } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const safe = (name, args) => invoke(name, args).then(r => r ?? {}).catch(error => ({ error: error && error.code ? error : { code: 'failed', detail: String(error) } }));
const nameOf = path => path.split(/[\\\/]/).pop().replace(/\.(pdf|fractal)$/i, '');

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
  if (b.length < 12 || new TextDecoder().decode(b.subarray(0, 8)) !== MAGIC) throw bad;
  let at = 12 + new DataView(b.buffer, b.byteOffset).getUint32(8, true), head;
  try { head = JSON.parse(new TextDecoder().decode(b.subarray(12, at))); } catch { throw bad; }
  if (head.version > VERSION) throw { code: 'newer_session' };
  if (!Array.isArray(head.tabs)) throw bad;
  for (const t of head.tabs) if (t.bytes) {
    if (at + t.bytes > b.length) throw bad;
    t.pdf = b.slice(at, at += t.bytes); delete t.bytes;
  }
  return head;
}

let nextId = 0, order = () => {};
window.fractal = {
  ask(prompt, onText) {
    const id = ++nextId, channel = new Channel();
    let over = false;
    channel.onmessage = t => { if (!over) onText(t); };
    return { id, reply: safe('ask', { id, prompt, onText: channel }).finally(() => { over = true; }) };
  },
  stop: id => invoke('stop', { id }),
  model: () => invoke('model'),
  settings: () => invoke('settings'),
  saveSettings: choice => safe('save_settings', { choice }),
  forgetKey: provider => invoke('forget_key', { provider }),
  models: choice => safe('models', { choice }),
  open: () => invoke('open'),
  async openPath(path) {
    const name = nameOf(path), r = await safe('open_path', { path });
    if (r.error) return { name, error: r.error };
    const bytes = new Uint8Array(r);
    if (!/\.fractal$/i.test(path)) return { pdf: bytes, name };
    try { return { session: unpack(bytes), name, path }; } catch (error) { return { name, error }; }
  },
  async save({ name, ...session }, as) {
    const path = await invoke('choose_save', { name, again: as });
    if (!path) return { canceled: true };
    const r = await safe('write', pack(session));
    return r && r.error ? r : { path };
  },
  opened: path => invoke('opened', { path }),
  fresh: () => invoke('opened', { path: null }),
  confirm: () => invoke('confirm'),
  dirty: yes => invoke('dirty', { yes }),
  quit: () => invoke('quit'),
  ready: () => invoke('ready'),
  onCommand: f => { order = f; return listen('command', e => f(e.payload[0], e.payload[1])); }
};
// The engine's right-click menu offers Reload, which would lose unsaved work. Keep it for text only.
addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea') && !String(getSelection())) e.preventDefault(); });
if (/Windows/.test(navigator.userAgent)) {
  document.documentElement.dataset.system = 'windows';
  const KEYS = { t: 'tab', n: 'session', o: 'choose', s: 'save', w: 'close', ',': 'settings', '=': 'in', '+': 'in', '-': 'out', 0: 'fit', T: 'reopen', S: 'save-as', q: 'quit' };
  addEventListener('keydown', e => {
    const name = e.ctrlKey && !e.altKey && KEYS[e.shiftKey && e.key.length === 1 ? e.key.toUpperCase() : e.key.toLowerCase()];
    if (name && !e.repeat) { e.preventDefault(); order(name); }
  });
}
// Files dropped on the window arrive from the system as paths, not as web-page drops.
const glow = on => document.getElementById('view').classList.toggle('drop', on);
listen('tauri://drag-enter', e => glow((e.payload.paths || []).length > 0));
listen('tauri://drag-leave', () => glow(false));
listen('tauri://drag-drop', e => { glow(false); if ((e.payload.paths || []).length) openPaths(e.payload.paths); });
}
