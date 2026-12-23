export type SequencePreview = {
  kind: "lanes" | "specs";
  template: string;
  /** Empty for `specs`, and for lanes planned on a detached HEAD. */
  base: string;
  maxParallel: number;
  lanes: { branch: string; issues: string[]; specs: string[] }[];
  specs: string[];
  warnings: { text: string; details: string | null }[];
  errors: string[];
  other: string[];
};

// A dry run is only reported as text. It is written by the Pi Sequence
// extension: `planText` in parallel.ts, `startParallel` in lanes-commands.ts
// and the `sequence` handler in commands.ts.
const LANES_HEADER = /^Dry run \u2014 \/(.+) --parallel would run:$/;
const LANES_COUNT =
  /^(\d+) lane\(s\) from (.*) \((\d+) at a time\), one worktree \+ branch \+ PR each:$/;
const LANE = /^ {2}(\d+)\. (\S+)(?: {2}\[(#\d+(?: #\d+)*)\])?$/;
const LANE_SPEC = /^ {7}(\S.*)$/;
const SPECS_HEADER =
  /^Dry run \u2014 \/(.+) would run (\d+) specification\(s\), each in a fresh session:$/;
const SPEC = /^ {2,3}(\d+)\. (\S.*)$/;
const WARNING = /^ {2}! (.+)$/;
/** Ends an output that the reducer has cut. */
const SHORTENED = "(output shortened)";

/** The same command without `--dry-run`. Quoted arguments stay as typed. */
export function runCommand(command: string): string {
  return command.replace(/\s*(?:"[^"]*"|'[^']*'|\S+)/g, (argument) =>
    argument.trim() === "--dry-run" ? "" : argument,
  );
}

/** The plan of a sequence dry run, or null unless all of it is understood. */
export function parseSequencePreview(
  command: string,
  output: string,
): SequencePreview | null {
  if (!/^\/sequence\s/.test(command) || runCommand(command) === command) {
    return null;
  }
  const lines = output.split("\n");
  if (lines.includes(SHORTENED)) return null;
  return parseLanes(lines) ?? parseSpecs(lines);
}

function parseLanes(lines: string[]): SequencePreview | null {
  const header = LANES_HEADER.exec(lines[0]);
  const count = LANES_COUNT.exec(lines[1] ?? "");
  if (!header || !count) return null;

  const lanes: SequencePreview["lanes"] = [];
  let index = 2;
  for (; index < lines.length && lines[index] !== ""; index++) {
    const lane = LANE.exec(lines[index]);
    const spec = LANE_SPEC.exec(lines[index]);
    if (lane && Number(lane[1]) === lanes.length + 1) {
      const issues = lane[3]?.split(" ") ?? [];
      lanes.push({ branch: lane[2], issues, specs: [] });
    } else if (spec && lanes.length > 0) {
      lanes[lanes.length - 1].specs.push(spec[1]);
    } else {
      return null;
    }
  }
  if (
    lanes.length === 0 ||
    lanes.length !== Number(count[1]) ||
    lanes.some(({ specs }) => specs.length === 0)
  ) {
    return null;
  }

  const rest = lines.slice(index).filter((line) => line.trim() !== "");
  if (rest.length > 0 && rest[0] !== "Warnings:" && rest[0] !== "Errors:") {
    return null;
  }
  const errorsAt = rest.indexOf("Errors:");
  const warnings: SequencePreview["warnings"] = [];
  const other: string[] = [];
  for (const line of errorsAt < 0 ? rest : rest.slice(0, errorsAt)) {
    const warning = WARNING.exec(line)?.[1];
    if (warning) {
      const [text] = warning.split(": ", 1);
      const details = warning.slice(text.length + 2) || null;
      warnings.push({ text, details });
    } else if (line !== "Warnings:") {
      other.push(line);
    }
  }
  return {
    kind: "lanes",
    template: header[1],
    base: count[2],
    maxParallel: Number(count[3]),
    lanes,
    specs: [],
    warnings,
    errors: errorsAt < 0 ? [] : rest.slice(errorsAt + 1),
    other,
  };
}

function parseSpecs(lines: string[]): SequencePreview | null {
  const header = SPECS_HEADER.exec(lines[0]);
  if (!header) return null;
  const specs: string[] = [];
  for (const line of lines.slice(1)) {
    const spec = SPEC.exec(line);
    if (!spec || Number(spec[1]) !== specs.length + 1) break;
    specs.push(spec[2]);
  }
  if (specs.length === 0 || specs.length !== Number(header[2])) return null;
  return {
    kind: "specs",
    template: header[1],
    base: "",
    maxParallel: 1,
    lanes: [],
    specs,
    warnings: [],
    errors: [],
    other: lines.slice(specs.length + 1).filter((line) => line.trim() !== ""),
  };
}
