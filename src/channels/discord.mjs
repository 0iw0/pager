import { isGone, request, requireOk, truncate } from '../http.mjs';

const MAX_CONTENT = 2000;
const MAX_SUMMARY = 1500;
const SUPPRESS_EMBEDS = 1 << 2;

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

  async send(config, item) {
    const version = item.version > 1 ? ` · v${item.version}${item.replaces ? ` (replaces v${item.replaces})` : ''}` : '';
    const heading = `${item.urgency === 'page' ? '🚨' : '🔔'} **[${item.project}] ${item.title}**${version}`;
    const mention = config.userId ? `<@${config.userId}>` : '';
    const content = [heading, truncate(item.summary, MAX_SUMMARY), mention].filter(Boolean).join('\n');

    const form = new FormData();
    form.set('payload_json', JSON.stringify({
      content: truncate(content, MAX_CONTENT),
      allowed_mentions: { parse: [], users: config.userId ? [config.userId] : [] },
      flags: SUPPRESS_EMBEDS,
    }));
    // A summary too long for the message is kept whole in the attachment.
    const details = [item.summary.length > MAX_SUMMARY && item.summary, item.details].filter(Boolean).join('\n\n');
    if (details) form.set('files[0]', new Blob([details], { type: 'text/markdown' }), 'details.md');

    const response = await request('Discord', `${endpoint(config)}?wait=true`, { method: 'POST', body: form });
    return (await requireOk('Discord', response).json()).id;
  },

  async remove(config, id) {
    return isGone(await request('Discord', `${endpoint(config)}/messages/${id}`, { method: 'DELETE' }));
  },
};
