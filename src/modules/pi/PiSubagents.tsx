import { memo, useEffect, useState } from "react";
import {
  type PiSubagent,
  type PiSubagentState,
  subagentSummary,
} from "./lib/subagents";
import { formatDuration } from "./lib/toolDetails";
import { PiPanelRow, PiPromptPanel } from "./PiPromptPanel";

const WORDS: Record<PiSubagentState, string> = {
  waiting: "Waiting",
  running: "Working",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

/** The subagents at work, on the upper edge of the prompt box. */
export const PiSubagents = memo(function PiSubagents({
  agents,
  omitted,
}: {
  agents: PiSubagent[];
  omitted: number;
}) {
  const summary = subagentSummary(agents);
  const live = agents.filter(({ state }) => state === "running");
  return (
    <>
      {/* Always there: a region that arrives with its text is not announced. */}
      <p role="status" className="sr-only">
        {summary}
      </p>
      {agents.length > 0 && (
        <PiPromptPanel
          label="Subagents"
          summary={summary}
          detail={live.map(({ name }) => name).join(", ")}
        >
          {agents.map((agent) => (
            <Row key={agent.id} agent={agent} />
          ))}
          {omitted > 0 && (
            <li className="py-1 text-pi-muted">+{omitted} more</li>
          )}
        </PiPromptPanel>
      )}
    </>
  );
});

function Row({ agent }: { agent: PiSubagent }) {
  const { name, state, depth, needsAttention, model, tools } = agent;
  const detail = needsAttention
    ? "Needs attention"
    : (state === "running" && agent.activity) || WORDS[state];
  return (
    <PiPanelRow
      state={state}
      name={name}
      detail={detail}
      detailClassName={needsAttention && "text-warning"}
      depth={depth}
    >
      {model && (
        <span className="ml-2 hidden max-w-40 shrink-0 truncate text-pi-muted @min-[640px]:inline">
          {model}
        </span>
      )}
      {/* Empty too, so that the figures of all rows stand in columns. */}
      <span className="hidden min-w-[9ch] shrink-0 text-right text-pi-muted tabular-nums @min-[640px]:inline">
        {!!tools && `${tools} ${tools === 1 ? "tool" : "tools"}`}
      </span>
      <Time agent={agent} />
    </PiPanelRow>
  );
}

function Time({
  agent: { state, startedAt, durationMs },
}: {
  agent: PiSubagent;
}) {
  const className =
    "min-w-[7ch] shrink-0 text-right text-pi-muted tabular-nums";
  if (state === "running" && startedAt !== null) {
    return (
      <span className={className}>
        <RunningTime startedAt={startedAt} />
      </span>
    );
  }
  return (
    <span className={className}>
      {durationMs !== null && wholeSeconds(durationMs)}
    </span>
  );
}

function RunningTime({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return wholeSeconds(now - startedAt);
}

/** Tenths would flicker. */
function wholeSeconds(ms: number): string {
  return formatDuration(Math.max(1, Math.floor(ms / 1000)) * 1000);
}
