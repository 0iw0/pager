// Runs the real server and hook as child processes against a fake Discord and ntfy.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const script = (name) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
export const REPEAT_MS = 150;
export const KEY = 'k'.repeat(30);

export async function createHarness(uses = { discord: ['notify', 'page', 'urgent'], ntfy: ['page', 'urgent'] }) {
  const h = { discord: new Map(), phone: new Map(), rings: 0, replies: [], pushover: [], failing: false };
  let nextId = 1;

  const services = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const json = (value) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (h.failing) return res.writeHead(500).end();
    if (req.url.startsWith('/api/webhooks/')) {
      if (req.method === 'DELETE') return res.writeHead(h.discord.delete(req.url.split('/').at(-1)) ? 204 : 404).end();
      const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      const id = String(nextId++);
      const { components } = JSON.parse(form.get('payload_json'));
      const parts = components.flatMap((part) => part.components ?? part);
      h.discord.set(id, {
        color: components[0].accent_color,
        content: parts.filter((part) => part.content).map((part) => part.content).join('\n'),
        shownFile: parts.find((part) => part.file)?.file.url,
        details: await form.get('files[0]')?.text(),
      });
      return json({ id });
    }
    if (req.url.startsWith('/1/')) {
      const fields = Object.fromEntries(new URLSearchParams(body.toString()));
      h.pushover.push({ path: req.url, ...fields });
      if (fields.token !== KEY) return res.writeHead(400).end('{"status":0,"errors":["application token is invalid"]}');
      return json({ status: 1, ...(fields.priority === '2' && { receipt: `r${nextId++}` }) });
    }
    if (req.method === 'POST' && req.url === '/') {
      const id = `n${nextId++}`;
      h.phone.set(id, JSON.parse(body));
      h.rings++;
      return json({ id });
    }
    if (req.method === 'POST' && req.url === '/secret-reply') {
      h.replies.push({ event: 'message', message: body.toString() });
      return json({});
    }
    if (req.method === 'GET' && req.url.startsWith('/secret-reply/json?poll=1')) return res.end(h.replies.map((r) => `${JSON.stringify(r)}\n`).join(''));
    if (req.method === 'DELETE') return res.writeHead(h.phone.delete(req.url.split('/').at(-1)) ? 200 : 404).end();
    res.writeHead(400).end();
  });
  await new Promise((done) => services.listen(0, '127.0.0.1', done));
  h.url = `http://127.0.0.1:${services.address().port}`;

  h.home = mkdtempSync(join(tmpdir(), 'pager-'));
  const env = {
    ...process.env,
    PAGER_HOME: h.home,
    PAGER_REPEAT_MS: String(REPEAT_MS),
    PAGER_NO_BROWSER: '1',
    PAGER_PUSHOVER_URL: h.url,
    CLAUDE_PROJECT_DIR: join(h.home, 'MyGame'),
  };
  h.settings = {
    pingWhenWaiting: true,
    channels: {
      discord: { uses: uses.discord ?? [], webhook: `${h.url}/api/webhooks/1/token`, userId: '42' },
      pushover: { uses: uses.pushover ?? [], user: KEY, token: KEY },
      ntfy: { uses: uses.ntfy ?? [], topic: 'secret', server: h.url },
    },
  };
  h.saveSettings = () => {
    mkdirSync(h.home, { recursive: true });
    writeFileSync(join(h.home, 'settings.json'), JSON.stringify(h.settings));
  };

  h.storedTopics = () => {
    const [project] = readdirSync(join(h.home, 'projects'));
    return readdirSync(join(h.home, 'projects', project, 'topics'));
  };

  h.start = () => {
    const child = spawn(process.execPath, [script('server.mjs')], { env, stdio: ['pipe', 'pipe', 'inherit'] });
    const pending = new Map();
    let id = 0;
    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = JSON.parse(line);
      pending.get(message.id)(message);
    });
    h.request = (method, params) =>
      new Promise((done) => {
        pending.set(++id, done);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    // Ends the session the way a harness does. Resolves with the exit code.
    h.end = () => new Promise((done) => (child.exitCode !== null ? done(child.exitCode) : child.once('exit', done) && child.stdin.end()));
  };
  h.call = async (name, args = {}) => {
    const { result } = await h.request('tools/call', { name, arguments: args });
    return { text: result.content[0].text, isError: result.isError ?? false };
  };
  h.hook = (event) =>
    new Promise((done) => {
      const child = spawn(process.execPath, [script('hook.mjs')], { env });
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      child.once('close', (code) => done({ code, output }));
      child.stdin.end(typeof event === 'string' ? event : JSON.stringify({ session_id: 's1', ...event }));
    });
  h.stop = async () => {
    await h.end();
    services.closeAllConnections();
    await new Promise((done) => services.close(done));
    rmSync(h.home, { recursive: true, force: true });
  };

  h.saveSettings();
  h.start();
  return h;
}

export async function until(condition, what) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting until ${what}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}

export const pause = (ms) => new Promise((done) => setTimeout(done, ms));
export const item = { topic: 'inventory-ui', urgency: 'notify', title: 'Inventory ready', summary: 'Drag and drop works.' };
