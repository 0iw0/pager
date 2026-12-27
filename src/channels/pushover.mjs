import { isGone, request, truncate } from '../http.mjs';

const API = process.env.PAGER_PUSHOVER_URL || 'https://api.pushover.net';
const DEFAULT_SOUND = 'echo'; // "Pushover Echo (long)"
const RETRY_S = 30; // The shortest Pushover allows.
const EXPIRE_S = 25 * 60; // Pushover stops after 50 repeats anyway.
const TAG = 'pager';

const post = (path, fields) => request('Pushover', `${API}/1/${path}.json`, { method: 'POST', body: new URLSearchParams(fields) });

export const pushover = {
  id: 'pushover',
  name: 'Phone (Pushover)',
  hint: 'Phone notifications, and an alarm that repeats until you respond, even if the computer sleeps. Recommended for iPhone. About $5 once per platform, after a free trial.',
  steps: [
    'Install the Pushover app on your phone and create an account.',
    'Log in at pushover.net. Your user key is at the top of the page.',
    'On the same page, choose Create an Application/API Token, name it Pager, and copy its token.',
    'To hear alarms on silent, allow critical alerts for Pushover in the app\'s settings.',
    'Send an urgent test with your phone locked and on silent before you rely on it.',
  ],
  alarm: true,
  selfRepeating: true,
  fields: [
    { key: 'user', label: 'User key', hint: 'Shown at the top of pushover.net when you are logged in.', secret: true },
    { key: 'token', label: 'API token', hint: 'From the application you created there.', secret: true },
    { key: 'sound', label: 'Alarm sound (optional)', hint: `For example echo, persistent, alien, updown or climb, or the name of a sound you uploaded. Empty: ${DEFAULT_SOUND}.` },
  ],

  check({ user, token, sound }) {
    if (!user) return 'Add your user key.';
    if (!token) return 'Add an API token.';
    if (![user, token].every((key) => /^[A-Za-z0-9]{30}$/.test(key))) return 'The user key and API token are each 30 letters and digits.';
    if (sound && !/^[\w-]+$/.test(sound)) return 'Use the short name of the sound, such as echo, without spaces.';
    return null;
  },

  // Returns the receipt that stops an alarm. An ordinary message has none.
  async send(config, item) {
    const response = await post('messages', {
      token: config.token,
      user: config.user,
      title: truncate(`[${item.project}] ${item.title}`, 250),
      message: truncate(item.summary, 1024),
      ...(item.urgency === 'urgent' && { priority: 2, retry: RETRY_S, expire: EXPIRE_S, sound: config.sound || DEFAULT_SOUND, tags: TAG }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Pushover answered HTTP ${response.status}${body.errors ? ` (${body.errors.join(', ')})` : ''}`);
    return body.receipt ?? null;
  },

  // A message cannot be taken back from the phone, but its alarm can be stopped.
  async remove({ token }, receipt) {
    return !receipt || isGone(await post(`receipts/${receipt}/cancel`, { token }));
  },

  async silence({ token }) {
    await post(`receipts/cancel_by_tag/${TAG}`, { token });
  },
};
