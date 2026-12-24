<div align="center">
  <img src="public/logo.png" width="144" height="144" alt="Terax" />
  <h1>Terax</h1>
  <p><strong>A lightweight terminal with a folder explorer and Git tracking. No built-in AI agents.</strong></p>
  <p><a href="https://github.com/slaatarsi/terax-no-ai">Fork repository</a> · <a href="docs/README.md">Documentation</a> · <a href="https://github.com/crynta/terax-ai">Original project</a></p>
</div>

[简体中文](docs/readme/README.zh-CN.md) | [Español](docs/readme/README.es.md) | [Deutsch](docs/readme/README.de.md) | [Français](docs/readme/README.fr.md) | [日本語](docs/readme/README.ja.md) | [한국어](docs/readme/README.ko.md) | [Português](docs/readme/README.pt-BR.md) | [Polski](docs/readme/README.pl.md) | [Русский](docs/readme/README.ru.md) | [Bahasa Indonesia](docs/readme/README.id.md) | [हिन्दी](docs/readme/README.hi.md)

## About this fork

This version of **Terax** is forked from [crynta/terax-ai](https://github.com/crynta/terax-ai) and modified to remove built-in AI and agent integrations. Credit for the original project goes to Crynta and the upstream contributors. This fork is maintained separately; upstream websites, releases, and community channels do not represent this version.

The focus is simple: **a terminal, a folder explorer, and Git tracking**. There is no built-in AI chat, agent orchestration, provider configuration, AI autocomplete, or voice input. Ordinary CLI programs can still be run manually in the terminal.

If you have installed the [Pi](https://pi.dev) coding agent yourself, Terax can open it in a terminal or show it in an optional [Pi tab](#pi-tab). Terax still ships no AI, provider settings, or API keys.

Existing conversations, saved provider settings, credentials, and external agent configurations from earlier installations are not loaded or deleted. Previously installed external hooks are not automatically uninstalled.

## Features

- **Terminal:** tabs, horizontal and vertical splits, native shells, search, links, true color, block-based command input, and restored workspace layouts.
- **Folder explorer:** browse folders, search files, rename and manage files, and see live filesystem changes and Git decorations.
- **Git tracking:** working-tree status, diffs, stage/unstage, commits, push, branch display, and history with a commit graph.
- **Retained utilities:** code editing with optional language-server support, Markdown and media viewing, local web previews, themes, and background customization. These are supporting features, not AI integrations.
- **Platforms:** macOS, Linux, Windows, and WSL workspace support. Platform and installer validation limits are documented in the [release-readiness guide](docs/architecture/ghostty-release-readiness.md).

Built with Tauri 2, Rust, `portable-pty`, libghostty-vt WASM, React 19, and TypeScript. WebGPU is the default terminal renderer, with a WebGL fallback. No telemetry or Terax account is required.

## Pi tab

A Pi tab is an optional graphical view of the Pi you installed. Terax runs it as a separate process with `pi --mode rpc` and shows its messages, tool calls, and questions. Models, keys, and settings stay in Pi. Open a tab from the Pi menu, which also has terminal versions of its entries, or from the command palette, or choose **Resume session...** to continue an earlier session of the current folder. In the prompt box, type `/` for commands, prompts, and skills, or `@` for files and folders. Of Pi's built-in commands, only `/model`, `/new`, `/compact`, and `/name` work in a Pi tab. The header shows the project and git branch; its worktree menu opens another worktree of the repository in a new Pi tab, and its buttons open the saved sessions of the folder, start a new session, or compact the conversation. Between your prompt and the answer, one line sums up Pi's tool calls and thinking, with failed calls and links to the files it changed below it; click it for the details, or turn on **Settings > General > Show all work** to keep them open.

The line above the prompt box says what Pi is doing now. The prompt box holds the model and effort menus and takes images: paste them or choose **Add images**. A message you send while Pi works steers the current run; Escape stops it and puts messages that were still waiting back into the box. The status bar below shows the state of the session, how full the context is, and account limits that are nearly used up; its info button lists all token, cost, and extension figures. The tab follows the active theme.

If Pi has the Pi Sequence extension, a run of `/sequence` appears as a card with each spec's state, time, and failure. While a run is unfinished, a bar above the prompt box shows its progress, with buttons to pause, stop, retry, skip, or resume.

If Pi has the `pi-mcp-adapter` extension, the **MCP** button in the status bar, or `/mcp-settings`, opens a menu that turns MCP servers on and off for this project. Choose **Apply** to make all changes at once; this reloads Pi's extensions and keeps the conversation.

Custom screens from Pi extensions open in a popup over the conversation. For this, Terax loads a small helper extension into the Pi of the tab; your Pi settings are not changed. The text a command reports appears in the conversation. If a command needs a real terminal, choose **Open in terminal** below it: Terax starts Pi with the same profile in a new terminal tab, without a saved session, and types the command for you to send.

Limits:

- Pi tabs are not available in WSL workspaces.
- Extensions that open their screen only in a terminal show text at most. Use **Open in terminal** for those.
- Live widgets that extensions draw themselves, such as Sequence's progress display, are not shown. Widgets made of plain text are.
- Command output is not part of Pi's history. It is gone after a restart or `/new`.
- Pi tabs are not restored after Terax restarts. Resume the session instead.
- A project not yet trusted in Pi loads without its project resources until you run Pi there once in a terminal.
- Do not open one session in two places: two Pi processes writing to it can damage the session file. Terax switches to a Pi tab that already has the session, but it cannot detect a Pi running in a terminal.

## Screenshots

Screenshots are inherited from upstream and may not exactly match this fork's current UI.

![Terminal](docs/terminal.png)
![Folder explorer and source control](docs/source-control.png)

## Installation and updates

Build this fork from source using the instructions below. Do not use upstream installers, `terax-bin`, or the upstream Nix package expecting this AI-free version. No fork-specific signed installer or release availability is guaranteed here.

This fork has no updater: it never checks for, offers, or installs upstream releases. To update on Windows, run `pnpm release:local` in your checkout. An app installed from such a build then offers the new one under Settings > About > Install update. Nothing is downloaded.

Windows shell detection uses `pwsh.exe`, then `powershell.exe`, then `cmd.exe`. Windows Explorer integration is implemented, but signed-install acceptance remains pending; see [Windows Explorer integration](docs/architecture/windows-explorer.md).

## Build from source

Prerequisites: Rust stable, Node 22+, [pnpm](https://pnpm.io), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform. Windows shell-extension build requirements are in the [integration guide](docs/architecture/windows-explorer.md).

```bash
git clone https://github.com/slaatarsi/terax-no-ai.git
cd terax-no-ai
pnpm install
pnpm tauri dev
# Production bundle:
pnpm tauri build
```

## Checks

```bash
pnpm lint
pnpm check-types
pnpm test
cd src-tauri
cargo clippy --all-targets --locked -- -D warnings
cargo nextest run --locked
# Without nextest: cargo test --locked
```

## Documentation and contributions

- [Contributor documentation](docs/README.md)
- [Architecture source of truth](TERAX.md)
- [Contributing](CONTRIBUTING.md)
- [Fork direction](ROADMAP.md)
- [Security](SECURITY.md)

Report fork-specific issues and submit pull requests in [slaatarsi/terax-no-ai](https://github.com/slaatarsi/terax-no-ai), not the upstream project.

## License and attribution

[Apache-2.0](LICENSE). This fork retains the original project's license and third-party notices. See [crynta/terax-ai](https://github.com/crynta/terax-ai) for the original project. Upstream signing sponsorship and release assurances do not automatically apply to fork builds.
