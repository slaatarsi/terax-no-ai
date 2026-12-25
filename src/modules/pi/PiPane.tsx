import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/modules/settings/preferences";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { PiExpandWorkContext } from "./lib/activity";
import { agentActivity } from "./lib/agentActivity";
import type { PiWidget } from "./lib/conversation";
import type { PiDialogAnswer } from "./lib/dialogs";
import type { PiScreen } from "./lib/extensionScreens";
import { opensMcpMenu } from "./lib/mcpServers";
import {
  questionMessage,
  useFinishedNotification,
  useQuestionNotification,
} from "./lib/notify";
import { PiOpenFileContext, resolveToolPath } from "./lib/openFile";
import type { PiDialogRequest } from "./lib/protocol";
import { newestRun } from "./lib/sequence";
import { reportPiTabSession } from "./lib/sessions";
import { subagentReport } from "./lib/subagents";
import { canReload, tabStatus, usePiTabStatusStore } from "./lib/tabStatus";
import { piTextStyle } from "./lib/textStyle";
import { type PiSessionView, usePiSession } from "./lib/usePiSession";
import { useTerminalTextStyle } from "./lib/useTerminalTextStyle";
import { newAlerts, promptPlaceholder } from "./lib/view";
import { PiAgentActivity } from "./PiAgentActivity";
import {
  type PiConversationHandle,
  PiConversationView,
} from "./PiConversationView";
import { PiDialog } from "./PiDialog";
import { PiExtensionScreen } from "./PiExtensionScreen";
import { PiHeader } from "./PiHeader";
import { PiMcpMenu } from "./PiMcpMenu";
import { CONVERSATION_COLUMN, REPLY_COLUMN } from "./PiMessage";
import { PiModelMenus } from "./PiModelMenus";
import { PiPromptBox } from "./PiPromptBox";
import { PiPromptPanels } from "./PiPromptPanel";
import { PiSequenceControls } from "./PiSequenceActions";
import { PiSequenceBar } from "./PiSequenceBar";
import { PiStartupRecap } from "./PiStartupRecap";
import { PiStatusBar } from "./PiStatusBar";
import { PiSubagents } from "./PiSubagents";

type Props = {
  tabId: number;
  spaceId: string;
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
  onPickSession: (cwd: string) => void;
};

export function PiPane({
  tabId,
  spaceId,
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
  onPickSession,
}: Props) {
  const { request, send, stop, restart, answer, ...session } = usePiSession({
    profile,
    sessionId,
    cwd,
    spaceId,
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

  const work =
    session.startError === null ? tabStatus(session.conversation) : null;
  const setStatus = usePiTabStatusStore((s) => s.setStatus);
  useEffect(() => {
    setStatus(tabId, work);
    return () => setStatus(tabId, null);
  }, [setStatus, tabId, work]);

  useFinishedNotification(tabId, title, cwd, session.conversation.items, work);

  useQuestionNotification(
    tabId,
    title,
    questionMessage(session.conversation, session.screens.length > 0, cwd),
  );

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
        onPickSession={onPickSession}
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
    | "onPickSession"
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
  onPickSession,
}: ViewProps) {
  const fontSize = usePreferencesStore((s) => s.piFontSize);
  const fontWeight = usePreferencesStore((s) => s.piFontWeight);
  const terminalFont = usePreferencesStore((s) => s.piTerminalFont);
  const terminalStyle = useTerminalTextStyle(fontSize);
  const expandWork = usePreferencesStore((s) => s.piExpandWork);
  const { dialogs, subagents, tools } = conversation;
  const { agents, omitted } = useMemo(
    () => subagentReport({ subagents, tools }),
    [subagents, tools],
  );
  const dialog: PiDialogRequest | undefined = dialogs[0];
  const widgets = Object.entries(conversation.widgets);
  const mcpText = conversation.statusTexts.mcp?.trim() ?? "";
  const hasMcp = mcpText !== "" || !!conversation.mcp?.servers.length;
  const run = newestRun(conversation.items);
  const conversationRef = useRef<PiConversationHandle>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const mcpFocusBackRef = useRef<HTMLElement>(null);
  const [mcpOpen, setMcpOpen] = useState(false);
  const exited = conversation.status === "exited";
  useEffect(() => {
    if (!visible || exited) setMcpOpen(false);
  }, [visible, exited]);

  const [stopping, setStopping] = useState(false);
  if (stopping && conversation.status !== "running") setStopping(false);
  const activity = agentActivity(conversation, stopping);
  const stop: ViewProps["onStop"] = (onAbortError) => {
    setStopping(true);
    return onStop((error) => {
      setStopping(false);
      onAbortError(error);
    });
  };

  const sendPrompt = async (text: string) => {
    if (!hasMcp || !opensMcpMenu(text)) return onSend(text);
    mcpFocusBackRef.current = promptRef.current;
    setMcpOpen(true);
  };

  return (
    <PiSequenceControls
      run={exited ? null : run}
      exited={exited}
      onSend={onSend}
    >
      <div
        data-pi-pane
        className={cn(
          "@container flex h-full w-full flex-col overflow-hidden bg-background",
          !visible && "pointer-events-none",
        )}
        style={{
          ...piTextStyle(fontSize, fontWeight),
          ...(terminalFont && terminalStyle),
        }}
      >
        <PiHeader
          cwd={cwd}
          home={home}
          visible={visible}
          status={conversation.status}
          canReload={canReload(conversation, startError)}
          onOpenWorktree={onOpenWorktree}
          onSend={onSend}
          onReload={onRestart}
          onPickSession={onPickSession}
        />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <PiExpandWorkContext value={expandWork}>
            <PiConversationView
              conversation={conversation}
              onOpenInTerminal={onOpenInTerminal}
              ref={conversationRef}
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
        <PiAgentActivity activity={activity} />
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
          placeholder={promptPlaceholder(
            conversation.status,
            startError !== null,
            dialog !== undefined,
          )}
          above={
            <PiPromptPanels>
              {run && (
                <PiSequenceBar
                  run={run}
                  onShow={(id, step) =>
                    conversationRef.current?.showStep(id, step)
                  }
                />
              )}
              <PiSubagents agents={agents} omitted={omitted} />
            </PiPromptPanels>
          }
          toolbar={
            <PiModelMenus conversation={conversation} onRequest={onRequest} />
          }
          cwd={cwd}
          visible={visible}
          overlayOpen={dialog !== undefined || screens.length > 0}
          editorText={conversation.editorText}
          onRequest={onRequest}
          onSend={sendPrompt}
          onStop={stop}
        />
        <Widgets widgets={widgets} placement="belowEditor" />
        <PiStatusBar
          conversation={conversation}
          profile={profile}
          failed={startError !== null}
          busy={activity !== null}
          visible={visible}
          mcpMenu={
            hasMcp && (
              <PiMcpMenu
                conversation={conversation}
                statusText={mcpText}
                open={mcpOpen}
                onOpenChange={setMcpOpen}
                focusBackRef={mcpFocusBackRef}
                onRequest={onRequest}
                onOpenInTerminal={onOpenInTerminal}
              />
            )
          }
        />
      </div>
    </PiSequenceControls>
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
        className={cn(
          CONVERSATION_COLUMN,
          "max-h-40 shrink-0 overflow-auto py-1.5 text-xs whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]",
        )}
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
        className={cn(REPLY_COLUMN, "flex flex-col items-start gap-2 py-3")}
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
          REPLY_COLUMN,
          "flex items-center gap-2 py-3 text-sm text-muted-foreground",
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
        <p className={cn(REPLY_COLUMN, "py-3 text-sm text-muted-foreground")}>
          Ask Pi something about this project.
        </p>
      </>
    );
  }
  return null;
}
