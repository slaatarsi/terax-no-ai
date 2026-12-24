// Builds the installer that the installed app offers under Settings > About.
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  process.stderr.write("release:local supports Windows only\n");
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "src-tauri", "target");
const manifest = join(target, "local-update.json");
const id = String(Date.now());

// A failed or running build must not be offered.
rmSync(manifest, { force: true });

const { status } = spawnSync("pnpm tauri build --bundles nsis", {
  cwd: root,
  env: { ...process.env, TERAX_LOCAL_BUILD_ID: id },
  shell: true,
  stdio: "inherit",
});
if (status !== 0) process.exit(status ?? 1);

const bundles = join(target, "release", "bundle", "nsis");
const installer = readdirSync(bundles)
  .filter((name) => name.endsWith("-setup.exe"))
  .map((name) => join(bundles, name))
  .find((path) => statSync(path).mtimeMs >= Number(id));
if (!installer) {
  process.stderr.write(`No new installer in ${bundles}\n`);
  process.exit(1);
}
writeFileSync(manifest, JSON.stringify({ id, installer }));
process.stdout.write(
  `\nReady: ${installer}\nIn Terax, open Settings > About and click "Install update".\n`,
);
