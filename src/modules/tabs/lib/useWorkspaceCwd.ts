import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Tab } from "./useTabs";

type Result = {
  explorerRoot: string | null;
  inheritedCwdForNewTab: () => string | undefined;
};

/** Only terminals and Pi work in a folder of their own. */
function tabCwd(tab: Tab | undefined): string | null {
  return tab?.kind === "terminal" || tab?.kind === "pi"
    ? tab.cwd || null
    : null;
}

/**
 * The folder the active tab works in. A tab without one, such as a file, gets
 * the last folder used in its own space: other spaces are other projects.
 */
export function workspaceCwd(
  activeTab: Tab | undefined,
  tabs: Tab[],
  lastCwds: ReadonlyMap<string, string>,
  home: string | null,
): string | null {
  const own = tabCwd(activeTab);
  if (own || !activeTab) return own ?? home;
  const { spaceId } = activeTab;
  const sibling = tabs.find((t) => t.spaceId === spaceId && tabCwd(t));
  return lastCwds.get(spaceId) ?? tabCwd(sibling) ?? home;
}

export function useWorkspaceCwd(
  activeTab: Tab | undefined,
  tabs: Tab[],
  home: string | null,
): Result {
  const lastCwds = useRef(new Map<string, string>());

  useEffect(() => {
    const cwd = tabCwd(activeTab);
    if (activeTab && cwd) lastCwds.current.set(activeTab.spaceId, cwd);
  }, [activeTab]);

  const explorerRoot = useMemo(
    () => workspaceCwd(activeTab, tabs, lastCwds.current, home),
    [activeTab, tabs, home],
  );

  // A new tab opened from a file starts here too, not in the file's folder:
  // that shouldn't hijack the user's working directory context.
  const inheritedCwdForNewTab = useCallback(
    () => explorerRoot ?? undefined,
    [explorerRoot],
  );

  return { explorerRoot, inheritedCwdForNewTab };
}
