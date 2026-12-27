---
name: inbox
description: Show everything currently waiting for the user's review or answer.
disable-model-invocation: true
allowed-tools: mcp__plugin_pager_inbox__list
---

Call the `list` tool of the pager `inbox` MCP server, then show me the open items.

- Number them so I can answer by number, and give each in full, including every question.
- If you know an item is out of date or already answered, say so instead of repeating it.
- Do not start other work because of this command. If nothing is open, say so in one line.

When I respond to an item, call `resolve` for its topic.
