// Stand-in model services for the tests.
const http = require('http');

// Windows only: genuine mouse and keyboard input, and pictures, through the engine's debugging door.
let door, calls = 0;
async function call(method, params) {
  if (!door) {
    const page = (await (await fetch('http://127.0.0.1:9377/json')).json()).find(t => t.type === 'page');
    door = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { door.onopen = ok; door.onerror = () => no(new Error('no debugging door')); });
  }
  const id = ++calls;
  return new Promise((ok, no) => {
    const heard = m => { const d = JSON.parse(m.data); if (d.id !== id) return; door.removeEventListener('message', heard); d.error ? no(new Error(d.error.message)) : ok(d.result); };
    door.addEventListener('message', heard); door.send(JSON.stringify({ id, method, params }));
  });
}
async function steer([what, kind, x, y, ctrl]) {
  if (what === 'key') for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, modifiers: 2, key: kind, code: 'Key' + kind.toUpperCase(), windowsVirtualKeyCode: kind.toUpperCase().charCodeAt(0) });
  else await call('Input.dispatchMouseEvent', { type: { down: 'mousePressed', up: 'mouseReleased', move: 'mouseMoved' }[kind], x: +x, y: +y, modifiers: ctrl === '1' ? 2 : 0, button: kind === 'move' ? 'none' : 'left', clickCount: kind === 'move' ? 0 : 1 });
}
async function picture(name) { const { data } = await call('Page.captureScreenshot', { format: 'png' }); require('fs').writeFileSync(require('path').join(process.env.SHOTS || '.', name + '.png'), Buffer.from(data, 'base64')); }

let mode = 'ok'; const seen = []; let open = 0;
const server = http.createServer((q, r) => {
  let body = ''; q.on('data', d => body += d); q.on('end', async () => {
    if (q.url.startsWith('/mode/')) { mode = q.url.slice(6); return r.end('ok'); }
    if (/^\/(mouse|key)\//.test(q.url)) return steer(q.url.slice(1).split('/')).then(() => r.end('ok'), e => { console.error('steering failed: ' + e.message); r.statusCode = 500; r.end(e.message); });
    if (/^\/shot\//.test(q.url)) return picture(q.url.slice(6)).then(() => r.end('ok'), e => { console.error('picture failed: ' + e.message); r.end(''); });
    if (q.url === '/last') return r.end(JSON.stringify(seen.at(-1)));
    if (q.url === '/open') return r.end(String(open));
    seen.push({ url: q.url, headers: q.headers, body });
    const kind = q.url.split('/')[1], json = x => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(x)); };
    if (q.method === 'GET') return kind === 'gemini' ? json({ models: [{ name: 'models/gem-1', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] }) : json({ data: [{ id: kind + '-model-a' }, { id: kind + '-model-b' }] });
    if (mode === 'badkey') { r.statusCode = 401; return json({ error: { message: 'invalid x-api-key' } }); }
    if (mode === 'limit') { r.statusCode = 429; return json({ error: { message: 'slow down' } }); }
    const prompt = kind === 'claude' || kind === 'local' || kind === 'openai' ? JSON.parse(body).messages[0].content : JSON.parse(body).contents[0].parts[0].text;
    let out;
    if (/Draw a small/.test(prompt)) out = '<svg viewBox="0 0 360 220"><rect x="20" y="20" width="100" height="60" fill="#ddd"/></svg>';
    else if (/Write one paragraph/.test(prompt)) out = 'It works because the enzyme nudges a \u00e9lectron about.';
    else { const t = prompt.split('<text>')[1]; const one = prompt.match(/exactly one term, "(.+?)"/);
      const words = one ? [one[1]] : ['mitochondria', 'ATP synthase', 'ATP', 'proton gradient', 'energy', 'chemiosmosis', 'enzyme'].filter(w => t.toLowerCase().includes(w.toLowerCase()));
      out = words.map(w => JSON.stringify({ t: w, d: `Stand-in meaning with energy for ${w.length} letters.` })).join('\n'); }
    const ev = x => r.write('data: ' + JSON.stringify(x) + '\n\n');
    open++; r.on('close', () => open--);
    r.setHeader('content-type', 'text/event-stream');
    const raw = [...out], parts = []; while (raw.length) parts.push(raw.splice(0, 9).join(''));
    for (const p of parts) {
      if (mode === 'hang') { await new Promise(k => r.on('close', k)); return; }
      if (kind === 'claude') ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } });
      else if (kind === 'gemini') ev({ candidates: [{ content: { parts: [{ text: 'secret thought', thought: true }, { text: p }] } }] });
      else ev({ choices: [{ delta: { content: p } }] });
      await new Promise(k => setTimeout(k, 1));
    }
    if (mode === 'cut') return r.end();
    const no = mode === 'refuse';
    if (kind === 'claude') ev({ type: 'message_delta', delta: { stop_reason: no ? 'refusal' : 'end_turn' } });
    else if (kind === 'gemini') ev({ candidates: [{ finishReason: no ? 'SAFETY' : 'STOP' }] });
    else { ev({ choices: [{ delta: {}, finish_reason: no ? 'content_filter' : 'stop' }] }); r.write('data: [DONE]\n\n'); }
    r.end();
  });
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
