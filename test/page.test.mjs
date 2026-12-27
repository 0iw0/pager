import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { REPEAT_MS, createHarness, item, pause, until } from './harness.mjs';

let h;
beforeEach(async () => (h = await createHarness()));
afterEach(() => h.stop());
const page = { ...item, urgency: 'urgent' };

async function assertQuiet() {
  await pause(REPEAT_MS * 2); // Lets a repeat that is already under way finish.
  const { rings } = h;
  await pause(REPEAT_MS * 4);
  assert.equal(h.rings, rings);
}

test('a plain page is one normal phone notification', async () => {
  await h.call('notify', { ...item, urgency: 'page' });
  const [alert] = h.phone.values();
  assert.equal(alert.priority, 3);
  assert.deepEqual(alert.actions, []);
  await assertQuiet();
  assert.equal(h.rings, 1);
});

test('an urgent page rings repeatedly, leaving one alert on the phone and one Discord message', async () => {
  const { text } = await h.call('notify', page);
  assert.match(text, /Delivered: .*Phone \(ntfy\)/);
  await until(() => h.rings >= 3, 'it rang three times');
  await until(() => h.phone.size === 1, 'older alerts are removed');
  assert.equal(h.discord.size, 1);
  const [alert] = h.phone.values();
  assert.equal(alert.priority, 5);
  assert.equal(alert.title, '[MyGame] Inventory ready');
  assert.doesNotMatch(JSON.stringify(alert), /Drag and drop/); // Content stays off the public server.
});

test('the phone button stops the alarm but keeps the item open', async () => {
  await h.call('notify', page);
  const [{ actions: [button] }] = h.phone.values();
  await fetch(button.url, { method: button.method, body: button.body });
  await until(() => h.phone.size === 0, 'the alert is removed');
  await assertQuiet();
  assert.equal(h.discord.size, 1);
  assert.match((await h.call('list')).text, /Inventory ready/);
});

test('resolving stops the alarm', async () => {
  await h.call('notify', page);
  await h.call('resolve', { topic: page.topic });
  assert.equal(h.phone.size, 0);
  await assertQuiet();
});

test('a typed Pager command stops the alarm, a subagent report does not', async () => {
  await h.call('notify', page);
  await h.hook({ hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>done</task-notification>' });
  const { rings } = h;
  await until(() => h.rings >= rings + 2, 'it kept ringing');

  await h.hook({ hook_event_name: 'UserPromptExpansion', command_name: 'pager:inbox' });
  await until(() => h.phone.size === 0, 'the alert is removed');
  await assertQuiet();
});

test('a new page rings only for its own version', async () => {
  await h.call('notify', page);
  await h.call('notify', { ...page, title: 'Final version' });
  await until(() => h.rings >= 4, 'it kept ringing');
  assert.ok([...h.phone.values()].every(({ title }) => title === '[MyGame] Final version'));
});

test('a ntfy outage does not end the alarm', async () => {
  await h.call('notify', page);
  h.failing = true;
  await pause(REPEAT_MS * 3);
  h.failing = false;
  const { rings } = h;
  await until(() => h.rings > rings, 'it rang again');
});

test('the agent is told when a page cannot wake the user', async () => {
  h.settings.channels.ntfy.uses = [];
  h.saveSettings();
  assert.match((await h.call('notify', page)).text, /will not wake the user/);
});

test('ending the session ends the process despite an active page', async () => {
  await h.call('notify', page);
  assert.equal(await h.end(), 0);
});
