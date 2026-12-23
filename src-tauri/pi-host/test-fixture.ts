// Loaded only by the ignored Rust test that runs the real Pi.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const runtime = ((globalThis as any)[Symbol.for("pi-sequence.runtime")] ??= {
  running: false,
  control: { pauseRequested: false, stopRequested: false },
});

export default function (pi: ExtensionAPI) {
  pi.registerCommand("fake-sequence", {
    description: "Set the status of a sequence run with one spec",
    handler: async (status) => {
      runtime.running = status === "running";
      runtime.state = {
        id: "run",
        template: "implement",
        status,
        createdAt: "2026-01-01T00:00:00.000Z",
        // Changes with every save, which alone is no reason for a report.
        updatedAt: runtime.running ? new Date().toISOString() : "2026-01-02",
        config: { stopOnFailure: true },
        tasks: [{ id: "01-a", rel: "specs/01-a.md", status, attempts: 1 }],
      };
    },
  });

  pi.registerCommand("fake-mcp", {
    description: "Report one MCP server with this status, or none",
    handler: async (status) => {
      const server = { name: "a b", status, toolCount: 2, disabled: false };
      pi.events.emit("pi-mcp-adapter/status/v1", {
        version: 1,
        servers: status ? [server] : [],
      });
    },
  });

  pi.registerCommand("screen", {
    description: "Open a test screen: inline, overlay or error",
    handler: async (kind, ctx) => {
      const { ui } = ctx;
      let disposed = 0;
      const outcome = await ui
        .custom(
          async (_tui, _theme, _keybindings, done) => {
            if (kind === "error") throw new Error("boom");
            let keys = "";
            return {
              render: (width: number) => [`width=${width} keys=${keys}`],
              handleInput(data: string) {
                keys += data;
                if (data === "q") done(keys);
              },
              invalidate() {},
              dispose() {
                disposed++;
              },
            };
          },
          kind === "overlay" ? { overlay: true } : undefined,
        )
        .then(
          (result) => `result=${result}`,
          (error) => `error=${error.message}`,
        );
      // Inline screens are disposed around the time custom() resolves.
      await new Promise((resolve) => setTimeout(resolve, 50));
      ui.notify(`${outcome} disposed=${disposed}`);
    },
  });
}
