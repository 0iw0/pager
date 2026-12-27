// Settings and state live in ~/.pager rather than in Claude Code's plugin folders, so any
// harness on this computer shares one setup.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { CHANNELS } from './channels/index.mjs';

export const HOME = process.env.PAGER_HOME || join(homedir(), '.pager');
export const URGENCIES = ['notify', 'page', 'urgent'];
const FILE = join(HOME, 'settings.json');

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(temp, file);
}

// Always complete and well-formed, whatever the file contains.
function normalize(raw) {
  const channels = {};
  for (const { id, fields } of CHANNELS) {
    const saved = raw?.channels?.[id] ?? {};
    channels[id] = { uses: URGENCIES.filter((urgency) => saved.uses?.includes?.(urgency)) };
    for (const { key } of fields) channels[id][key] = typeof saved[key] === 'string' ? saved[key].trim() : '';
  }
  return { channels, pingWhenWaiting: raw?.pingWhenWaiting === true };
}

export const loadSettings = () => normalize(readJson(FILE));

// Returns problems by channel id. Nothing is saved when there are any.
export function saveSettings(raw) {
  const settings = normalize(raw);
  const problems = {};
  for (const channel of CHANNELS) {
    const config = settings.channels[channel.id];
    const problem = config.uses.length ? channel.check(config) : null;
    if (problem) problems[channel.id] = problem;
  }
  if (!Object.keys(problems).length) writeJson(FILE, settings);
  return problems;
}

// The usable channels the user chose for this urgency.
export function channelsFor(urgency) {
  const { channels } = loadSettings();
  return CHANNELS.map((channel) => ({ channel, config: channels[channel.id] })).filter(
    ({ channel, config }) => config.uses.includes(urgency) && !channel.check(config),
  );
}
