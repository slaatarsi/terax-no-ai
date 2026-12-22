const LEAF_TIMEOUT_MS = 2_000;
const LEAF_POLL_MS = 10;

type LaunchDeps = {
  findLeafId: () => number | null;
  whenReady: (leafId: number) => Promise<void>;
  write: (leafId: number, data: string) => boolean;
};

export async function launchInSession(
  command: string,
  { findLeafId, whenReady, write }: LaunchDeps,
): Promise<number | null> {
  const deadline = Date.now() + LEAF_TIMEOUT_MS;
  let leafId = findLeafId();
  while (leafId === null) {
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, LEAF_POLL_MS));
    leafId = findLeafId();
  }
  await whenReady(leafId);
  return write(leafId, `${command}\r`) ? leafId : null;
}
