import { isGone, request, requireOk, truncate } from '../http.mjs';

const MAX_TEXT = 3900; // Discord allows 4000 characters in all of a message's components.
const MAX_SUMMARY = 1500;
const IS_COMPONENTS_V2 = 1 << 15;
const [TEXT, FILE, SEPARATOR, CONTAINER] = [10, 13, 14, 17]; // Component types.
const COLORS = { notify: 0x5865f2, page: 0xf0a020, urgent: 0xe5383b };

const text = (content) => ({ type: TEXT, content });

function endpoint({ webhook }) {
  const url = new URL(webhook);
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export const discord = {
  id: 'discord',
  name: 'Discord',
  hint: 'A message with the full details. Best for everyday notifications.',
  steps: [
    'On a Discord server you own, open a channel\'s settings.',
    'Go to Integrations > Webhooks > New Webhook, then Copy Webhook URL.',
  ],
  fields: [
    { key: 'webhook', label: 'Webhook URL', hint: 'Keep it private: anyone who has it can post to the channel.', secret: true },
    { key: 'userId', label: 'Your user ID (optional)', hint: 'Lets messages @mention you. Turn on Developer Mode in Discord, then right-click your name > Copy User ID.' },
  ],

  check({ webhook, userId }) {
    if (!webhook) return 'Add a webhook URL.';
    if (!URL.canParse(webhook) || !new URL(webhook).pathname.includes('/api/webhooks/')) return 'That is not a Discord webhook URL.';
    if (userId && !/^\d+$/.test(userId)) return 'A Discord user ID contains only digits. It is not your username.';
    return null;
  },

  // A card, built from Discord's message components.
  async send(config, item) {
    const version = item.version > 1 ? ` · v${item.version} (replaces v${item.version - 1})` : '';
    const heading = `### ${item.urgency === 'urgent' ? '🚨' : '🔔'} ${item.title}\n-# ${item.project}${version}`;
    const summary = truncate(item.summary, MAX_SUMMARY);
    const mention = config.userId ? `<@${config.userId}>` : '';

    // Text that does not fit in the card is attached whole instead.
    const room = MAX_TEXT - heading.length - summary.length - mention.length;
    const attached = [summary !== item.summary && item.summary, item.details.length > room && item.details].filter(Boolean).join('\n\n');
    const card = [text(heading), text(summary)];
    if (item.details && item.details.length <= room) card.push({ type: SEPARATOR }, text(item.details));
    if (attached) card.push({ type: FILE, file: { url: 'attachment://details.md' } });

    const form = new FormData();
    form.set('payload_json', JSON.stringify({
      flags: IS_COMPONENTS_V2,
      allowed_mentions: { parse: [], users: config.userId ? [config.userId] : [] },
      components: [{ type: CONTAINER, accent_color: COLORS[item.urgency], components: card }, ...(mention ? [text(mention)] : [])],
    }));
    if (attached) form.set('files[0]', new Blob([attached], { type: 'text/markdown' }), 'details.md');

    const response = await request('Discord', `${endpoint(config)}?wait=true&with_components=true`, { method: 'POST', body: form });
    return (await requireOk('Discord', response).json()).id;
  },

  async remove(config, id) {
    return isGone(await request('Discord', `${endpoint(config)}/messages/${id}`, { method: 'DELETE' }));
  },
};
