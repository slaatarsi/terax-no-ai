import { currentWorkspaceEnv } from "@/modules/workspace";
import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  PiCommand,
  PiExitInfo,
  PiRecord,
  PiResponse,
  PiResponseData,
  PiUiResponse,
} from "./protocol";

export type PiSpawnConfig = {
  profile: string | null;
  sessionId: string | null;
  cwd: string;
  /** Lets Pi extensions keep settings per space, such as the account. */
  spaceId: string;
};

export type PiClientCallbacks = {
  /** Every valid record in stream order, including command responses. */
  onEvent: (event: PiRecord) => void;
  onExit: (info: PiExitInfo) => void;
};

type PendingRequest = {
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
};

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

function isRecord(value: unknown): value is PiRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

export class PiClient {
  private spawned: Promise<number> | null = null;
  /** Set once the session is over, so every later call fails the same way. */
  private ended: Error | null = null;
  private pending = new Map<string, PendingRequest>();
  private nextRequest = 1;
  private readonly decoder = new TextDecoder();

  constructor(private readonly callbacks: PiClientCallbacks) {}

  /** Resolves without a live session if `close` was called meanwhile. */
  async start(config: PiSpawnConfig): Promise<void> {
    const onMessage = new Channel<ArrayBuffer>();
    onMessage.onmessage = (buf) => this.receive(buf);
    const onExit = new Channel<PiExitInfo>();
    onExit.onmessage = (info) => {
      if (this.ended) return;
      this.end(new Error(`Pi exited (code ${info.code ?? "unknown"})`));
      this.callbacks.onExit(info);
    };
    this.spawned = invoke<number>("pi_rpc_spawn", {
      profile: config.profile,
      sessionId: config.sessionId,
      cwd: config.cwd,
      spaceId: config.spaceId,
      workspace: currentWorkspaceEnv(),
      extensionScreens: true,
      onMessage,
      onExit,
    });
    try {
      await this.spawned;
    } catch (e) {
      this.end(toError(e));
      throw e;
    }
  }

  request<C extends PiCommand>(command: C): Promise<PiResponseData[C["type"]]> {
    const id = `terax-${this.nextRequest++}`;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
      });
      this.send({ ...command, id }).catch((e) => {
        this.pending.delete(id);
        reject(toError(e));
      });
    });
  }

  respondToUi(response: PiUiResponse): Promise<void> {
    return this.send({ ...response, type: "extension_ui_response" });
  }

  close(): void {
    if (this.ended) return;
    this.end(new Error("Pi session closed"));
    // Also covers a pending spawn: the process is killed once its ID is known.
    this.spawned
      ?.then((id) => invoke("pi_rpc_kill", { id }))
      .catch(() => undefined);
  }

  private async send(record: object): Promise<void> {
    if (!this.spawned) throw new Error("Pi session not started");
    const id = await this.spawned;
    if (this.ended) throw this.ended;
    await invoke("pi_rpc_send", { id, message: JSON.stringify(record) });
  }

  private receive(buf: ArrayBuffer): void {
    if (this.ended) return;
    let record: unknown;
    try {
      record = JSON.parse(this.decoder.decode(buf));
    } catch {
      record = null;
    }
    if (!isRecord(record)) {
      console.warn(`[pi] skipped a malformed record (${buf.byteLength} bytes)`);
      return;
    }
    if (record.type === "response") this.settle(record);
    this.callbacks.onEvent(record);
  }

  private settle(response: PiResponse): void {
    if (response.id === undefined) return;
    const request = this.pending.get(response.id);
    if (!request) return;
    this.pending.delete(response.id);
    if (response.success) request.resolve(response.data);
    else {
      request.reject(new Error(response.error ?? `${response.command} failed`));
    }
  }

  private end(error: Error): void {
    this.ended = error;
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }
}
