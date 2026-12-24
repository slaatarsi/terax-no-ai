# Redesign of the Pi tab

The Pi tab (`src/modules/pi/`) became a quiet workspace: one centred column, tool
calls that read as lines instead of boxes, one place that says what Pi is doing,
and a status bar for everything about the session. Only the interface changed;
Pi, its RPC commands and the Rust side did not.

## Before and after

The `catppuccin` theme, dark. The names are `<state>-<theme>-<mode>-<width>`;
`-open` has the work groups open.

| State | Before | After |
| --- | --- | --- |
| Running | ![Running, before](before/running-catppuccin-dark-1100.png) | ![Running, after](after/running-catppuccin-dark-1100.png) |
| Question | ![Question, before](before/question-catppuccin-dark-1100.png) | ![Question, after](after/question-catppuccin-dark-1100.png) |
| Answer | ![Answer, before](before/talk-catppuccin-dark-1100.png) | ![Answer, after](after/talk-catppuccin-dark-1100.png) |
| Finished work | ![Finished work, before](before/work-catppuccin-dark-1100.png) | ![Finished work, after](after/work-catppuccin-dark-1100.png) |
| Finished work, groups open | ![Finished work, groups open, before](before/work-catppuccin-dark-1100-open.png) | ![Finished work, groups open, after](after/work-catppuccin-dark-1100-open.png) |
| Finished work, 380 px | ![Finished work, 380 px, before](before/work-catppuccin-dark-380.png) | ![Finished work, 380 px, after](after/work-catppuccin-dark-380.png) |
| Status bar | ![Status bar, before](before/status-catppuccin-dark-1100.png) | ![Status bar, after](after/status-catppuccin-dark-1100.png) |
| Status bar, 380 px | ![Status bar, 380 px, before](before/status-catppuccin-dark-380.png) | ![Status bar, 380 px, after](after/status-catppuccin-dark-380.png) |

[`scripts/pi-preview`](../../scripts/pi-preview/README.md) describes the states and
takes the screenshots:

```sh
S="node scripts/pi-preview/shoot.mjs --themes catppuccin --out docs/chat-redesign/after"
$S --states running,question
$S --states talk --height 1600
$S --states work,status --widths 1100,380
$S --states work --click '[class*="group/activity"] > button' --suffix open
```

## What changed

| Part | Components |
| --- | --- |
| Header: project, branch, worktrees, session history, menu | `PiHeader`, `PiGitContext` |
| Messages: card for the user, model name, copy buttons, Markdown | `PiMessage`, `PiCopyButton` |
| Work: groups, tool rows, failures, durations | `PiActivity`, `PiToolRow` |
| Scrolling: "New activity", queued messages by kind | `PiConversationView` |
| What Pi does now | `PiAgentActivity` |
| Questions | `PiDialog` |
| Prompt box: model, effort, images, commands | `PiPromptBox`, `PiAttachments`, `PiSuggestionList` |
| Status bar: state, context, MCP, limits, details | `PiStatusBar`, `PiMcpMenu` |
| Sequence card, bar and preview: colors and column | `PiSequenceCard`, `PiSequenceBar`, `PiSequencePreview` |
| Colors derived from the theme | `--pi-*`, `--success`, `--warning` in `globals.css` |

## Decisions

- The chat follows the active theme. The requested palette is an optional theme.
- Pi reports no phases, no approval state per tool, no separate error output and no
  message times, so none is shown. Approvals are questions from extensions.
- Messages sent while Pi works always steer. Follow-ups are only displayed.
- User messages can be copied. Editing and resending would need RPC commands that
  the tab does not use.
- Older replies stay collapsed, and a reply taller than the view stops at its first
  line, as before.
- Long output is cut in the view. Copying gives all of it.

## Rendering of a streamed answer

`node scripts/pi-preview/shoot.mjs --measure 3`: the `stream` state, a long answer
below 100 finished blocks, 1100 px wide, `terax-default` dark, development build.
Both versions ran on the same machine, one after the other.

| Run | Before (`caf96da`) | After |
| --- | --- | --- |
| 1 | 290 commits, 612 ms | 291 commits, 684 ms |
| 2 | 290 commits, 631 ms | 291 commits, 670 ms |
| 3 | 290 commits, 630 ms | 291 commits, 671 ms |

The total grew by about 8%. The Markdown itself takes the same time (about 420 ms);
the rest is the larger prompt box, which is drawn again with each update, and the
new header. The first measurement was 11% above the old version, so the activity
line and the copy button of a reply no longer render with every bit of text.

The figures depend on the machine and what else it does: the old version took 1094,
1094 and 1105 ms when it was first measured. Only compare runs made together.

## Known limits

- The conversation is not virtualized. The preview draws 300 turns, but
  scrolling through them was not measured.
- Right-to-left paragraphs read correctly, but the bullets of their lists and the
  rest of the interface stay left to right.
- A question shows its state in the activity line, the prompt box and the status bar.
- Each copy button has its own status region for "Copied", so Pi's activity line is
  not the only one in the pane.
- A list of many queued messages scrolls with the conversation; it is not shortened.
