import type { PiConversation } from "./conversation";
import type { PiRequest } from "./view";

export type PiBuiltinCommand = {
  name: "model" | "new" | "compact" | "name";
  args: string;
};

export function parseBuiltinCommand(text: string): PiBuiltinCommand | null {
  const match = /^\/(model|new|compact|name)(?:\s+([\s\S]*))?$/.exec(
    text.trim(),
  );
  if (!match) return null;
  return {
    name: match[1] as PiBuiltinCommand["name"],
    args: match[2] ?? "",
  };
}

export async function runBuiltinCommand(
  { name, args }: PiBuiltinCommand,
  request: PiRequest,
  status: PiConversation["status"],
): Promise<void> {
  if (status !== "idle" && (name === "new" || name === "compact")) {
    throw new Error(`Stop Pi or wait until it is done before /${name}`);
  }
  switch (name) {
    case "compact":
      await request({
        type: "compact",
        ...(args && { customInstructions: args }),
      });
      return;
    case "new":
      await request({ type: "new_session" });
      break;
    case "name":
      if (!args) throw new Error("Add a name: /name <session name>");
      await request({ type: "set_session_name", name: args });
      break;
    case "model": {
      // Model IDs can contain slashes themselves; providers cannot.
      const slash = args.indexOf("/");
      if (slash < 1) throw new Error("Choose a model from the /model list");
      await request({
        type: "set_model",
        provider: args.slice(0, slash),
        modelId: args.slice(slash + 1),
      });
      break;
    }
  }
  await request({ type: "get_state" });
}
