// The Claude page's side of Fractal: Claude answers on the viewer's own account, and
// files come and go through the browser. The app has its own bridge in ui/bridge.js.
{
const files = new Map(), held = {};
let order = () => {}, unsaved = false, count = 0;
const capability = name => held[name] ||= window.claude && window.claude.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null);
const keep = file => { const path = `${++count}/${file.name}`; files.set(path, file); return path; };
const running = new Map();

window.fractal = {
  pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  messages: {
    not_granted: 'This page was not allowed to use Claude. Reload it to be asked again.',
    sampling_disabled: 'Claude is not available for this account.',
    rate_limited: 'Claude is at its usage limit right now. Wait a while, then continue.',
    session_expired: 'Your Claude session ended. Sign in again, then continue.',
    refused: 'Claude declined this request.',
    unavailable: 'Claude cannot be reached from here. Open this page on claude.ai while signed in.'
  },
  ask(prompt, onText) {
    const id = ++count, stop = new AbortController();
    running.set(id, stop);
    const reply = (async () => {
      const sample = await capability('sample');
      if (!sample) return { error: { code: 'unavailable' } };
      let shown = '';
      // Until Claude starts writing, the text is only a "Thinking..." placeholder.
      const onWords = ({ text }) => { if (/^Thinking(\.\.\.|\u2026)?$/.test(text) || !text.startsWith(shown)) return; onText(text.slice(shown.length)); shown = text; };
      try { return await sample(prompt, { signal: stop.signal, onText: onWords }); }
      catch (e) { return { error: { code: stop.signal.aborted ? 'stopped' : (e && e.code) || 'failed' } }; }
      finally { running.delete(id); }
    })();
    return { id, reply };
  },
  stop: id => { if (running.has(id)) running.get(id).abort(); },
  model: async () => ({ ready: true, model: 'Claude', where: 'Claude, on your account' }),
  open: () => new Promise(done => {
    const pick = $('pickfile');
    pick.value = ''; pick.onchange = () => done([...pick.files].map(keep)); pick.oncancel = () => done([]);
    pick.click();
  }),
  pathOf: keep,
  async openPath(path) {
    const name = nameOf(path), file = files.get(path); files.delete(path);
    try {
      if (!isSession(path) && !/\.pdf$/i.test(path)) throw { code: 'wrong_kind' };
      const bytes = new Uint8Array(await file.arrayBuffer().catch(() => { throw { code: 'unreadable' }; }));
      return isSession(path) ? { session: unpack(bytes), name, path } : { pdf: bytes, name };
    } catch (error) { return { name, error }; }
  },
  async save({ name, ...session }) {
    const downloads = await capability('downloads');
    if (!downloads) return { error: { code: 'not_saved', detail: 'This view cannot save files. Open the page on claude.ai while signed in.' } };
    const path = (current || name) + '.fractal.json';
    try { await downloads.save({ filename: path, data: new Blob([packJson(session)]) }); current = current || name; return { path }; }
    catch (e) { return e && e.code === 'declined' ? { canceled: true } : { error: { code: 'not_saved', detail: e && e.code === 'rate_limited' ? 'Wait a moment, then try again.' : 'Your browser did not accept the file.' } }; }
  },
  opened: async path => { current = nameOf(path); },
  fresh: async () => { current = ''; },
  confirm: () => new Promise(done => {
    const box = $('ask');
    for (const b of box.querySelectorAll('button')) b.onclick = () => { box.onclose = null; box.close(); done(b.value); };
    box.onclose = () => done('cancel'); box.showModal();
  }),
  dirty: yes => { unsaved = yes; },
  quit() {},
  async ready() {
    // When a new version of this page arrives, text tabs and their definitions are carried over.
    const hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ tabs: papers.filter(p => p.kind === 'text' && !empty(p)).map(p => ({ kind: 'text', at: p.at, text: p.text, terms: [...p.terms.values()].map(x => [x.t, x.d]), n: p.chunks.length, done: [...p.done], more: [...p.more], pics: [...p.pics] })) }));
    if (hot && hot.ready) hot.ready(async d => { for (const tab of (d && d.tabs) || []) { await reopen(tab, true); changed(); } papers.filter(x => x !== paper && empty(x)).forEach(closePaper); });
    return [];
  },
  onCommand: f => { order = f; }
};
let current = '';
addEventListener('beforeunload', e => { if (unsaved) e.preventDefault(); });
for (const b of document.querySelectorAll('#menu button')) b.onclick = () => { $('menu').hidePopover(); order(b.value); };
$('menu').addEventListener('toggle', e => {
  if (e.newState !== 'open') return;
  const at = $('session').getBoundingClientRect(), m = $('menu');
  m.style.left = Math.max(8, Math.min(at.left, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = at.top - m.offsetHeight - 6 + 'px';
});
const mac = /Mac|iP/.test(navigator.platform);
addEventListener('keydown', e => {
  const name = (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey) && !e.altKey && !e.shiftKey && { s: 'save', o: 'choose' }[e.key.toLowerCase()];
  if (name) { e.preventDefault(); order(name); }
});
}
