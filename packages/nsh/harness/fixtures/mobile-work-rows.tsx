import { host, signal, View } from "nsh";

import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileDraftRow, MobileRunRow, MobileWorktreeRow } from "../../src/ui/mobile-work-rows";
import type { MobileRunRowProps, MobileWorktreeRowProps } from "../../src/ui/mobile-work-rows";
import { fixtureProject, mobileWorkRowsCases } from "../../src/ui/mobile-work-rows.states";
import type { MobileWorkRowState } from "../../src/ui/mobile-work-rows.states";
import { probe } from "../probe";

function WorkRow({ state }: { state: MobileWorkRowState }) {
  const { id } = state;
  const revealed = signal(state.revealed === true);
  const renaming = signal(state.renaming === true);
  const expanded = signal(state.row.kind === "run" ? state.row.expanded : state.row.kind === "group-header" && !state.row.collapsed);
  const picked = signal(state.selected === true);
  const discarded = signal(false);
  const title = signal<string | null>(null);
  const emit = (event: string, value: string) => probe(`${id}:${event}:${value}`)();
  const toggle = (key: string) => {
    emit("toggle", key);
    expanded.update((open) => !open);
  };
  const open = (key: string) => {
    emit("open", key);
    picked.set(true);
  };
  const rename = async (next: string) => {
    emit("rename", next.trim());
    title.set(next.trim());
  };
  const shared = {
    testID: id,
    geometry: MOBILE_TREE_GEOMETRY,
    get revealed() { return revealed(); },
    get renaming() { return renaming(); },
    onRevealedChange: (key: string, next: boolean) => {
      emit("swipe", `${key}:${next}`);
      revealed.set(next);
    },
    onStartRename: (key: string) => {
      emit("start-rename", key);
      renaming.set(true);
      revealed.set(false);
    },
    onStopRename: () => renaming.set(false),
    mixedProject: state.row.detailed && (state.row.kind !== "draft" || state.row.mixed) ? fixtureProject : null,
    showProjectName: true,
  };
  const content = () => {
    const row = state.row;
    if (row.kind === "group-header") {
      const { group } = row;
      const worktree = group.worktree;
      const work: NonNullable<MobileWorktreeRowProps["work"]> = {
        worktree, space: group.space ?? null, spaceName: group.space ? group.label : null,
        machineLocation: group.machine ?? null, project: fixtureProject, directory: group.directory,
        get label() { return title() ?? worktree?.title ?? (group.space ? group.label : group.branch) ?? group.label; },
        get title() { return title() ?? worktree?.title ?? null; },
        secondName: group.space ? group.sessions[0]?.session.title ?? null : group.branch,
        branch: group.branch, get selected() { return picked() && !expanded(); },
        inWork: false, finishing: false, worktreeRemoving: state.removing === true, activityState: null,
        lead: null, durationSessionId: null, runningSessionId: null, pinned: worktree?.pinnedAt !== undefined,
        workAction: group.sessions.length > 0 && !worktree?.pinnedAt,
        canRename: true, canPin: worktree !== null && !state.removing, canArchive: worktree !== null && !state.removing,
        canDeleteWorktree: worktree !== null && !state.removing,
        unavailable: group.machine ? t("sessions.sidebar.machines.reach.unreachable") : null,
        canMarkUnread: group.sessions.length > 0, hasUnread: false,
        toggleRead: () => emit("read", row.groupKey),
        toggleWork: () => emit("work", row.groupKey),
        saveTitle: rename, open: () => { if (!group.machine) open(group.sessions[0]?.session.id ?? row.groupKey); },
        finish: async (archive) => emit("finish", `${row.groupKey}:${archive}`),
      };
      return <MobileWorktreeRow
        {...shared}
        row={{ ...row, collapsed: !row.empty && !expanded() }} work={work} onToggle={toggle}
        onPinWork={() => emit("pin", worktree?.path ?? "")}
        onOpenSpaceActions={(space) => emit("space", space)}
        requestWorktreeDelete={(project, target) => emit("delete", `${project.id}:${target.path}`)}
      />;
    }
    if (row.kind === "run") {
      const work: NonNullable<MobileRunRowProps["work"]> = {
        get isActive() { return picked(); },
        inWork: false, busy: false, sessionWorkEnabled: true,
        open: () => open(row.run.key), openOverview: () => emit("overview", row.run.key),
        toggleWork: async () => emit("work", row.run.key), rename,
        archive: async () => emit("archive", row.run.key),
      };
      return <MobileRunRow {...shared} row={{ ...row, expanded: expanded(), run: { ...row.run, title: title() ?? row.run.title } }} work={work} toggleParent={toggle} />;
    }
    if (discarded()) return null;
    const { draft } = row;
    const attachmentCount = draft.attachments.length;
    const work = {
      get selected() { return picked(); },
      firstLine: draft.text, attachmentCount,
      label: draft.text || t(attachmentCount === 1 ? "sessions.sidebar.draft.attachmentsSingle" : "sessions.sidebar.draft.attachmentsPlural", { count: attachmentCount }),
      open: () => open(draft.id),
      discard: () => { emit("discard", draft.id); discarded.set(true); },
    };
    return <MobileDraftRow {...shared} row={row} work={work} />;
  };
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, direction: state.direction }} class="bg-background">
      {host.params.state && <Button testID={`${id}-reveal`} size="xs" label="Reveal row actions" onPress={() => shared.onRevealedChange(state.row.key, true)} />}
      {content}
    </View>
  );
}

export function MobileWorktreeRowFixture() {
  const selected = String(host.params.state ?? "");
  const states = mobileWorkRowsCases(selected);
  const split = Math.ceil(states.length / 2);
  return <View testID="fixture" class="self-start flex-row items-start gap-2 bg-background p-4">
    {[states.slice(0, split), states.slice(split)].map((column) => (
      <View class="items-start gap-1">{column.map((state) => <WorkRow state={state} />)}</View>
    ))}
  </View>;
}
