(async () => {
// Every call to the app is remembered until it is answered; a stall says which one is missing.
const pending = new Map(); let calls = 0, moved = Date.now();
const inv = (name, args) => { const id = ++calls; moved = Date.now(); pending.set(id, name + ' ' + JSON.stringify(args || {}).slice(0, 80)); return window.__TAURI__.core.invoke(name, args).finally(() => { pending.delete(id); moved = Date.now(); }); };
setInterval(() => { if (Date.now() - moved > 20000) { window.__TAURI__.core.invoke('t_log', { text: 'FAIL  stalled, waiting on: ' + JSON.stringify([...pending.values()]) + ' popups ' + pops.length + ' tabs ' + papers.length }).then(() => window.__TAURI__.core.invoke('t_end', { code: 2 })); } }, 1000);
const TEXT = 'Mitochondria and energy\n\nMitochondria make energy with ATP syn-\nthase, an enzyme driven by a proton\ngradient. This is chemiosmosis.\n\nThe second paragraph mentions mitochondria again.';
let bad = 0, n_ = 0; const errors = [];
addEventListener('error', e => errors.push(e.message)); addEventListener('unhandledrejection', e => errors.push('rejected: ' + (e.reason && (e.reason.message || JSON.stringify(e.reason)))));
const ce = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); ce(...a); };
addEventListener('securitypolicyviolation', e => errors.push('blocked: ' + e.violatedDirective + ' ' + e.blockedURI));
let real = false;
// The window is really on screen while this runs: ignore the person's own mouse and keyboard.
for (const t of ['mousemove', 'mousedown', 'mouseup', 'click', 'pointerdown', 'keydown', 'keyup', 'contextmenu', 'wheel', 'paste']) addEventListener(t, e => { if (e.isTrusted && !real) { e.stopImmediatePropagation(); e.preventDefault(); } }, { capture: true, passive: false });
const log = t => inv('t_log', { text: t }), wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => { n_++; if (!ok) bad++; return log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(extra))); };
const until = async (f, what) => { const end = Date.now() + 10000; do { try { if (await f()) return true; } catch { /* not yet */ } await wait(25); } while (Date.now() < end); await check('waiting for ' + (what || f), false, [$('status').textContent, errors]); return false; };
const state = () => inv('t_state'), mode = m => inv('t_http', { path: '/mode/' + m }), last = async () => JSON.parse(await inv('t_http', { path: '/last' }));
const cmd = (name, value = null) => inv('t_command', { name, value }), shot = async name => { await wait(150); await (/Windows/.test(navigator.userAgent) ? inv('t_http', { path: '/shot/' + name }) : inv('t_shot', { name })); }, answer = (kind, value) => inv('t_answer', { kind, value });
const spot = (root, word, n = 0) => { const o = [...surfaces.values()].filter(s => s.root.closest(root)).flatMap(s => s.occ).filter(o => o.t.toLowerCase() === word.toLowerCase())[n]; const r = o.range.getClientRects()[0]; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
const fire = (type, p, ctrl, C = MouseEvent) => (document.elementFromPoint(p.x, p.y) || document.body).dispatchEvent(new C(type, { clientX: p.x, clientY: p.y, ctrlKey: !!ctrl, bubbles: true, cancelable: true, composed: true, pointerId: 1 }));
const move = (p, ctrl) => fire('mousemove', p, ctrl), press = (p, ctrl) => { fire('pointerdown', p, ctrl, PointerEvent); fire('mousedown', p, ctrl); fire('mouseup', p, ctrl); };
const esc = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
const codeOf = p => p.then(() => 'none', e => e.code);
try {
  await until(() => document.querySelector('.sheet textarea') && window.pdfjsLib, 'start-up');
  await check('starts on one empty tab', papers.length === 1 && document.activeElement.tagName === 'TEXTAREA');
  await check('engine has what Fractal uses', window.Highlight && CSS.highlights && CSS.supports('color', 'light-dark(red,blue)') && isSecureContext && crypto.randomUUID, navigator.userAgent);
  await log('      field-sizing ' + CSS.supports('field-sizing', 'content') + ', caretPositionFromPoint ' + !!document.caretPositionFromPoint);
  await shot('1-start');
  const at = (await inv('t_http', { path: '/open' }), await (async () => { await inv('models', { choice: { provider: 'claude', url: '', key: 'x', model: '' } }); return 'http://' + (await last()).headers.host; })());

  for (const [id, model] of [['claude', 'claude-opus-5-5'], ['gemini', 'gem-1'], ['openai', 'openai-model-a'], ['local', 'local-model-a']]) {
    await openSettings(); $('prov').value = id; showSource();
    if (id === 'local') $('url').value = at + '/local'; else $('key').value = 'key-' + id;
    await listModels(); if (id === 'claude') await shot('2-settings');
    $('keep').click(); await until(() => !$('set').open && info.ready && info.model === model, id + ' settings');
    const r = (await sample('Write one paragraph')).text;
    await check(id + ': streams a reply, accents intact', r === 'It works because the enzyme nudges a \u00e9lectron about.', r);
    const h = (await last()).headers;
    await check(id + ': right key sent', id === 'claude' ? h['x-api-key'] === 'key-claude' && h['anthropic-version'] === '2026-10-21' && /"fallbacks":"default"/.test((await last()).body) : id === 'gemini' ? h['x-goog-api-key'] === 'key-gemini' : id === 'openai' ? h.authorization === 'Bearer key-openai' : !h.authorization, h);
    for (const [m, code] of [['badkey', 'bad_key'], ['limit', 'rate_limited'], ['refuse', 'refused'], ['cut', 'cut_off']]) { await mode(m); const got = await codeOf(sample('Write one paragraph')); await check(`${id}: ${m} reported`, got === code, got); }
    await mode('hang'); const a = new AbortController(); setTimeout(() => a.abort(), 200);
    const got = await codeOf(sample('Write one paragraph', { signal: a.signal })); await mode('ok');
    let left; for (let i = 0; i < 60 && (left = await inv('t_http', { path: '/open' })) !== '0'; i++) await wait(25);
    await check(id + ': can be stopped, and hangs up', got === 'stopped' && left === '0', [got, left]);
  }
  const saved = new TextDecoder().decode(new Uint8Array(await inv('t_read', { name: 'settings.json' })));
  await check('keys not in the settings file or the page', !/key-/.test(saved) && !/key-/.test(JSON.stringify(await fractal.settings())), saved);
  await fractal.models({ provider: 'openai', url: at + '/other', key: '', model: '' });
  await check('a key is not sent to a different address', !(await last()).headers.authorization);
  await check('plain http is refused elsewhere', (await fractal.models({ provider: 'openai', url: 'http://example.com/v1', key: 'x', model: '' })).error.code === 'bad_url');
  await check('nothing listening is explained', (await fractal.models({ provider: 'local', url: 'http://localhost:9/v1', key: '', model: '' })).error.code === 'not_running');

  const d = new DataTransfer(); d.setData('text/plain', TEXT);
  document.querySelector('.sheet textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  await until(() => !paper.editing && paras.length === 3, 'pasted text to show');
  await check('tab named from first line', papers[0].name === 'Mitochondria and energy');
  $('run').click(); await until(() => !paper.job && paper.done.size === 1, 'text defined');
  await check('split word joined', await until(() => paras[1].occ.some(o => o.t === 'ATP synthase')));
  let p = spot('.prose', 'ATP synthase'); move({ x: p.x + 1, y: p.y }); await wait(60); await check('nothing shows without Ctrl', !pops.length);
  move(p, true); await until(() => pops.length === 1, 'popup on Ctrl-hover'); {
    const els = [...document.querySelectorAll('.strong')], rs = [...hot.getClientRects()].filter(r => r.width > 1);
    await check('word bolded in text, exactly in place', els.map(x => x.textContent).join('|') === 'ATP syn-|thase' && els.every((x, i) => { const a = x.getBoundingClientRect(); return Math.abs(a.left - rs[i].left) < 1 && Math.abs(a.width - rs[i].width) < 1 && Math.abs(a.top - rs[i].top) < 1.5; }), [els.map(x => [x.textContent, x.getBoundingClientRect()]), rs]);
  } await shot('3-text');
  let b = pops[0].el.getBoundingClientRect(), q = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  move(q, true); await wait(60); move({ x: q.x + 1, y: q.y }); await wait(60); await check('popup stays under the cursor', pops.length === 1);
  move({ x: 5, y: 400 }); await wait(80); await check('popup closes on leaving', !pops.length);
  press(p, true); await until(() => pops[0].pinned, 'Ctrl-click pins'); move({ x: 5, y: 401 }); await wait(80); await check('pinned popup stays', pops.length === 1);
  defineInside(pops[0]); await until(() => nested.size === 1 && surfaces.get(pops[0].el.querySelector('p')).occ.length, 'words in popup defined');
  press(spot('.pop', 'energy'), true); await until(() => pops.length === 2, 'popup inside popup');
  elaborate(pops[0], 'tell'); await until(() => [...paper.more.values()][0].steps.length === 1, 'elaborate');
  diagram(pops[0]); await until(() => paper.pics.size === 1 && !pops[0].el.querySelector('img').hidden, 'diagram'); await shot('4-popups');
  await check('word bolded inside a popup', [...document.querySelectorAll('.pop .strong')].some(x => x.textContent === 'energy'));
  esc(); esc(); await check('Esc closes popups', !pops.length);
  { const s = paras[2], i = s.text.indexOf('paragraph'), r = rangeOf(s, i, i + 9).getBoundingClientRect(); p = { x: r.left + 20, y: r.top + 9 }; }
  press(p, true); await until(() => paper.terms.has('paragraph'), 'Ctrl-click defines a new word'); [...pops].forEach(close);
  const n = paper.terms.size; $('edit').click(); await until(() => paper.editing);
  { const t = document.querySelector('textarea'); t.value += '\n\nAdded later.' + '\nline'.repeat(80); t.oninput(); await check('editor grows with the text', t.scrollHeight <= t.clientHeight + 2, [t.scrollHeight, t.clientHeight]); t.value = t.value.replace(/\nline/g, ''); t.oninput(); }
  $('run').click(); await until(() => paras.length === 4); await check('editing keeps definitions', paper.terms.size === n && paper.chunks.length - paper.done.size === 1);
  await cmd('in'); await until(() => $('fit').textContent === '120%', 'text zoom'); await cmd('fit');

  // The same again with genuine system events, as a hand on the mouse would make them.
  const windows = /Windows/.test(navigator.userAgent);
  let via = null; const felt = []; addEventListener('mousemove', e => { if (e.isTrusted && real) felt.push([e.clientX, e.clientY, e.ctrlKey, e.target.className || e.target.tagName]); }, true);
  const mouse = (kind, p, ctrl) => windows ? inv('t_http', { path: `/mouse/${kind}/${Math.round(p.x)}/${Math.round(p.y)}/${ctrl ? 1 : 0}` }) : inv('t_mouse', { kind, x: p.x, y: p.y, ctrl: !!ctrl, via });
  // A Mac gives hovers and first clicks only to the active window, so be that for a moment.
  await log('      window active before: ' + document.hasFocus());
  await inv('t_focus'); await check('test window is active', await until(() => document.hasFocus(), 'focus'));
  real = true; p = spot('.prose', 'proton gradient');
  // Repeated, because the person's own cursor may cross the window at the same moment.
  let reached = windows; if (!windows) for (const way of ['window', 'view', 'app']) { via = way; felt.length = 0; for (let i = 0; i < 5; i++) { await mouse('move', { x: p.x + i, y: p.y }, true); await wait(60); } await log(`      hover by ${way}: wanted ${Math.round(p.x)},${Math.round(p.y)} felt ${JSON.stringify(felt.slice(0, 6))} popups ${pops.length}`); reached ||= felt.length > 0; if (pops.length) break; }
  // Hosted Macs may have no mouse to speak of. Anywhere else, no hover is a failure.
  if (!reached && await inv('t_ci')) await log('SKIPPED  real Ctrl-hover: this machine delivers no hover events to any window');
  else await check('real Ctrl-hover shows the popup', await until(async () => { await mouse('move', p, true); await wait(60); return pops.length === 1 && !pops[0].pinned; }, 'real hover'));
  await check('real move away closes it', await until(async () => { await mouse('move', { x: 8, y: 300 }, false); await wait(60); return !pops.length; }, 'real leave'));
  await mouse('move', p, true); await mouse('down', p, true); await mouse('up', p, true); await check('real Ctrl-click pins it, with no right-click menu', await until(() => pops.length === 1 && pops[0].pinned, 'real Ctrl-click'));
  [...pops].forEach(close); await mouse('move', { x: 8, y: 300 }, false); real = false;

  if (windows) { real = true; await inv('t_http', { path: '/key/t' }); } else await inv('t_key', { key: 't' });
  await check('keyboard shortcut opens a tab', await until(() => papers.length === 2 && paper.editing, 'new-tab shortcut')); real = false;
  { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); $('view').dispatchEvent(e); await check('right-click cannot reload the app', e.defaultPrevented); } document.querySelectorAll('.start button')[1].click();
  await until(() => paper.sample && pages[0].drawn && paper.terms.size > 30, 'sample PDF'); await check('a fitted page needs no sideways scrolling', view.scrollWidth <= view.clientWidth, [view.scrollWidth, view.clientWidth]); await until(() => surfaces.get(pages[0].layer).occ.length > 20);
  await check('PDF replaces the empty tab', papers.length === 2);
  await check('PDFs read in the background, not on the page', !!paper.doc._transport && !window.pdfjsWorker);
  p = spot('.textLayer', 'R-loop'); press(p, true); await until(() => pops.length === 1 && document.querySelector('.bold'), 'PDF popup with bolded word'); await shot('5-pdf'); [...pops].forEach(close);
  const { dir } = await state();
  await inv('t_write', { name: 'real.pdf', bytes: [...new TextEncoder().encode(new TextDecoder().decode(samplePdf()).replace('Sample page', 'Sample pagf'))] });
  await cmd('open', dir + '/real.pdf'); await until(() => papers.length === 3 && paper.name === 'real' && paper.chunks.length, 'PDF from disk');
  $('run').click(); await until(() => !paper.job && paper.done.size === paper.chunks.length, 'PDF defined');

  const file = dir + '/My session.fractal';
  await answer('save', ''); await save(); await check('cancelled save stays unsaved', (await state()).edited);
  await answer('save', dir + '/My session'); await save(); let s = await state(); await check('saved', !s.edited && s.title === 'My session', s);
  const raw = new Uint8Array(await inv('t_read', { name: 'My session.fractal' })); await check('no key in the session', !new TextDecoder().decode(raw).includes('key-'));
  const sum = () => JSON.stringify({ p: papers.map(p => [p.kind, p.name, p.text, p.terms.size, p.done.size, p.more.size, p.pics.size]), n: [...nested].map(([k, v]) => [k, v.size, !!v.upTo]), a: papers.indexOf(paper) });
  const before = sum(); await cmd('session'); await until(() => papers.length === 1 && paper.editing && !nested.size, 'new session'); await wait(60); await check('new session is untitled', (await state()).title === 'Fractal');
  await cmd('open', file); await until(() => papers.length === 3 && !busy && named, 'session reopened'); await wait(60);
  await check('everything came back', sum() === before, [before, sum()]); await check('clean after opening', !(await state()).edited);
  await activate(papers[0]); await until(() => paras.length === 4 && paras[1].occ.length); await shot('6-session');
  await cmd('close'); await until(() => papers.length === 2); await wait(60); await check('closing a tab is a change', (await state()).edited);
  await cmd('reopen'); await until(() => papers.length === 3 && paper.text.includes('Added later') && paper.terms.size > 3, 'closed tab brought back');
  await answer('confirm', ''); await cmd('session'); await wait(200); await check('asks before losing work, Cancel keeps it', papers.length === 3);
  if (!windows) { await inv('t_terminate'); await wait(300); await check('quitting from the Dock asks too', papers.length === 3); }
  await answer('confirm', 'save'); await cmd('session'); await until(() => papers.length === 1 && paper.editing, 'saved, then new');
  await inv('t_write', { name: 'broken.fractal', bytes: [1, 2, 3] }); await cmd('open', dir + '/broken.fractal'); await until(() => /not a Fractal session/.test($('status').textContent), 'damaged session explained');
  const newer = raw.slice(), where_ = new TextDecoder('latin1').decode(raw.subarray(0, 60)).indexOf('"version":1'); newer[where_ + 10] = 57;
  await inv('t_write', { name: 'newer.fractal', bytes: [...newer] }); await cmd('open', dir + '/newer.fractal'); await until(() => /newer version/.test($('status').textContent), 'newer session explained');
  await cmd('open', dir + '/old-app.fractal'); await until(() => papers.length === 3 && !busy && named, 'a session saved by the first Fractal opens');
  await check('old session has its definitions', papers.every(p => p.terms.size), sum());

  { // A session saved by the Claude page opens here too, and is not written over.
    const same = sum(), json = packJson({ active: 0, inside: [], tabs: await Promise.all(papers.map(collect)) });
    await inv('t_write', { name: 'From Claude.fractal.json', bytes: [...new TextEncoder().encode(json)] });
    await cmd('open', dir + '/From Claude.fractal.json'); await until(() => papers.length === 3 && !busy && !nested.size, 'session from the Claude page'); await wait(100);
    await check('session from the Claude page opens whole', JSON.parse(sum()).p + '' === JSON.parse(same).p + '' && (await state()).title === 'Fractal', [same, sum()]);
  }
  await mode('limit'); await activate(newText('Fresh text about the proton gradient.')); $('run').click(); await until(() => !paper.job && /usage limit/.test($('status').textContent), 'limit message');
  await mode('ok'); $('run').click(); await until(() => paper.done.size === 1, 'continue after a limit');
  await inv('t_size', { w: 560, h: 600 }); await until(() => innerWidth < 600, 'narrow window'); await check('no sideways scroll when narrow', document.documentElement.scrollWidth <= innerWidth); await shot('7-narrow');
  await check('no errors on the page', !errors.length, errors);
} catch (e) { bad++; await log('FAIL  stopped: ' + (e && (e.stack ? e.message + '\n' + e.stack : JSON.stringify(e)))); }
await log(bad ? bad + ' FAILED of ' + n_ : 'ALL ' + n_ + ' PASSED'); inv('t_end', { code: bad ? 1 : 0 });
})();
