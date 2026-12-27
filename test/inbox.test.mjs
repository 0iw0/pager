import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createHarness, item } from './harness.mjs';

let h;
beforeEach(async () => (h = await createHarness()));
afterEach(() => h.stop());
const messages = () => [...h.discord.values()];

test('a newer version replaces the older message', async () => {
  await h.call('notify', { ...item, details: 'old' });
  const { text } = await h.call('notify', { ...item, topic: 'Inventory UI', details: '1. Which colour?' });

  assert.equal(messages().length, 1);
  const [message] = messages();
  assert.match(message.content, /Inventory ready\n-# MyGame · v2 \(replaces v1\)\n/);
  assert.match(message.content, /<@42>/);
  assert.match(message.content, /\n1\. Which colour\?\n/);
  assert.equal(message.details, undefined);
  assert.equal(text, 'Delivered: Discord. Open topics: inventory-ui.');
  assert.equal(h.rings, 0);
});

test('parallel notifications on one topic leave one message', async () => {
  await Promise.all([1, 2, 3].map((n) => h.call('notify', { ...item, title: `Take ${n}` })));
  assert.equal(messages().length, 1);
  assert.match(messages()[0].content, /Take 3/);
});

test('resolve removes the message and its stored file, and the topic starts over', async () => {
  await h.call('notify', item);
  assert.equal((await h.call('resolve', { topic: 'inventory-ui' })).text, 'Resolved. Open topics: none.');
  assert.equal(messages().length, 0);
  assert.deepEqual(h.storedTopics(), []);
  assert.match((await h.call('resolve', { topic: 'inventory-ui' })).text, /was not open/);

  await h.call('notify', item);
  assert.doesNotMatch(messages()[0].content, /· v/);
});

test('a resolved item is kept until its message could be removed', async () => {
  await h.call('notify', item);
  h.failing = true;
  await h.call('resolve', { topic: item.topic });
  assert.equal(h.storedTopics().length, 1);

  h.failing = false;
  await h.call('notify', { ...item, topic: 'other' });
  assert.equal(messages().length, 1);
  assert.deepEqual(h.storedTopics(), ['other.json']);
});

test('the agent learns at the start what cannot reach the user', async () => {
  const instructions = async () => (await h.request('initialize', {})).result.instructions;
  assert.doesNotMatch(await instructions(), /had not set up/);
  h.settings.channels.ntfy.uses = ['page'];
  h.saveSettings();
  assert.match(await instructions(), /had not set up: "page me urgently" \(no phone alarm\)\./);
});

test('the hook approves Pager tools', async () => {
  const { code, output } = await h.hook({ hook_event_name: 'PreToolUse', tool_name: 'mcp__plugin_pager_inbox__notify' });
  assert.equal(code, 0);
  assert.equal(JSON.parse(output).hookSpecificOutput.permissionDecision, 'allow');
});

test('an outage keeps the item and cleans up the old message afterwards', async () => {
  await h.call('notify', item);
  h.failing = true;
  const failed = await h.call('notify', { ...item, title: 'Second' });
  assert.equal(failed.isError, false);
  assert.match(failed.text, /not delivered\. Failed: Discord answered HTTP 500/);
  assert.match((await h.call('list')).text, /# Second/);

  h.failing = false;
  await h.call('notify', { ...item, title: 'Third' });
  assert.equal(messages().length, 1);
  assert.match(messages()[0].content, /Third/);
});

test('oversized text fits the Discord limit and is kept whole in the attachment', async () => {
  const summary = 'x'.repeat(3000);
  await h.call('notify', { ...item, title: 't'.repeat(500), summary });
  assert.ok(messages()[0].content.length <= 4000);
  assert.match(messages()[0].content, /<@42>$/);
  assert.equal(messages()[0].details, summary);
  assert.equal(messages()[0].shownFile, 'attachment://details.md');
});

test('details too long for the card are attached whole', async () => {
  const details = 'y'.repeat(3950);
  await h.call('notify', { ...item, details });
  assert.ok(messages()[0].content.length <= 4000);
  assert.equal(messages()[0].details, details);
  assert.equal(messages()[0].shownFile, 'attachment://details.md');
});

test('the card color shows the urgency', async () => {
  for (const urgency of ['notify', 'page', 'urgent']) await h.call('notify', { ...item, topic: urgency, urgency });
  assert.equal(new Set(messages().map(({ color }) => color)).size, 3);
});

test('state survives a restart', async () => {
  await h.call('notify', { ...item, details: 'Try the bag.' });
  assert.equal(await h.end(), 0);
  h.start();
  assert.match((await h.call('list')).text, /Try the bag\./);
});

test('bad input is reported to the agent', async () => {
  assert.equal((await h.call('notify', { ...item, urgency: 'loud' })).isError, true);
  assert.equal((await h.call('notify', { ...item, summary: '' })).isError, true);
  assert.equal((await h.call('resolve', {})).isError, true);
  assert.equal((await h.request('nope')).error.code, -32601);
});

test('the permission ping posts once, stays out of the inbox, and clears itself', async () => {
  const waiting = { hook_event_name: 'Notification', message: 'Claude needs your permission' };
  await h.hook(waiting);
  assert.deepEqual(await h.hook(waiting), { code: 0, output: '' });
  assert.equal(messages().length, 1);
  assert.equal((await h.call('list')).text, 'The inbox is empty.');

  await h.hook({ hook_event_name: 'Stop' });
  assert.equal(messages().length, 0);
});

test('the permission ping is off by default and never fails the session', async () => {
  delete h.settings.pingWhenWaiting;
  h.saveSettings();
  await h.hook({ hook_event_name: 'Notification' });
  assert.equal(messages().length, 0);
  assert.deepEqual(await h.hook('not json'), { code: 0, output: '' });
});
