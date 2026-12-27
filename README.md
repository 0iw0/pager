# Pager

Lets Claude Code reach you when there is something for you to do, so you can step away from a long session.

You decide when, by saying so in the session, in your own words:

> **Notify me** when the inventory UI is ready to test
>
> **Page me** when the final version is done

| You say | What happens |
|---|---|
| "notify me when..." | A Discord message |
| "page me when..." | A Discord message, plus a phone alarm that repeats every minute until you respond |

There is no special syntax: "ping me" or "wake me up" work too. Claude stays quiet about everything else.

Pager is an inbox, not a log. Each topic has one live message: a newer version replaces the older one, and it disappears once you have responded in the session.

## Install

You need Claude Code and [Node.js](https://nodejs.org) 20 or newer. In a terminal:

```
claude plugin install pager --marketplace 0iw0/pager
```

Add `--scope local` to enable it only for the project folder you are in.

Then start Claude Code and run:

```
/pager:setup
```

This opens a settings page in your browser, where you connect Discord and your phone, choose what each is used for, and send tests.

## Commands

| Command | |
|---|---|
| `/pager:setup` | See, change and test how Pager reaches you |
| `/pager:inbox` | Show every open item in full. Answer there, and Claude clears what you answered |

## Stopping an alarm

Tap **I'm up** on the phone, run `/pager:inbox`, or reply so that Claude clears the item. An ordinary message alone does not stop it, because Claude Code cannot tell your messages from those of its own subagents. After the button is tapped, it can take up to a minute to register.

An alarm rings at most 30 times. It only repeats while the session is open and the computer is awake.

## Good to know

- Settings, including secrets, are stored unencrypted in `~/.pager` on your computer, readable by programs running as you.
- What Claude writes in a notification is sent to Discord. The phone alarm only gets the project name and title, because ntfy.sh is a public server.
- ntfy.sh is free, with a daily limit of 250 messages. A page that rings all 30 times uses about 60.
- If delivery fails, the item is still saved and `/pager:inbox` shows it.
- Claude can notify you, clear items and read the inbox without a permission prompt, so a notification is never held up while you are away.
- Pager can also notify you when a permission prompt is left unanswered. This is off until you turn it on in the settings.
- Open items are stored in a folder per project under `~/.pager/projects` and deleted once resolved. Uninstalling does not delete `~/.pager`.

## Other harnesses

Pager is a standard MCP server, so other tools that run local MCP servers should be able to use it with the same settings. Most accept a configuration like this:

```json
{
  "mcpServers": {
    "pager": {
      "command": "node",
      "args": ["/path/to/pager/src/server.mjs"],
      "env": { "PAGER_PROJECT": "MyGame" }
    }
  }
}
```

`PAGER_PROJECT` is optional and sets the name shown in notifications. The commands and permission pings are Claude Code only; elsewhere, ask the agent to "open Pager setup" or "show my Pager inbox".

## Development

- `node --test` runs the tests. `claude --plugin-dir .` loads the plugin from this folder.
- To add a way to reach you, add a module to `src/channels` and list it in `index.mjs`. The settings page adapts to it.
