// Claude Code hook. Approves Pager's own tools, pings while a permission prompt is left
// unanswered, and silences alarms when the user runs a Pager command. Always exits 0 and
// prints nothing but the approval: it must never disturb the session.
import { close, publish, silence, slug } from './inbox.mjs';
import { loadSettings } from './settings.mjs';

try {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const event = JSON.parse(input);
  const topic = `waiting-${slug(event.session_id)}`;

  if (event.hook_event_name === 'PreToolUse') {
    // Otherwise the first notification waits for approval from a user who has already left.
    // hooks.json limits this to notify, resolve and list.
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } }));
  } else if (event.hook_event_name === 'Notification') {
    if (loadSettings().pingWhenWaiting) {
      await publish({
        topic,
        urgency: 'notify',
        title: 'Claude is waiting for you',
        summary: event.message || 'A prompt in the session needs your answer.',
        hidden: true,
      });
    }
  } else if (event.hook_event_name === 'UserPromptExpansion') {
    // Only a typed command proves the user is awake: UserPromptSubmit also fires when
    // subagents report back and on scheduled prompts.
    await silence();
  } else {
    await close(topic);
  }
} catch {
  // Nothing useful can be done here.
}
