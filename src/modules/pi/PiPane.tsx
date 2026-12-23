import { PiLogoIcon } from "@/components/piLogoIcon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/modules/settings/preferences";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { PiExpandWorkContext } from "./lib/activity";
import type { PiWidget } from "./lib/conversation";
import type { PiDialogAnswer } from "./lib/dialogs";
import type { PiScreen } from "./lib/extensionScreens";
import { opensMcpMenu } from "./lib/mcpServers";
import { PiOpenFileContext, resolveToolPath } from "./lib/openFile";
import type { PiDialogRequest } from "./lib/protocol";
import { reportPiTabSession } from "./lib/sessions";
import { piTextStyle } from "./lib/textStyle";
import { type PiSessionView, usePiSession } from "./lib/usePiSession";
import {
  contextPart,
  newAlerts,
  type PiUsageLevel,
  statusParts,
  usageParts,
} from "./lib/view";
import { PiConversationView } from "./PiConversationView";
import { PiDialog } from "./PiDialog";
import { PiExtensionScreen } from "./PiExtensionScreen";
import { PiGitContext } from "./PiGitContext";
import { PiMcpMenu } from "./PiMcpMenu";
import { CONVERSATION_COLUMN } from "./PiMessage";
import { PiModelMenus } from "./PiModelMenus";
import { PiPromptBox } from "./PiPromptBox";
import { PiStartupRecap } from "./PiStartupRecap";
import { PiUsageInfo } from "./PiUsageInfo";

const USAGE_COLORS: Record<PiUsageLevel, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  critical: "text-destructive",
};

type Props = {
  tabId: number;
  profile: string | null;
  sessionId: string | null;
  cwd: string;
  title: string;
  home: string | null;
  visible: boolean;
  onTitle: (title: string) => void;
  onOpenFile: (path: string) => void;
  onOpenInTerminal: (command: string) => void;
  onOpenWorktree: (path: string) => void;
};

export function PiPane({
  tabId,
  profile,
  sessionId,
  cwd,
  title,
  home,
  visible,
  onTitle,
  onOpenFile,
  onOpenInTerminal,
  onOpenWorktree,
}: Props) {
  const { request, send, stop, restart, answer, ...session } = usePiSession({
    profile,
    sessionId,
    cwd,
  });
  const onTitleRef = useRef(onTitle);
  onTitleRef.current = onTitle;
  const onOpenInTerminalRef = useRef(onOpenInTerminal);
  onOpenInTerminalRef.current = onOpenInTerminal;
  const openInTerminal = useCallback(
    (command: string) => onOpenInTerminalRef.current(command),
    [],
  );
  const { sessionName, dialogs, notifications } = session.conversation;
  const namedRef = useRef(false);
  useEffect(() => {
    if (sessionName) onTitleRef.current(sessionName);
    // `/new` leaves a named session for one without a name.
    else if (namedRef.current) onTitleRef.current(profile ?? "Pi");
    namedRef.current = sessionName !== null;
  }, [sessionName, profile]);

  const openSessionId = session.conversation.sessionId;
  useEffect(() => {
    if (openSessionId) reportPiTabSession(tabId, openSessionId);
  }, [tabId, openSessionId]);

  const needsAnswer = dialogs.length > 0 && !visible;
  useEffect(() => {
    if (!needsAnswer) return;
    // Pi waits until it is answered, so the toast does too.
    const id = toast(`${title} needs an answer`, { duration: Infinity });
    return () => {
      toast.dismiss(id);
    };
  }, [needsAnswer, title]);

  const lastNotificationRef = useRef<string>(undefined);
  useEffect(() => {
    for (const { level, text } of newAlerts(
      notifications,
      lastNotificationRef.current,
    )) {
      if (level === "error") toast.error(text);
      else toast.warning(text);
    }
    lastNotificationRef.current = notifications[notifications.length - 1]?.id;
  }, [notifications]);

  const openFile = useCallback(
    (path: string) => onOpenFile(resolveToolPath(path, cwd, home)),
    [onOpenFile, cwd, home],
  );

  return (
    <PiOpenFileContext value={openFile}>
      <PiPaneView
        {...session}
        profile={profile}
        cwd={cwd}
        home={home}
        visible={visible}
        onRequest={request}
        onSend={send}
        onStop={stop}
        onRestart={restart}
        onAnswer={answer}
        onOpenInTerminal={openInTerminal}
        onOpenWorktree={onOpenWorktree}
      />
    </PiOpenFileContext>
  );
}

type ViewProps = PiSessionView &
  Pick<
    Props,
    | "profile"
    | "cwd"
    | "home"
    | "visible"
    | "onOpenInTerminal"
    | "onOpenWorktree"
  > &
  Pick<
    ComponentProps<typeof PiPromptBox>,
    "onRequest" | "onSend" | "onStop"
  > & {
    /** In the order they opened. */
    screens: PiScreen[];
    onRestart: () => void;
    onAnswer: (id: string, answer: PiDialogAnswer) => void;
  };

export function PiPaneView({
  conversation,
  startError,
  screens,
  profile,
  cwd,
  home,
  visible,
  onRequest,
  onSend,
  onStop,
  onRestart,
  onAnswer,
  onOpenInTerminal,
  onOpenWorktree,
}: ViewProps) {
  const fontSize = usePreferencesStore((s) => s.piFontSize);
  const fontWeight = usePreferencesStore((s) => s.piFontWeight);
  const expandWork = usePreferencesStore((s) => s.piExpandWork);
  const { model, dialogs, stats } = conversation;
  const usage = stats ? usageParts(stats) : [];
  const context = stats ? contextPart(stats) : null;
  const dialog: PiDialogRequest | undefined = dialogs[0];
  const widgets = Object.entries(conversation.widgets);
  const statusTexts = Object.entries(conversation.statusTexts).filter(
    ([key, text]) => key !== "mcp" && text.trim(),
  );
  const mcpText = conversation.statusTexts.mcp?.trim() ?? "";
  const hasMcp = mcpText !== "" || !!conversation.mcp?.servers.length;
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const mcpFocusBackRef = useRef<HTMLElement>(null);
  const [mcpOpen, setMcpOpen] = useState(false);
  const exited = conversation.status === "exited";
  useEffect(() => {
    if (!visible || exited) setMcpOpen(false);
  }, [visible, exited]);

  const sendPrompt = async (text: string) => {
    if (!hasMcp || !opensMcpMenu(text)) return onSend(text);
    mcpFocusBackRef.current = promptRef.current;
    setMcpOpen(true);
  };

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col overflow-hidden bg-background",
        !visible && "pointer-events-none",
      )}
      style={piTextStyle(fontSize, fontWeight)}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={PiLogoIcon} size={12} className="shrink-0" />
        <PiGitContext
          cwd={cwd}
          home={home}
          visible={visible}
          status={conversation.status}
          onOpenWorktree={onOpenWorktree}
        />
        <span className="shrink-0">{profile ?? "pi"}</span>
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <PiExpandWorkContext value={expandWork}>
          <PiConversationView
            conversation={conversation}
            onOpenInTerminal={onOpenInTerminal}
            onSend={onSend}
          >
            <SessionState
              conversation={conversation}
              startError={startError}
              onRestart={onRestart}
            />
          </PiConversationView>
        </PiExpandWorkContext>
        {screens.map((screen, index) => (
          <PiExtensionScreen
            key={screen.id}
            screen={screen}
            top={index === screens.length - 1}
            visible={visible}
            dialogOpen={dialog !== undefined}
          />
        ))}
      </div>
      <Widgets widgets={widgets} placement="aboveEditor" />
      {dialog && (
        <PiDialog
          key={dialog.id}
          dialog={dialog}
          visible={visible}
          waiting={dialogs.length - 1}
          onAnswer={(answer) => onAnswer(dialog.id, answer)}
        />
      )}
      <PiPromptBox
        inputRef={promptRef}
        status={conversation.status}
        cwd={cwd}
        visible={visible}
        overlayOpen={dialog !== undefined || screens.length > 0}
        editorText={conversation.editorText}
        onRequest={onRequest}
        onSend={sendPrompt}
        onStop={onStop}
      />
      <Widgets widgets={widgets} placement="belowEditor" />
      {(model ||
        context ||
        usage.length > 0 ||
        statusTexts.length > 0 ||
        hasMcp) && (
        // Smaller than the conversation, at any font size setting.
        <footer className="flex shrink-0 flex-wrap items-center gap-x-3 px-4 pb-2 text-[length:max(11px,calc(var(--text-xs)-2px))] text-muted-foreground">
          {usage.length > 0 && <PiUsageInfo usage={usage} />}
          {context && (
            <span
              title={context.label}
              className={cn(
                "tabular-nums",
                context.level && USAGE_COLORS[context.level],
              )}
            >
              {context.text}
            </span>
          )}
          {statusTexts.map(([key, text]) => (
            <span key={key} className="tabular-nums">
              {statusParts(key, text).map((part, index) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no identity of their own
                  key={index}
                  className={part.level && USAGE_COLORS[part.level]}
                >
                  {part.text}
                </span>
              ))}
            </span>
          ))}
          {hasMcp && (
            <PiMcpMenu
              conversation={conversation}
              statusText={mcpText}
              open={mcpOpen}
              onOpenChange={setMcpOpen}
              focusBackRef={mcpFocusBackRef}
              onRequest={onRequest}
              onOpenInTerminal={onOpenInTerminal}
            />
          )}
          <PiModelMenus conversation={conversation} onRequest={onRequest} />
        </footer>
      )}
    </div>
  );
}

function Widgets({
  widgets,
  placement,
}: {
  widgets: [string, PiWidget][];
  placement: PiWidget["placement"];
}) {
  return widgets
    .filter(([, widget]) => widget.placement === placement)
    .map(([key, { lines }]) => (
      <pre
        key={key}
        className="max-h-40 shrink-0 overflow-auto px-4 py-1.5 text-xs whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]"
      >
        {lines.join("\n")}
      </pre>
    ));
}

function SessionState({
  conversation,
  startError,
  onRestart,
}: PiSessionView & { onRestart: () => void }) {
  const { status, exit, items, startup } = conversation;
  if (exit || startError !== null) {
    const heading = exit
      ? `Pi exited${exit.code === null ? "" : ` (code ${exit.code})`}`
      : "Pi could not start";
    const detail = exit ? exit.stderrTail : startError;
    return (
      <div
        role="alert"
        className={cn(
          CONVERSATION_COLUMN,
          "flex flex-col items-start gap-2 px-4 py-3",
        )}
      >
        <p className="text-sm font-medium">{heading}</p>
        {detail && (
          <pre className="max-h-48 w-full overflow-auto text-xs whitespace-pre-wrap text-destructive select-text [overflow-wrap:anywhere]">
            {detail}
          </pre>
        )}
        <Button size="xs" variant="outline" onClick={onRestart}>
          Restart
        </Button>
      </div>
    );
  }
  if (status === "starting") {
    return (
      <p
        className={cn(
          CONVERSATION_COLUMN,
          "flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground",
        )}
      >
        <Spinner className="size-3" />
        Starting Pi
      </p>
    );
  }
  if (status === "idle" && items.length === 0) {
    return (
      <>
        {startup && (
          <PiStartupRecap
            startup={startup}
            commands={conversation.commands}
            notices={conversation.startupNotices}
          />
        )}
        <p
          className={cn(
            CONVERSATION_COLUMN,
            "px-4 py-3 text-sm text-muted-foreground",
          )}
        >
          Ask Pi something about this project.
        </p>
      </>
    );
  }
  return null;
}
