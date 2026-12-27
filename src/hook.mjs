// Claude Code hook. Pings while a permission prompt is left unanswered, and silences pages
// when the user runs a Pager command. Always exits 0 and prints nothing: it must never
// affect the session.
import { close, publish, silence, slug } from './inbox.mjs';
import { loadSettings } from './settings.mjs';

try {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const event = JSON.parse(input);
  const topic = `waiting-${slug(event.session_id)}`;

  if (event.hook_event_name === 'Notification') {
    if (loadSettings().pingWhenWaiting) {
      await publish({
        topic,
        urgency: 'notify',
        title: 'Claude is waiting for you',
        summary: event.message || 'A prompt in the session needs your answer.',
        hidden: true,
      });
    }
  } else {
    // This event also fires when subagents report back and on scheduled prompts, so an
    // ordinary prompt does not prove the user is awake. A typed Pager command does.
    if (event.hook_event_name === 'UserPromptSubmit' && /^\s*\/pager:/.test(event.prompt)) silence();
    await close(topic);
  }
} catch {
  // Nothing useful can be done here.
}
