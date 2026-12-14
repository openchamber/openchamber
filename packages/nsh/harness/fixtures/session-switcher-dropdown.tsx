import { host, signal, Text, View } from "nsh";
import { Button } from "nsh/base";

import type { SwitcherItem } from "@/components/session/sidebar/shell/useSwitcherItems";
import type { SessionNode } from "@/components/session/sidebar/types";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { showLocale, t } from "../../src/lib/i18n";
import { SessionSwitcherDropdown } from "../../src/ui/session-switcher-dropdown";
import {
  SWITCHER_BRANCHES, SWITCHER_FRAME, SWITCHER_PROJECTS, switcherRecords, switcherSession, switcherStateOf,
} from "../../src/ui/session-switcher-dropdown.states";
import { probe } from "../probe";

export function SessionSwitcherDropdownFixture() {
  const state = switcherStateOf(String(host.params.state ?? ""));
  const records = switcherRecords(state);
  const now = Date.now();
  const nodes = new Map(records.map((record) => [
    record.id, { session: switcherSession(record, now), children: [], worktree: null } satisfies SessionNode,
  ] as const));
  const roots: SessionNode[] = [];
  for (const record of records) {
    const node = nodes.get(record.id);
    if (!node || record.archived) continue;
    const parent = record.parentID && nodes.get(record.parentID);
    if (parent) {
      const children: SessionNode[] = parent.children;
      children.push(node);
    } else {
      roots.push(node);
    }
  }
  const visibleRoots = state.limit ? [...roots.slice(0, 9), ...roots.slice(-1)] : roots;
  const items = visibleRoots.flatMap<SwitcherItem>((node) => {
    const project = SWITCHER_PROJECTS.find(({ path }) => path === node.session.directory);
    if (state.scoped && project?.id !== "app") return [];
    return [{
      node,
      projectId: project?.id ?? null,
      groupDirectory: node.session.directory ?? null,
      secondaryMeta: { projectLabel: project?.label, branchLabel: SWITCHER_BRANCHES.find(([path]) => path === project?.path)?.[1] },
    }];
  });
  const statusById = new Map(records.flatMap((record) => record.status ? [[record.id, record.status] as const] : []));
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  const timeLabels = () => new Map(records.filter(({ hours }) => hours > 0).map(({ id, hours }) => [id, t("common.relative.hoursAgoCompact", { count: hours })]));

  useGlobalSessionsStore.setState({
    loadSessions: async () => {
      probe("refresh:global")();
      return { activeSessions: [], archivedSessions: [] };
    },
    refreshRecentSessions: async () => {
      probe("refresh:recent")();
      return true;
    },
  });
  useUIStore.setState({
    isSessionDropdownOpen: state.open ?? true,
    setSessionDropdownOpen: (open) => {
      probe(`open:${open}`)();
      useUIStore.setState({ isSessionDropdownOpen: open });
    },
  });
  useSessionUIStore.setState({
    currentSessionId: state.current ?? null,
    newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: state.draft ?? false },
    setCurrentSession: (id, directory) => {
      probe(`session:${id}:${directory}`)();
      useSessionUIStore.setState({ currentSessionId: id });
    },
    openNewSessionDraft: () => {
      probe(`draft:${useUIStore.getState().isSessionDropdownOpen}`)();
      useSessionUIStore.setState(({ newSessionDraft }) => ({ newSessionDraft: { ...newSessionDraft, open: true } }));
    },
  });

  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased" style={{
      ...SWITCHER_FRAME, width: state.width ?? SWITCHER_FRAME.width, direction: state.locale ? "rtl" : "ltr",
    }}>
      {ready() ? (
        <SessionSwitcherDropdown
          testID={state.id}
          variant={state.variant}
          align={state.align}
          scopeProjectId={state.scoped ? "app" : null}
          recentOnly={state.recentOnly}
          triggerDisabled={state.disabled}
          sources={state.empty ? undefined : {
            items,
            statusById,
            timeLabelById: timeLabels(),
            currentSessionAncestorIds: state.current === "ses_leaf" ? ["ses_parent", "ses_child"] : null,
          }}
        >
          <Button
            testID={`${state.id}-trigger`}
            disabled={state.disabled}
            accessibilityLabel={t("sessions.sidebar.header.actions.newSession")}
            class="h-8 self-start flex-row items-center rounded-md px-3 focus-visible:bg-interactive-hover"
          >
            <Text class="text-[16px] leading-[24px]">{t("sessions.sidebar.header.actions.newSession")}</Text>
          </Button>
        </SessionSwitcherDropdown>
      ) : null}
      <View testID={`${state.id}-outside`} focusable={false} onPress={() => undefined} class="absolute bottom-4 start-4 h-8 w-8" />
    </View>
  );
}
