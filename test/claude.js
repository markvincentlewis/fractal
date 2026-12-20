// Serves the Claude page with a stand-in for Claude, and tests it: node test/claude.js
// Open the address it prints. The result appears in the page's title and in window.results.
const fs = require('fs'), path = require('path'), at = f => path.join(__dirname, '..', f);
const stand = () => {
  // What claude.ai would provide.
  window.mode = 'ok'; window.saved = null;
  const sample = async (prompt, { signal, onText } = {}) => {
    if (mode !== 'ok' && mode !== 'hang' && mode !== 'cut') throw { code: mode, message: mode };
    onText && onText({ text: 'Thinking...', delta: 'Thinking...' });
    if (mode === 'hang') await new Promise((_, no) => signal.addEventListener('abort', () => no({ code: 'aborted' })));
    let out;
    if (/Draw a small/.test(prompt)) out = '<svg viewBox="0 0 360 220"><rect x="20" y="20" width="100" height="60" fill="#ddd"/></svg>';
    else if (/Write one paragraph/.test(prompt)) out = 'It works because the enzyme nudges an \u00e9lectron about.';
    else {
      const t = prompt.split('<text>')[1], one = prompt.match(/exactly one term, "(.+?)"/);
      const words = one ? [one[1]] : ['mitochondria', 'ATP synthase', 'ATP', 'proton gradient', 'energy', 'enzyme'].filter(w => t.toLowerCase().includes(w.toLowerCase()));
      out = words.map(w => JSON.stringify({ t: w, d: `Stand-in meaning with energy for ${w.length} letters.` })).join('\n');
    }
    for (let i = 9; i < out.length + 9; i += 9) { onText && onText({ text: out.slice(0, i), delta: out.slice(i - 9, i) }); await null; }
    return { text: out, truncated: mode === 'cut' };
  };
  const downloads = { save: async ({ filename, data }) => { if (mode === 'declined') throw { code: 'declined' }; window.saved = new File([await data.arrayBuffer()], filename); return { status: 'saved' }; } };
  window.claude = { use: async name => ({ sample, downloads })[name] || null };
};
const tests = async () => {
  const results = window.results = [], errors = [];
  addEventListener('error', e => errors.push(e.message)); addEventListener('unhandledrejection', e => errors.push('rejected: ' + (e.reason && e.reason.message || JSON.stringify(e.reason))));
  addEventListener('securitypolicyviolation', e => errors.push('blocked: ' + e.blockedURI));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, extra) => { results.push((ok ? 'ok    ' : 'FAIL  ') + name + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra))); };
  const until = async (name, f) => { const end = Date.now() + 10000; do { try { if (await f()) return check(name, true); } catch { /* not yet */ } await wait(20); } while (Date.now() < end); check(name, false, [$('status').textContent, errors]); };
  const spot = (root, word) => { const o = [...surfaces.values()].filter(s => s.root.closest(root)).flatMap(s => s.occ).find(o => o.t.toLowerCase() === word.toLowerCase()), r = o.range.getClientRects()[0]; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const fire = (type, p, ctrl, C = MouseEvent) => (document.elementFromPoint(p.x, p.y) || document.body).dispatchEvent(new C(type, { clientX: p.x, clientY: p.y, ctrlKey: !!ctrl, bubbles: true, cancelable: true, composed: true, pointerId: 1 }));
  const press = p => { fire('pointerdown', p, true, PointerEvent); fire('mousedown', p, true); fire('mouseup', p, true); };
  const pick = v => document.querySelector(`#menu button[value=${v}]`).click(), say_ = v => document.querySelector(`#ask button[value=${v}]`).click();
  const whole = () => JSON.stringify(papers.map(p => [p.kind, p.name, p.text, [...p.terms.values()].map(x => [x.t, x.d]), [...p.done], [...p.more], [...p.pics]]));
  try {
    await until('starts on one empty tab, ready to use Claude', () => document.querySelector('.sheet textarea') && info.ready && papers.length === 1);
    const d = new DataTransfer(); d.setData('text/plain', 'Mitochondria and energy\n\nMitochondria make energy with ATP syn-\nthase, an enzyme driven by a proton\ngradient.\n\nThe second paragraph mentions mitochondria again.');
    document.querySelector('.sheet textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    await until('pasted text shows', () => !paper.editing && paras.length === 3);
    for (const [m, words] of [['rate_limited', 'usage limit'], ['refused', 'declined'], ['not_granted', 'not allowed']]) { mode = m; $('run').click(); await until(m + ' is explained', () => !paper.job && $('status').textContent.includes(words)); }
    mode = 'hang'; $('run').click(); await until('defining starts', () => paper.job); $('run').click(); await until('defining can be stopped', () => !paper.job); mode = 'ok';
    $('run').click(); await until('text defined', () => !paper.job && paper.done.size === 1 && paras[1].occ.some(o => o.t === 'ATP synthase'));
    const p = spot('.prose', 'ATP synthase');
    fire('mousemove', { x: p.x + 1, y: p.y }); await wait(60); check('nothing shows without Ctrl', !pops.length);
    fire('mousemove', p, true); await until('popup on Ctrl-hover, word bolded', () => pops.length === 1 && document.querySelectorAll('.strong').length === 2);
    press(p); await until('Ctrl-click pins', () => pops[0].pinned);
    defineInside(pops[0]); await until('words in the popup defined', () => nested.size === 1 && surfaces.get(pops[0].el.querySelector('p')).occ.length);
    press(spot('.pop', 'energy')); await until('popup inside popup', () => pops.length === 2);
    elaborate(pops[0], 'tell'); await until('elaborate, without the placeholder', () => [...paper.more.values()][0].steps.length === 1 && !JSON.stringify([...paper.more]).includes('Thinking'));
    diagram(pops[0]); await until('diagram', () => paper.pics.size === 1 && !pops[0].el.querySelector('img').hidden);
    await until('sample PDF opens', async () => { if (!papers.some(x => x.sample)) { addBlank(); await wait(50); [...view.querySelectorAll('button')].find(b => /sample/i.test(b.textContent)).click(); await wait(500); } return paper.sample && pages[0].drawn && paper.terms.size > 30; });
    const before = whole();
    mode = 'declined'; pick('save'); await wait(200); check('declining the download keeps the work unsaved', rev !== savedRev && !window.saved); mode = 'ok';
    pick('save'); await until('session saved', () => window.saved && rev === savedRev && /Saved as/.test($('status').textContent));
    check('file name', /\.fractal\.json$/.test(saved.name), saved.name);
    const file = window.saved; pick('session'); await until('new session without a question when saved', () => papers.length === 1 && empty(paper));
    await take([file]); await until('session reopens whole', () => !busy && whole() === before);
    activate(papers[0]); changed(); pick('session'); await until('unsaved work is asked about', () => $('ask').open); say_('cancel'); await wait(50); check('cancel keeps it', papers.length === 2 && !$('ask').open);
    pick('session'); await until('asked again', () => $('ask').open); say_('discard'); await until('discarded', () => papers.length === 1 && empty(paper));
    const app = new File([await (await fetch('/app-session')).arrayBuffer()], 'From the app.fractal'); await take([app]); await until('a session from the app opens', () => !busy && papers.length === 3 && papers.some(x => x.terms.size));
    await take([new File(['nonsense'], 'bad.fractal')]); await until('a damaged session is explained', () => /not a Fractal session/.test($('status').textContent));
    closePaper(papers.at(-1)); const n = papers.length; pick('reopen'); await until('closed tab comes back', () => papers.length === n + 1);
    check('no errors', !errors.length, errors); check('nothing wider than the window', document.documentElement.scrollWidth <= innerWidth);
  } catch (e) { check('ran to the end', false, String(e && e.stack || e)); }
  const bad = results.filter(r => r.startsWith('FAIL')).length;
  results.push(bad ? `${bad} FAILED of ${results.length}` : `ALL ${results.length} PASSED`); document.title = results.at(-1);
};
// The published page's own rules about what may load.
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'self' blob: https://cdnjs.cloudflare.com; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self' https://cdnjs.cloudflare.com";
require('http').createServer((q, r) => {
  if (q.url === '/app-session') return r.end(fs.readFileSync(at('test/data/first-fractal.fractal')));
  if (q.url !== '/' && q.url !== '/look') { r.statusCode = 404; return r.end(); }
  const page = fs.readFileSync(at('claude/fractal.html'), 'utf8');
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.setHeader('content-security-policy', CSP);
  r.end(page.replace('<title>', () => `<script>(${stand})()</script>\n<title>`) + (q.url === '/' ? `<script>addEventListener('load', ${tests})</script>` : ''));
}).listen(8477, '127.0.0.1', () => console.log('http://localhost:8477/'));
