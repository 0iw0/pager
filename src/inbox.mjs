// The inbox: one live item per topic, stored as one file each, so parallel sessions never
// rewrite each other's data.
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { basename, join, resolve as resolvePath } from 'node:path';
import { CHANNELS } from './channels/index.mjs';
import { truncate } from './http.mjs';
import { HOME, channelsFor, loadSettings, readJson, writeJson } from './settings.mjs';

const REPEAT_MS = Number(process.env.PAGER_REPEAT_MS) || 60_000;
const MAX_ALARMS = 30;
const MAX_TITLE = 150;

const projectDir = resolvePath(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const project = process.env.PAGER_PROJECT || basename(projectDir) || 'project';
const projectKey = createHash('sha256')
  .update(process.platform === 'win32' ? projectDir.toLowerCase() : projectDir)
  .digest('hex')
  .slice(0, 8);
const topicsDir = join(HOME, 'projects', `${slug(project)}-${projectKey}`, 'topics');
const silencedFile = join(HOME, 'silenced.json');

export function slug(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

const fileOf = (topic) => join(topicsDir, `${topic}.json`);
const load = (topic) => readJson(fileOf(topic));
const save = (item) => writeJson(fileOf(item.topic), item);

function loadAll() {
  let names = [];
  try {
    names = readdirSync(topicsDir);
  } catch {
    // Nothing has been stored for this project yet.
  }
  return names.filter((name) => name.endsWith('.json')).map((name) => load(name.slice(0, -5))).filter(Boolean);
}

// Operations run one at a time, so a repeat cannot interleave with a replacement.
let queue = Promise.resolve();
function exclusive(operation) {
  const result = queue.then(operation);
  queue = result.catch(() => {});
  return result;
}

// Removes messages that are no longer live, and then the file of a closed item. Whatever
// fails stays listed for a later try.
async function removeStale(item) {
  if (item.stale.length) await removeMessages(item);
  // Another session may have reopened the topic in the meantime.
  if (!item.open && !item.stale.length && load(item.topic)?.pageId === item.pageId) rmSync(fileOf(item.topic), { force: true });
}

async function removeMessages(item) {
  const { channels } = loadSettings();
  const remaining = [];
  for (const message of item.stale) {
    const channel = CHANNELS.find(({ id }) => id === message.channel);
    const config = channels[message.channel];
    if (!channel || channel.check(config)) continue; // No longer set up, so it cannot be reached.
    if (!(await channel.remove(config, message.id).catch(() => false))) remaining.push(message);
  }
  item.stale = remaining;
  save(item);
}

async function deliver(item, targets) {
  const failures = [];
  await Promise.all(
    targets.map(async ({ channel, config }) => {
      try {
        item.messages.push({ channel: channel.id, id: await channel.send(config, item) });
      } catch (error) {
        failures.push(error.message);
      }
    }),
  );
  save(item);
  return failures;
}

export function listOpen() {
  return loadAll()
    .filter((item) => item.open && !item.hidden)
    .sort((a, b) => a.at.localeCompare(b.at));
}

// Stores the item before sending, so it reaches the inbox even when delivery fails.
// `hidden` items (tests, permission prompts) are delivered but never listed.
export function publish({ topic, urgency, title, summary, details = '', hidden = false }) {
  return exclusive(async () => {
    const previous = load(topic);
    const item = {
      topic,
      project,
      urgency,
      title: truncate(title, MAX_TITLE),
      summary,
      details,
      hidden,
      open: true,
      version: !hidden && previous?.open ? previous.version + 1 : 1,
      at: new Date().toISOString(),
      pageId: randomBytes(8).toString('hex'),
      messages: [],
      stale: [...(previous?.stale ?? []), ...(previous?.messages ?? [])],
    };
    save(item);
    const targets = channelsFor(urgency);
    const failures = await deliver(item, targets);
    const alarm = urgency === 'urgent' && targets.some(({ channel }) => channel.alarm);
    if (alarm && targets.some(needsRepeating)) scheduleRepeat(item, 1);
    // Old messages go last: a failed delivery must not leave the user with nothing.
    if (item.messages.length) for (const stored of loadAll()) await removeStale(stored);
    return { delivered: item.messages.map(({ channel }) => CHANNELS.find(({ id }) => id === channel).name), failures, alarm };
  });
}

const needsRepeating = ({ channel }) => channel.alarm && !channel.selfRepeating;

function scheduleRepeat({ topic, pageId }, sent) {
  if (sent >= MAX_ALARMS) return;
  setTimeout(() => exclusive(() => repeat(topic, pageId, sent)).catch(() => {}), REPEAT_MS).unref();
}

async function repeat(topic, pageId, sent) {
  const item = load(topic);
  if (!item?.open || item.pageId !== pageId) return; // Resolved, or replaced by a newer version.
  const alarms = channelsFor('urgent').filter(needsRepeating);
  let silenced = (readJson(silencedFile)?.at ?? '') > item.at;
  for (const { channel, config } of alarms) {
    // When the check fails, keep ringing: a needless alarm beats a missed one.
    silenced ||= await channel.acknowledged(config, item).catch(() => false);
  }
  const isAlarm = (message) => alarms.some(({ channel }) => channel.id === message.channel);
  item.stale.push(...item.messages.filter(isAlarm));
  item.messages = item.messages.filter((message) => !isAlarm(message));
  if (!silenced) {
    await deliver(item, alarms);
    scheduleRepeat(item, sent + 1);
  }
  save(item);
  await removeStale(item);
}

// Stops every alarm, in all sessions. Items stay open.
export async function silence() {
  writeJson(silencedFile, { at: new Date().toISOString() });
  await Promise.allSettled(channelsFor('urgent').map(({ channel, config }) => channel.silence?.(config)));
}

// Returns false when the topic is not open.
export function close(topic) {
  return exclusive(async () => {
    const item = load(topic);
    if (!item?.open) return false;
    item.open = false;
    item.stale.push(...item.messages);
    item.messages = [];
    save(item);
    await removeStale(item);
    return true;
  });
}
