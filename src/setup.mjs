// The settings page: a local web server that runs only while the page is in use. Secrets go
// from the browser straight to the settings file, never through the conversation.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { CHANNELS } from './channels/index.mjs';
import { close, publish } from './inbox.mjs';
import { HOME, URGENCIES, loadSettings, saveSettings } from './settings.mjs';

const IDLE_MS = 30 * 60_000;
const TEST_TOPIC = 'pager-test';
const PAGE = new URL('./setup.html', import.meta.url);

const API = {
  async load() {
    const settings = loadSettings();
    const channels = CHANNELS.map(({ id, name, hint, steps, fields, check }) => ({
      id,
      name,
      hint,
      steps,
      ready: !check(settings.channels[id]),
      uses: settings.channels[id].uses,
      fields: fields.map(({ suggest, ...field }) => ({ ...field, value: settings.channels[id][field.key] || suggest?.() || '' })),
    }));
    return { channels, pingWhenWaiting: settings.pingWhenWaiting, folder: HOME };
  },
  async save(settings) {
    return { problems: saveSettings(settings) };
  },
  async test({ urgency }) {
    return publish({
      topic: TEST_TOPIC,
      urgency: URGENCIES.includes(urgency) ? urgency : 'notify',
      title: { page: 'Test page', urgent: 'Test urgent page' }[urgency] ?? 'Test notification',
      summary: 'Pager can reach you here.',
      details: 'Longer details and questions appear in this file.',
      hidden: true,
    });
  },
  async stop() {
    return { stopped: await close(TEST_TOPIC) };
  },
};

let running = null;

async function start() {
  const key = randomBytes(16).toString('hex');
  const server = createServer(async (req, res) => {
    idle.refresh();
    const url = new URL(req.url, 'http://localhost');
    // An idle connection would keep the process alive after the session ends.
    const reply = (status, type, body) =>
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }).end(body);
    try {
      if (req.method === 'GET' && url.pathname === '/') return reply(200, 'text/html; charset=utf-8', readFileSync(PAGE));
      // The key keeps other websites and programs from reading or changing the settings.
      if (req.headers['x-pager-key'] !== key) return reply(403, 'application/json', '{"error":"This link has expired. Run setup again."}');
      const action = url.pathname.slice(1);
      if (req.method !== 'POST' || !Object.hasOwn(API, action)) return reply(404, 'application/json', '{"error":"Not found"}');
      let body = '';
      for await (const chunk of req) body += chunk;
      reply(200, 'application/json', JSON.stringify(await API[action](JSON.parse(body || '{}'))));
    } catch (error) {
      reply(500, 'application/json', JSON.stringify({ error: error.message }));
    }
  });
  const idle = setTimeout(() => {
    running = null;
    server.close();
    server.closeAllConnections();
  }, IDLE_MS).unref();
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  server.unref();
  // The fragment is never sent over the network or logged.
  return `http://127.0.0.1:${server.address().port}/#${key}`;
}

function openBrowser(url) {
  if (process.env.PAGER_NO_BROWSER) return;
  const [command, ...args] = {
    win32: ['rundll32', 'url.dll,FileProtocolHandler', url],
    darwin: ['open', url],
  }[process.platform] ?? ['xdg-open', url];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

export async function openSetup() {
  running ??= start().catch((error) => {
    running = null;
    throw error;
  });
  const url = await running;
  openBrowser(url);
  return url;
}
