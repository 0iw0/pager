# Pager

Lets Claude Code reach you when there is something for you to do, so you can step away from a long session. Just ask, in your own words:

| You say | What happens |
|---|---|
| "Notify me when the inventory UI is ready to test" | A Discord message |
| "Page me when there is something to try" | A phone notification, silent if your phone is muted |
| "Page me urgently when the final version is done" | A phone alarm that repeats until you respond |

You choose which services each one uses: Discord, [Pushover](https://pushover.net) (paid, recommended for iPhone) or [ntfy](https://ntfy.sh) (free, best on Android).

Claude stays quiet about everything else. A newer message about the same thing replaces the older one, and it is cleared once you have responded in the session. (Pushover keeps old messages in its list.)

## Install

You need [Node.js](https://nodejs.org) 20 or newer. In a terminal:

```
claude plugin install pager --marketplace 0iw0/pager
```

This enables it in every project. To enable it only in some, run the command from a project folder with `--scope local` added, then `claude plugin enable pager@pager --scope local` in each further one.

Then start Claude Code and run `/pager:setup`. It opens a page in your browser where you connect Discord and your phone, choose what each is used for, and send tests.

## Commands

| Command | |
|---|---|
| `/pager:setup` | Change and test how Pager reaches you |
| `/pager:inbox` | Show every open item in full, to answer there |

## Stopping an alarm

Acknowledge it on the phone (**I'm up** in ntfy), or run `/pager:inbox`. Replying in the session also stops it, but only once Claude clears the item.

An alarm gives up after about half an hour. With ntfy, it also stops when the session closes or the computer sleeps.

## Privacy

- Discord gets notifications in full, and Pushover the title and summary. ntfy only gets the project name and title, because ntfy.sh is a public server.
- Settings, including secrets, and open items are stored unencrypted in `~/.pager`. Uninstalling does not delete it.

## Other harnesses

Pager is a standard MCP server, so other tools that run local MCP servers should be able to use it too:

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

`PAGER_PROJECT` is optional and sets the name shown in notifications. The commands are Claude Code only; elsewhere, ask the agent to "open Pager setup" or "show my Pager inbox".

## Development

`node --test` runs the tests, and `claude --plugin-dir .` loads the plugin from this folder. To add a way to reach you, see `src/channels/index.mjs`.

[MIT license](LICENSE)
