import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createHarness, item } from './harness.mjs';

let h, api;
beforeEach(async () => {
  h = await createHarness({});
  const url = new URL((await h.call('setup')).text.match(/http:\S+/)[0]);
  api = async (action, body = {}, key = url.hash.slice(1)) => {
    const response = await fetch(new URL(action, url.origin), { method: 'POST', headers: { 'x-pager-key': key }, body: JSON.stringify(body) });
    return { status: response.status, ...(await response.json()) };
  };
});
afterEach(() => h.stop());

test('changes apply to the running session', async () => {
  assert.match((await h.call('notify', item)).text, /No channel is set up for "notify"/);
  h.settings.channels.discord.uses = ['notify'];
  assert.deepEqual((await api('save', h.settings)).problems, {});
  assert.match((await h.call('notify', item)).text, /^Delivered: Discord\./);
  assert.deepEqual((await api('load')).channels[0].uses, ['notify']);
});

test('invalid settings are explained and not saved', async () => {
  const bad = structuredClone(h.settings);
  bad.channels.discord = { uses: ['notify'], webhook: 'https://example.com', userId: '' };
  assert.match((await api('save', bad)).problems.discord, /not a Discord webhook/);
  assert.deepEqual((await api('load')).channels[0].uses, []);
});

test('a channel that is off may be incomplete, and a topic is suggested', async () => {
  const empty = { channels: { discord: { uses: [] }, ntfy: { uses: [] } } };
  assert.deepEqual((await api('save', empty)).problems, {});
  const topic = (await api('load')).channels.find(({ id }) => id === 'ntfy').fields[0].value;
  assert.match(topic, /^pager-[a-z2-9]{12}$/);
});

test('each test uses its own urgency', async () => {
  h.settings.channels.pushover.uses = ['urgent'];
  await api('save', h.settings);
  assert.deepEqual((await api('test', { urgency: 'page' })).delivered, []);
  assert.deepEqual((await api('test', { urgency: 'urgent' })).delivered, ['Phone (Pushover)']);
});

test('a test message is sent and can be removed', async () => {
  h.settings.channels.discord.uses = ['notify'];
  await api('save', h.settings);
  assert.deepEqual((await api('test', { urgency: 'notify' })).delivered, ['Discord']);
  assert.equal(h.discord.size, 1);
  await api('stop');
  assert.equal(h.discord.size, 0);
});

test('a recently used settings page does not keep the process alive', async () => {
  await api('load');
  const started = Date.now();
  assert.equal(await h.end(), 0);
  assert.ok(Date.now() - started < 1500);
});

test('requests without the key are refused', async () => {
  assert.equal((await api('load', {}, 'wrong')).status, 403);
});
