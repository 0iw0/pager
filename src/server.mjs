// MCP server over stdio (newline-delimited JSON-RPC), written without dependencies so that
// installing needs no build or npm step.
import { createInterface } from 'node:readline';
import { close, listOpen, publish, slug } from './inbox.mjs';
import { URGENCIES, channelsFor } from './settings.mjs';
import { openSetup } from './setup.mjs';

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `Reaches the user while they are away from this session, when there is something for them to do.

The user decides when. Only call \`notify\` for something they asked to be told about, in whatever words they use: "notify me when X is ready to test" or "ping me when" means urgency "notify"; "page me when" means urgency "page", a normal phone notification; asking for it to be urgent, loud, persistent or able to wake them ("page me loudly when", "wake me up when") means urgency "urgent", an alarm that repeats until they respond. A plain "page me" is never urgent, however important the work seems. Remember each request until its condition is truly met, then notify once. If work they asked to be told about cannot continue without them, notify about that as well, with the same urgency. Never notify about anything else, and never send routine progress.

Call \`resolve\` once the user has responded to a topic or it no longer matters.

Only the main session notifies; subagents report to it. The user responds here, not through the notification. Still write your normal message in the session, and carry on with other work.`;

// Said up front, because finding out at the first notification is too late: the user has left.
function instructions() {
  const missing = [];
  if (!channelsFor('notify').length) missing.push('"notify me"');
  if (!channelsFor('page').length) missing.push('"page me"');
  if (!channelsFor('urgent').some(({ channel }) => channel.alarm)) missing.push('"page me urgently" (no phone alarm)');
  if (!missing.length) return INSTRUCTIONS;
  return `${INSTRUCTIONS}\n\nPager is running, but when this session started the user had not set up: ${missing.join(', ')}. If they ask for one, or say they will, tell them right away to run /pager:setup (or offer your setup tool); it works as soon as they save. Otherwise do not mention it.`;
}

const TOOLS = [
  {
    name: 'notify',
    description:
      'Notify or page the user (Discord, phone) about something they asked to be told about. Each topic has one live message: using the same topic again replaces the older one, so reuse it for a newer version of the same thing.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Short stable name of the thing, e.g. "inventory-ui". No version numbers.' },
        urgency: {
          type: 'string',
          enum: URGENCIES,
          description: 'notify: a message. page: a phone notification. urgent: a loud alarm that repeats until they respond; only if they asked for that.',
        },
        title: { type: 'string', description: 'One line, understandable without context. The project name is added for you.' },
        summary: { type: 'string', description: '1-3 short sentences: what there is to do. Mention how many questions there are, if any.' },
        details: {
          type: 'string',
          description:
            'Optional Markdown, shown expandable: what to review, how to try it, numbered questions. Must stand alone, since the older version disappears: carry over questions that are still open.',
        },
      },
      required: ['topic', 'urgency', 'title', 'summary'],
    },
  },
  {
    name: 'resolve',
    description: 'Clear a topic from the user\'s Pager inbox and stop its alarm, once they have responded to it or it no longer matters.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] },
  },
  {
    name: 'list',
    description: 'List the open Pager inbox topics of this project with their full content.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'setup',
    description: 'Open Pager\'s settings page in the user\'s browser. Only when the user asks to set up or change Pager.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function openTopics() {
  return `Open topics: ${listOpen().map((item) => item.topic).join(', ') || 'none'}.`;
}

function requireText(args, names) {
  for (const name of names) {
    if (typeof args[name] !== 'string' || !args[name].trim()) throw new Error(`"${name}" must be a non-empty string.`);
  }
}

function requireTopic(args) {
  requireText(args, ['topic']);
  const topic = slug(args.topic);
  if (!topic) throw new Error('"topic" must contain letters or digits.');
  return topic;
}

function describeDelivery(urgency, { delivered, failures, alarm }) {
  const problems = [];
  if (failures.length) problems.push(`Failed: ${failures.join('; ')}.`);
  if (!delivered.length && !failures.length) problems.push(`No channel is set up for "${urgency}".`);
  if (delivered.length && urgency === 'urgent' && !alarm) problems.push('No phone alarm is set up, so this will not wake the user.');
  if (!problems.length) return `Delivered: ${delivered.join(', ')}.`;
  const sent = delivered.length ? `Delivered: ${delivered.join(', ')}.` : 'Saved to the inbox, but not delivered.';
  return `${sent} ${problems.join(' ')} Tell the user in the session (they can fix it with /pager:setup or your setup tool) and carry on; do not retry.`;
}

const HANDLERS = {
  async notify(args) {
    const topic = requireTopic(args);
    requireText(args, ['title', 'summary']);
    if (!URGENCIES.includes(args.urgency)) throw new Error(`"urgency" must be one of: ${URGENCIES.join(', ')}.`);
    const result = await publish({
      topic,
      urgency: args.urgency,
      title: args.title.trim(),
      summary: args.summary.trim(),
      details: typeof args.details === 'string' ? args.details.trim() : '',
    });
    return `${describeDelivery(args.urgency, result)} ${openTopics()}`;
  },
  async resolve(args) {
    const topic = requireTopic(args);
    const closed = await close(topic);
    return `${closed ? 'Resolved.' : `"${topic}" was not open.`} ${openTopics()}`;
  },
  async list() {
    const items = listOpen();
    if (!items.length) return 'The inbox is empty.';
    return items
      .map((item) =>
        [
          `# ${item.title}`,
          `topic: ${item.topic} | version: ${item.version} | sent: ${new Date(item.at).toLocaleString()}`,
          item.summary,
          item.details,
        ].filter(Boolean).join('\n\n'),
      )
      .join('\n\n---\n\n');
  },
  async setup() {
    return `The settings page should now be open in the user's browser. If not, they can open: ${await openSetup()}`;
  },
};

async function callTool({ name, arguments: args }) {
  try {
    if (!Object.hasOwn(HANDLERS, name)) throw new Error(`Unknown tool: ${name}`);
    return { content: [{ type: 'text', text: await HANDLERS[name](args ?? {}) }] };
  } catch (error) {
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
}

async function handle({ method, params }) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'pager', version: '1.0.0' },
        instructions: instructions(),
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      return callTool(params ?? {});
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

function send(message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

// When the session ends, stdin closes and the process ends by itself: repeating pages and the
// settings page do not keep it alive. (process.exit could cut off a delivery under way.)
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (message.id === undefined || !message.method) return; // Notifications need no answer.
  try {
    send({ id: message.id, result: await handle(message) });
  } catch (error) {
    send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } });
  }
});
