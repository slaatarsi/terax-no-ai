// Loaded only by the ignored Rust test that runs the real Pi.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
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
