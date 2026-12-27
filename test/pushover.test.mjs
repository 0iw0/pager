import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { REPEAT_MS, createHarness, item, pause } from './harness.mjs';

let h;
beforeEach(async () => (h = await createHarness({ pushover: ['page', 'urgent'] })));
afterEach(() => h.stop());
const urgent = { ...item, urgency: 'urgent' };
const paths = () => h.pushover.map(({ path }) => path);

test('a plain page has normal priority, so it respects a muted phone', async () => {
  assert.match((await h.call('notify', { ...item, urgency: 'page' })).text, /^Delivered: Phone \(Pushover\)\./);
  const [message] = h.pushover;
  assert.equal(message.title, '[MyGame] Inventory ready');
  assert.equal(message.priority, undefined);
  assert.equal(message.sound, undefined);
  await h.call('resolve', { topic: item.topic });
  assert.equal(h.pushover.length, 1); // There is no alarm to stop.
});

test('an urgent page is sent once and left to Pushover to repeat', async () => {
  h.settings.channels.pushover.sound = 'alien';
  h.saveSettings();
  await h.call('notify', urgent);
  await pause(REPEAT_MS * 3);
  assert.equal(h.pushover.length, 1);
  const { priority, retry, expire, sound } = h.pushover[0];
  assert.deepEqual({ priority, retry, expire, sound }, { priority: '2', retry: '30', expire: '1500', sound: 'alien' });
});

test('an urgent page uses a long sound unless another is chosen', async () => {
  await h.call('notify', urgent);
  assert.equal(h.pushover[0].sound, 'echo');
});

test('resolving or replacing an urgent page stops its alarm', async () => {
  await h.call('notify', urgent);
  await h.call('notify', { ...item, urgency: 'page' });
  assert.deepEqual(paths(), ['/1/messages.json', '/1/messages.json', '/1/receipts/r1/cancel.json']);
  await h.call('notify', urgent);
  await h.call('resolve', { topic: item.topic });
  assert.equal(paths().at(-1), '/1/receipts/r2/cancel.json');
});

test('a typed Pager command stops the alarm even after the session has ended', async () => {
  await h.call('notify', urgent);
  await h.end();
  await h.hook({ hook_event_name: 'UserPromptExpansion', command_name: 'pager:inbox' });
  assert.equal(paths().at(-1), '/1/receipts/cancel_by_tag/pager.json');
});

test('a rejected key is explained', async () => {
  h.settings.channels.pushover.token = 'x'.repeat(30);
  h.saveSettings();
  assert.match((await h.call('notify', urgent)).text, /not delivered\. Failed: Pushover answered HTTP 400 \(application token is invalid\)/);
});
