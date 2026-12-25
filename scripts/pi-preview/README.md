# Pi tab preview

Renders the real `PiPaneView` with fixed conversations, without Tauri and without
a Pi process. Nothing in `src/` imports it and `pnpm build` does not include it.

## Look at it in a browser

```sh
pnpm vite --config scripts/pi-preview/vite.config.ts
```

Open <http://127.0.0.1:5198/scripts/pi-preview/index.html?state=work&theme=catppuccin>.
Vite prints another port if 5198 is taken.

| Parameter | Values | Default |
| --- | --- | --- |
| `state` | `empty` `talk` `work` `running` `failed` `question` `queued` `compacting` `retrying` `exited` `sequence` `sequence-long` `sequence-subagents` `lanes` `subagents` `status` `long` `wide` `heavy` `backlog` `stream` | `talk` |
| `theme` | the ID of a built-in theme | `terax-default` |
| `mode` | `dark` `light` | `dark` |
| `width` | width of the pane in pixels | `1100` |
| `dialog` | for `question`: `select` `confirm` `input` `editor` | `select` |
| `click` | a CSS selector; every match is clicked. Repeat it to click again in what the first click opened | |

The width applies to a wrapper, so media queries still see the window. In a
screenshot narrower than 500 px the rest of the window stays empty.

Three states are worst cases: `wide` (a branch of 200 characters, words without
spaces, a table of 12 columns, right-to-left text, emoji), `heavy` (40 tool calls
in one group, one with 5 MB of output) and `backlog` (30 queued messages). In
every state the page logs an error if the content is wider than the pane.

`stream` plays a long answer below 100 finished blocks, one render every 32 ms as
in the app. At the end `#stream-result` in the top right corner shows how often
React committed and how long the renders took.

## Take screenshots and measure

`shoot.mjs` starts its own server and stops it at the end. It drives the
installed Edge; set `EDGE_PATH` for another Chromium browser.

```sh
# One PNG for each combination: <state>-<theme>-<mode>-<width>.png
node scripts/pi-preview/shoot.mjs --out /tmp/pi --states talk,work \
  --themes catppuccin,terax-default --modes dark,light --widths 1100,380

# With every work group open; the suffix is added to the file name
node scripts/pi-preview/shoot.mjs --out /tmp/pi --states work \
  --click '[class*="group/activity"] > button' --suffix open

# Commits and render time of `stream`, three times
node scripts/pi-preview/shoot.mjs --measure 3
```

`--height` (default 900) and `--dialog` exist too. The command prints each file
and ends with code 1 if a page logged an error, a selector matched nothing or a
file is missing. The time in a screenshot of `stream` is always 0 ms, because
screenshots use a virtual clock; use `--measure` for the figures.
