import path from "node:path";
import { defineConfig } from "vite";
import appConfig from "../../vite.config.ts";

// The repository, not this folder: Tailwind looks for class names in the root.
const root = path.resolve(import.meta.dirname, "../..");

export default defineConfig(async (env) => ({
  ...(await appConfig(env)),
  root,
  cacheDir: path.join(root, "node_modules/.vite-pi-preview"),
  optimizeDeps: { entries: ["scripts/pi-preview/index.html"] },
  // Without `strictPort`, so that several worktrees can shoot at once.
  server: { port: 5198, host: "127.0.0.1", hmr: false },
}));
