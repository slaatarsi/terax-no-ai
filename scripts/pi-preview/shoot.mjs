#!/usr/bin/env node
// Screenshots and render figures of the Pi tab. See README.md in this folder.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const EDGE =
  process.env.EDGE_PATH ??
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
// Edge does not open a narrower window; the page sets its own width.
const MIN_WINDOW_WIDTH = 500;
const TIMEOUT_MS = 90_000;

const { values: options } = parseArgs({
  options: {
    out: { type: "string" },
    states: { type: "string", default: "talk" },
    themes: { type: "string", default: "terax-default" },
    modes: { type: "string", default: "dark" },
    widths: { type: "string", default: "1100" },
    height: { type: "string", default: "900" },
    dialog: { type: "string" },
    click: { type: "string", multiple: true, default: [] },
    suffix: { type: "string" },
    measure: { type: "string" },
  },
});
const list = (text) => text.split(",").filter(Boolean);
if (!options.out && !options.measure) {
  throw new Error("Give --out <folder> for screenshots or --measure <runs>");
}

let onReport = () => {};
const reports = {
  name: "pi-preview-report",
  configureServer(server) {
    server.middlewares.use("/__report", (request, response) => {
      const chunks = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        onReport(JSON.parse(Buffer.concat(chunks).toString()));
        response.end();
      });
    });
  },
};

/** Runs Edge until it exits, or until `until` accepts a report. */
function browse(url, flags, until) {
  const profile = mkdtempSync(path.join(os.tmpdir(), "pi-preview-"));
  const seen = [];
  return new Promise((resolve, reject) => {
    const edge = spawn(
      EDGE,
      [
        "--headless=new",
        "--no-first-run",
        "--hide-scrollbars",
        `--user-data-dir=${profile}`,
        ...flags,
        url,
      ],
      { stdio: "ignore" },
    );
    const timer = setTimeout(() => {
      seen.push({ error: `No result after ${TIMEOUT_MS / 1000} s` });
      edge.kill();
    }, TIMEOUT_MS);
    onReport = (report) => {
      seen.push(report);
      if (until?.(report)) edge.kill();
    };
    edge.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    edge.on("exit", () => {
      clearTimeout(timer);
      resolve(seen);
    });
  }).finally(() => {
    onReport = () => {};
    try {
      rmSync(profile, { recursive: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.warn(`Could not remove ${profile}`);
    }
  });
}

function check(name, reports) {
  const errors = reports.flatMap(({ error }) => error ?? []);
  if (!reports.some(({ ready }) => ready)) errors.push("The page did not finish");
  for (const error of errors) console.error(`${name}: ${error}`);
  if (errors.length > 0) process.exitCode = 1;
}

const server = await createServer({
  configFile: path.join(import.meta.dirname, "vite.config.ts"),
  logLevel: "warn",
  plugins: [reports],
});
try {
  await server.listen();
  const page = `${server.resolvedUrls.local[0]}scripts/pi-preview/index.html`;

  if (options.measure) {
    for (let run = 1; run <= Number(options.measure); run++) {
      // In real time: with a virtual clock every render would take 0 ms.
      const reports = await browse(
        `${page}?state=stream&theme=${list(options.themes)[0]}`,
        ["--window-size=1100,900", "--remote-debugging-port=0"],
        ({ ready }) => ready,
      );
      check(`run ${run}`, reports);
      const stream = reports.find((report) => report.stream)?.stream;
      if (stream) {
        console.log(`run ${run}: ${stream.commits} commits, ${stream.ms} ms`);
      }
    }
  }

  if (options.out) {
    const out = path.resolve(options.out);
    mkdirSync(out, { recursive: true });
    for (const state of list(options.states))
      for (const theme of list(options.themes))
        for (const mode of list(options.modes))
          for (const width of list(options.widths)) {
            const query = new URLSearchParams({ state, theme, mode, width });
            if (options.dialog) query.set("dialog", options.dialog);
            for (const selector of options.click) query.append("click", selector);
            const parts = [state, theme, mode, width, options.suffix];
            const name = `${parts.filter(Boolean).join("-")}.png`;
            const file = path.join(out, name);
            rmSync(file, { force: true });
            const reports = await browse(`${page}?${query}`, [
              `--screenshot=${file}`,
              `--window-size=${Math.max(Number(width), MIN_WINDOW_WIDTH)},${options.height}`,
              `--virtual-time-budget=${state === "stream" ? 60_000 : 8000}`,
            ]);
            check(name, reports);
            if (existsSync(file)) console.log(file);
            else {
              console.error(`${name}: Edge wrote no file`);
              process.exitCode = 1;
            }
          }
  }
} finally {
  await server.close();
}
