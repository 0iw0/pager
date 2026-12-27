import { randomBytes } from 'node:crypto';
import { isGone, request, requireOk } from '../http.mjs';

const DEFAULT_SERVER = 'https://ntfy.sh';
const TOPIC_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // None easily confused when typed.

const server = (config) => (config.server || DEFAULT_SERVER).replace(/\/+$/, '');
// The "I'm up" button posts here, so that its message does not show up on the phone.
const replyTopic = (config) => `${config.topic}-reply`;

export const ntfy = {
  id: 'ntfy',
  name: 'Phone (ntfy)',
  hint: 'Phone notifications, and an alarm that repeats every minute until you respond. Free, no account. Best on Android: on iPhone its alerts can fail to show up.',
  steps: [
    'Install the ntfy app on your phone.',
    'In the app, subscribe to the topic below.',
    'Android: in ntfy\'s notification settings, let the maximum priority channel override Do Not Disturb. iPhone: turn on "Critical alerts for max priority" in the ntfy app\'s settings (version 1.9 or newer).',
    'Send an urgent test with your phone locked and on silent before you rely on it.',
  ],
  alarm: true,
  fields: [
    {
      key: 'topic',
      label: 'Topic',
      hint: 'Works like a password: anyone who knows it can read these alerts or send you some.',
      suggest: () => `pager-${[...randomBytes(12)].map((byte) => TOPIC_ALPHABET[byte % TOPIC_ALPHABET.length]).join('')}`,
    },
    { key: 'server', label: 'Server (optional)', hint: `Only if you host ntfy yourself. Empty: ${DEFAULT_SERVER}` },
  ],

  check(config) {
    if (!config.topic) return 'Add a topic.';
    if (!/^[\w-]{1,58}$/.test(config.topic)) return 'A topic can only contain letters, digits, _ and -, up to 58 characters.';
    if (config.server && !/^https?:\/\//.test(config.server)) return 'The server must start with https:// or http://.';
    return null;
  },

  // Only the project and title are sent, because the server is public.
  async send(config, item) {
    const urgent = item.urgency === 'urgent';
    const response = await request('ntfy', server(config), {
      method: 'POST',
      body: JSON.stringify({
        topic: config.topic,
        title: `[${item.project}] ${item.title}`,
        message: urgent ? 'Repeats until you tap the button or respond in the session.' : 'Respond in the session.',
        priority: urgent ? 5 : 3,
        tags: [urgent ? 'rotating_light' : 'bell'],
        actions: urgent
          ? [{ action: 'http', label: "I'm up", url: `${server(config)}/${replyTopic(config)}`, method: 'POST', body: item.pageId, clear: true }]
          : [],
      }),
    });
    return (await requireOk('ntfy', response).json()).id;
  },

  async remove(config, id) {
    return isGone(await request('ntfy', `${server(config)}/${config.topic}/${id}`, { method: 'DELETE' }));
  },

  async acknowledged(config, item) {
    const since = Math.floor(Date.parse(item.at) / 1000) - 60; // Allows for clock differences.
    const response = await request('ntfy', `${server(config)}/${replyTopic(config)}/json?poll=1&since=${since}`);
    const lines = (await requireOk('ntfy', response).text()).split('\n').filter(Boolean);
    return lines.some((line) => JSON.parse(line).message === item.pageId);
  },
};
