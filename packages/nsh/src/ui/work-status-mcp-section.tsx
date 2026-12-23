import { effect, signal, Text, untracked, View } from "nsh";
import type { McpServerStatus } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { McpIcon } from "./mcp-icon";
import { McpOAuthSignIn } from "./mcp-o-auth-sign-in";
import { Switch } from "./switch";
import { plainToast as toast } from "./toast";
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusRowAction } from "./work-status-primitives";

const FRESHNESS_MS = 60_000;

type Request = { server: string; directory: string };
type ScopedStatus = { directory: string; servers: Readonly<Record<string, McpServerStatus>> };

export type WorkStatusMcpSectionProps = {
  sessionId: string | null;
  directory: string | null;
  resolvedDirectory?: string | null;
  mcpStatus?: ScopedStatus | null;
  touch?: boolean;
  ensureFresh?: (options: { directory: string; silent: boolean; maxAgeMs: number }) => Promise<void>;
  setEnabled?: (name: string, enabled: boolean, directory: string) => Promise<void>;
  connect?: (name: string, directory: string) => Promise<void>;
  onPresence?: (id: "mcp", present: boolean) => void;
  testID?: string;
};

export function WorkStatusMcpSection(props: WorkStatusMcpSectionProps) {
  const directory = () => props.resolvedDirectory === undefined ? props.directory : props.resolvedDirectory;
  const expanded = select(useUIStore, (state) => state.workStatusExpandedSections.mcp === true);
  const connected = select(useConfigStore, (state) => state.isConnected);
  const busy = signal<Request | null>(null);
  const signIn = signal<Request | null>(null);
  const activeSignIn = signal<Request | null>(null);
  const status = () => {
    const scoped = props.mcpStatus;
    return scoped?.directory === directory() ? scoped.servers : null;
  };
  const liveSignIn = () => {
    const request = signIn();
    return request && expanded() && request.directory === directory()
      && (activeSignIn() === request || status()?.[request.server]?.status.status === "needs_auth") ? request : null;
  };
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;

  const refreshScope = () => ({ target: directory(), isConnected: connected() });
  effect(() => {
    const { target } = refreshScope();
    const refresh = props.ensureFresh;
    if (target && refresh) untracked(() => { void refresh({ directory: target, silent: true, maxAgeMs: FRESHNESS_MS }); });
  });
  effect(() => {
    if (signIn() && !liveSignIn()) untracked(() => signIn.set(null));
  });
  effect(() => {
    const present = Object.keys(status() ?? {}).length > 0;
    const report = props.onPresence;
    untracked(() => report?.("mcp", present));
    return () => report?.("mcp", false);
  });

  const runForServer = async (request: Request, run: () => Promise<void>, errorLabel: string) => {
    busy.set(request);
    try {
      await run();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : errorLabel);
    } finally {
      if (untracked(busy) === request) busy.set(null);
    }
  };
  const startSignIn = (name: string) => {
    const target = untracked(directory);
    if (target) signIn.set({ server: name, directory: target });
  };
  const toggle = (name: string, next: boolean) => {
    const target = untracked(directory);
    if (!target) return;
    if (next && untracked(status)?.[name]?.status.status === "needs_auth") {
      startSignIn(name);
      return;
    }
    const enable = props.setEnabled;
    if (enable) void runForServer({ server: name, directory: target }, () => enable(name, next, target), t("errorBoundary.state.unknownError"));
  };
  const signInDone = (request: Request) => {
    if (untracked(signIn) !== request) return;
    signIn.set(null);
    const connect = props.connect;
    if (connect) return runForServer(request, () => connect(request.server, request.directory), t("settings.mcp.page.toast.connectionFailed"));
  };

  return () => {
    const servers = Object.entries(status() ?? {}).sort(([left], [right]) => left.localeCompare(right));
    if (servers.length === 0) return null;
    const ready = servers.filter(([, entry]) => entry.status.status === "connected").length;
    const request = liveSignIn();
    const touch = props.touch === true;
    return (
      <WorkStatusCollapsibleSection testID={props.testID} id="mcp" title={t("chat.workStatus.section.mcp")} iconNode={<McpIcon class="size-[13px] shrink-0 text-muted-foreground" />} summary={`${formatNumberToLocaleString(ready)}/${formatNumberToLocaleString(servers.length)}`}>
        {servers.map(([name, entry]) => {
          const checked = entry.status.status === "connected";
          const currentBusy = busy();
          const waiting = currentBusy?.server === name && currentBusy.directory === directory();
          const auth = entry.status.status === "needs_auth";
          const failed = entry.status.status === "failed";
          const control = (
            <Switch testID={part(`${name}-switch`)} label={t("chat.workStatus.mcp.toggle", { name })} checked={checked} disabled={waiting} loading={waiting} tone="info" class={cx("disabled:opacity-100", !touch && "scale-75")} onChange={(next) => toggle(name, next)} />
          );
          const action = auth ? (
            <WorkStatusRowAction testID={part(`${name}-signin`)} tone="warning" disabled={waiting} onClick={() => startSignIn(name)}><Text>{t("chat.workStatus.mcp.needsAuth")}</Text></WorkStatusRowAction>
          ) : failed ? (
            <WorkStatusRowAction testID={part(`${name}-retry`)} tone="error" disabled={waiting} onClick={() => toggle(name, true)}><Text>{t("chat.workStatus.mcp.failed")}</Text></WorkStatusRowAction>
          ) : null;
          return (
            <>
              <WorkStatusRow testID={part(name)} leading={touch ? undefined : control} label={name} labelDir="auto" muted={!checked} value={touch ? <>{action}{control}</> : action ?? undefined} />
              {request?.server === name ? (
                <View testID={part(`${name}-auth`)} class={touch ? "mb-2 ms-[42px] me-2.5" : "mx-1 mb-1"}>
                  <McpOAuthSignIn
                    serverName={name}
                    directory={request.directory}
                    autoStart
                    showStartButton={false}
                    connectLabel={t("chat.workStatus.mcp.needsAuth")}
                    onConnected={() => signInDone(request)}
                    onUnavailable={() => {
                      if (untracked(signIn) !== request) return;
                      signIn.set(null);
                      toast.message(t("chat.workStatus.mcp.needsAuthHint"));
                    }}
                    onActiveChange={(active: boolean) => {
                      if (active && untracked(signIn) === request) activeSignIn.set(request);
                      else if (untracked(activeSignIn) === request) activeSignIn.set(null);
                    }}
                  />
                </View>
              ) : null}
            </>
          );
        })}
      </WorkStatusCollapsibleSection>
    );
  };
}
