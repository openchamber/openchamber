import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { InputRef } from "nsh";
import { Input as BaseInput } from "nsh/base";
import { AGENT_MEMORY_BODY_MAX_LENGTH, AGENT_MEMORY_TITLE_MAX_LENGTH } from "@/lib/agentMemoryApi";
import type { AgentMemoryDream, AgentMemoryEntry, AgentMemoryScope } from "@/lib/agentMemoryApi";
import { classifyMemory, memoryViewKey } from "@/lib/agentMemoryBadges";
import type { MemoryBadge } from "@/lib/agentMemoryBadges";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";

import { useEmojiPicker } from "../ported/components/emoji/useEmojiPicker";
import { Button } from "./button";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { KnowledgeMenu } from "./knowledge-actions";
import type { KnowledgeMenuItem } from "./knowledge-actions";
import { KnowledgeCard } from "./knowledge-card";
import { KnowledgeEntryView } from "./knowledge-entry-view";
import { KnowledgeSplit } from "./knowledge-split";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";

type MemoryOutcome = { ok: true } | { ok: false; reason?: string };

type InputHolder = { current: InputRef | null };

export type MemoryData = {
  global: readonly AgentMemoryEntry[];
  project: readonly AgentMemoryEntry[];
  globalFailed: boolean;
  projectFailed: boolean;
  tidyReady: boolean;
  error: string | null;
  dream: { global: AgentMemoryDream | null; project: AgentMemoryDream | null };
};

export type MemoryDeleteRequest = { scope: AgentMemoryScope; memoryId: string; message: string; undoLabel: string; run: () => Promise<boolean>; onFailure: () => void };

export type MemorySectionProps = {
  projectPath: string | null;
  query: string;
  openMemoryId: string | null;
  onOpenMemory: (memoryId: string | null) => void;
  split: boolean;
  memory?: MemoryData;
  deleteEntry?: (scope: AgentMemoryScope, memoryId: string, projectPath: string | null) => Promise<boolean>;
  saveEntry?: (scope: AgentMemoryScope, projectPath: string | null, memoryId: string, patch: { title?: string; body?: string }) => Promise<boolean>;
  undoDream?: (scope: AgentMemoryScope, projectPath: string | null) => Promise<boolean>;
  isPendingDelete?: (scope: AgentMemoryScope, memoryId: string) => boolean;
  scheduleDelete?: (request: MemoryDeleteRequest) => void;
  startMemoryTidy?: (input: { projectPath: string; title: string; memory: { global: AgentMemoryEntry[]; project: AgentMemoryEntry[] } }) => Promise<MemoryOutcome>;
  startMemoryToDocs?: (input: { projectPath: string; title: string; entries: AgentMemoryEntry[] }) => Promise<MemoryOutcome>;
  titleMaxLength?: number;
  bodyMaxLength?: number;
  testID?: string;
};

const EMPTY_MEMORY: MemoryData = {
  global: [],
  project: [],
  globalFailed: false,
  projectFailed: false,
  tidyReady: false,
  error: null,
  dream: { global: null, project: null },
};

const MICRO = "text-[12px] leading-[17px] text-muted-foreground";
const META = "text-[12.5px] leading-[18px] text-muted-foreground";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const failedOutcome = (outcome: MemoryOutcome, failedKey: "rightSidebar.contextNotesTodo.memory.tidy.failed" | "rightSidebar.contextNotesTodo.memory.toDocs.failed") =>
  outcome.ok ? null : t(outcome.reason === "no-model" ? "rightSidebar.contextNotesTodo.memory.tidy.noModel" : failedKey);

function MemoryTidyButton(props: { projectPath: string | null; ready: boolean; start?: MemorySectionProps["startMemoryTidy"]; memory: MemoryData; testID?: string }) {
  const starting = signal(false);
  const click = async () => {
    const projectPath = props.projectPath;
    if (!projectPath || starting() || !props.start) return;
    starting.set(true);
    try {
      const failure = failedOutcome(
        await props.start({
          projectPath,
          title: t("rightSidebar.contextNotesTodo.memory.tidy.sessionTitle"),
          memory: { global: [...props.memory.global], project: [...props.memory.project] },
        }),
        "rightSidebar.contextNotesTodo.memory.tidy.failed",
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error(t("rightSidebar.contextNotesTodo.memory.tidy.failed"));
    } finally {
      starting.set(false);
    }
  };
  return (
    <Tooltip triggerClass="ms-auto shrink-0 flex-row" content={<Text>{t("contextTooltips.workspace.memory.tidy")}</Text>}>
      <Button
        testID={props.testID}
        variant="outline"
        size="xs"
        disabled={!props.ready || starting()}
        onPress={() => void click()}
        class="gap-1 border-status-info-border bg-status-info-background text-status-info hover:bg-status-info-background hover:text-status-info"
      >
        <Icon name={starting() ? "loader-4" : "brush"} class={cx("size-3.5", starting() && "animate-spin")} />
        <Text>{t("rightSidebar.contextNotesTodo.memory.tidy.action")}</Text>
      </Button>
    </Tooltip>
  );
}

function Separator() {
  return (
    <Text accessibilityElementsHidden class={MICRO}>
      ·
    </Text>
  );
}

function DreamLine(props: { dream: AgentMemoryDream; onUndo: () => void; undoing: boolean; testID?: string }) {
  return () => {
    const dream = props.dream;
    const date = new DateTimeFormat(currentIntlLocale(), { day: "numeric", month: "long" }).format(dream.finishedAt);
    const changed = dream.merged + dream.removed + dream.rewritten > 0;
    const summary = dream.undone
      ? t("rightSidebar.contextNotesTodo.memory.dream.undone", { date })
      : dream.status === "failed"
        ? t("rightSidebar.contextNotesTodo.memory.dream.failed", { date })
        : changed
          ? t("rightSidebar.contextNotesTodo.memory.dream.tidied", { date })
          : t("rightSidebar.contextNotesTodo.memory.dream.nothing", { date });
    const counts =
      dream.undone || !changed
        ? []
        : [
            dream.merged > 0 ? t("rightSidebar.contextNotesTodo.memory.dream.merged", { count: dream.merged }) : null,
            dream.removed > 0 ? t("rightSidebar.contextNotesTodo.memory.dream.removed", { count: dream.removed }) : null,
            dream.rewritten > 0 ? t("rightSidebar.contextNotesTodo.memory.dream.rewritten", { count: dream.rewritten }) : null,
          ].filter((entry): entry is string => entry !== null);
    return (
      <View testID={props.testID} class="min-w-0 flex-row flex-wrap items-center gap-x-1.5">
        <Icon name="moon" class="size-3 shrink-0 text-muted-foreground" />
        <Text class={MICRO}>{summary}</Text>
        {counts.map((count) => (
          <>
            <Separator />
            <Text class={MICRO}>{count}</Text>
          </>
        ))}
        {dream.canUndo ? (
          <>
            <Separator />
            <View testID={part(props.testID, "undo")} role="button" disabled={props.undoing} onPress={props.onUndo} class="text-foreground/80 hover:text-foreground disabled:opacity-50">
              <Text class="text-[12px] leading-[17px]">{t("rightSidebar.contextNotesTodo.memory.dream.undo")}</Text>
            </View>
          </>
        ) : null}
      </View>
    );
  };
}

function DocsLine(props: { projectPath: string; entries: AgentMemoryEntry[]; start?: MemorySectionProps["startMemoryToDocs"]; testID?: string }) {
  const starting = signal(false);
  const move = async () => {
    if (!props.start) return;
    starting.set(true);
    try {
      const failure = failedOutcome(
        await props.start({ projectPath: props.projectPath, title: t("rightSidebar.contextNotesTodo.memory.toDocs.sessionTitle"), entries: props.entries }),
        "rightSidebar.contextNotesTodo.memory.toDocs.failed",
      );
      if (failure) toast.error(failure);
    } catch {
      toast.error(t("rightSidebar.contextNotesTodo.memory.toDocs.failed"));
    } finally {
      starting.set(false);
    }
  };
  return (
    <View testID={props.testID} class="min-w-0 flex-row flex-wrap items-center gap-x-1.5">
      <Icon name="file-text" class="size-3 shrink-0 text-muted-foreground" />
      <Text class={MICRO}>{t("rightSidebar.contextNotesTodo.memory.toDocs.summary", { count: props.entries.length })}</Text>
      <Separator />
      <View testID={part(props.testID, "move")} role="button" disabled={starting()} onPress={() => void move()} class="text-foreground/80 hover:text-foreground disabled:opacity-50">
        <Text class="text-[12px] leading-[17px]">{t("rightSidebar.contextNotesTodo.memory.toDocs.action")}</Text>
      </View>
    </View>
  );
}

function MemoryBadgePill(props: { badge: MemoryBadge; testID?: string }) {
  return () =>
    props.badge ? (
      <Text
        testID={props.testID}
        class={cx(
          "shrink-0 rounded-full px-1.5 py-px text-[12px] leading-[17px] font-medium",
          props.badge === "new" ? "bg-status-success/15 text-status-success" : "bg-status-warning/15 text-status-warning",
        )}
      >
        {t(props.badge === "new" ? "rightSidebar.contextNotesTodo.memory.badge.new" : "rightSidebar.contextNotesTodo.memory.badge.changed")}
      </Text>
    ) : null;
}

function MemoryMeta(props: { entry: AgentMemoryEntry; scopeLabel?: string }) {
  return (
    <View class="min-w-0 flex-row flex-wrap items-center gap-x-1.5">
      {props.scopeLabel ? (
        <>
          <Text class={MICRO}>{props.scopeLabel}</Text>
          <Separator />
        </>
      ) : null}
      <Text class={MICRO}>{t(`rightSidebar.contextNotesTodo.memory.type.${props.entry.type}`)}</Text>
      {props.entry.flagged ? (
        <View class="flex-row items-center gap-1 text-status-error">
          <Icon name="error-warning" class="h-3 w-3 shrink-0" />
          <Text class="text-[12px] leading-[17px]">{t("rightSidebar.contextNotesTodo.memory.flagged")}</Text>
        </View>
      ) : null}
    </View>
  );
}

const deleteItem = (onDelete: () => void): KnowledgeMenuItem[] => [
  { id: "delete", label: t("rightSidebar.contextNotesTodo.memory.actions.delete"), destructive: true, onSelect: onDelete },
];

function MemoryCard(props: { entry: AgentMemoryEntry; badge: MemoryBadge; onOpen: () => void; onDelete: () => void; selected: boolean; testID?: string }) {
  const items = () => deleteItem(props.onDelete);
  return (
    <KnowledgeCard
      testID={props.testID}
      selected={props.selected}
      entryId={props.entry.id}
      onOpen={props.onOpen}
      label={props.entry.title}
      header={
        <>
          <MemoryBadgePill testID={part(props.testID, "badge")} badge={props.badge} />
          <Text testID={part(props.testID, "title")} class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] font-medium text-foreground" style={{ writingDirection: "auto" }}>
            {props.entry.title}
          </Text>
        </>
      }
      actions={<KnowledgeMenu items={items()} />}
      menuItems={items()}
      footer={<MemoryMeta entry={props.entry} />}
    >
      <Text testID={part(props.testID, "body")} class={`${META} break-words`} style={{ numberOfLines: 2, writingDirection: "auto" }}>
        {props.entry.body}
      </Text>
    </KnowledgeCard>
  );
}

function MemoryView(props: {
  entry: AgentMemoryEntry;
  badge: MemoryBadge;
  scopeLabel: string;
  onSave: (patch: { title: string; body: string }) => void;
  onDelete: () => void;
  onClose: () => void;
  showBack: boolean;
  titleMaxLength: number;
  bodyMaxLength: number;
  testID?: string;
}) {
  const titleDraft = signal(untracked(() => props.entry.title));
  const bodyDraft = signal(untracked(() => props.entry.body));
  let seen = untracked(() => ({ title: props.entry.title, body: props.entry.body }));

  effect(() => {
    const title = props.entry.title;
    const body = props.entry.body;
    if (title === seen.title && body === seen.body) return;
    const previous = seen;
    seen = { title, body };
    if (untracked(titleDraft) === previous.title && untracked(bodyDraft) === previous.body) {
      titleDraft.set(title);
      bodyDraft.set(body);
    }
  });

  const bodyRef: InputHolder = { current: null };
  const emoji = useEmojiPicker(bodyRef, true, { value: () => untracked(bodyDraft), textClass: "text-[13.5px] leading-[21.94px]" });

  const commit = () => {
    const title = titleDraft().trim();
    const body = bodyDraft().trim();
    if (!title || !body) {
      titleDraft.set(props.entry.title);
      bodyDraft.set(props.entry.body);
      return;
    }
    if (title === props.entry.title && body === props.entry.body) return;
    seen = { title, body };
    props.onSave({ title, body });
  };
  cleanup(() => untracked(commit));

  return (
    <KnowledgeEntryView
      testID={props.testID}
      showBack={props.showBack}
      backLabel={t("rightSidebar.contextNotesTodo.memory.actions.back")}
      onClose={props.onClose}
      meta={
        <View class="min-w-0 flex-row items-center gap-1.5">
          <MemoryBadgePill badge={props.badge} />
          <MemoryMeta entry={props.entry} scopeLabel={props.scopeLabel} />
        </View>
      }
      actions={<KnowledgeMenu alwaysVisible items={deleteItem(props.onDelete)} />}
    >
      <View class="h-full min-h-0 flex-col gap-2">
        <BaseInput
          testID={part(props.testID, "title")}
          value={titleDraft()}
          onChange={({ value }) => titleDraft.set(value.slice(0, props.titleMaxLength))}
          onBlur={commit}
          accessibilityLabel={t("rightSidebar.contextNotesTodo.memory.actions.editTitle")}
          submitBehavior="submit"
          class="w-full shrink-0 bg-transparent text-[14px] font-semibold text-foreground"
        />
        <View class="relative min-h-0 w-full flex-1">
          <BaseInput
            {...emoji.input}
            ref={(ref) => { bodyRef.current = ref; }}
            testID={part(props.testID, "body")}
            multiline
            value={bodyDraft()}
            onChange={(event) => {
              bodyDraft.set(event.value.slice(0, props.bodyMaxLength));
              emoji.input.onChange?.(event);
            }}
            onBlur={() => {
              emoji.input.onBlur();
              commit();
            }}
            accessibilityLabel={t("rightSidebar.contextNotesTodo.memory.actions.editBody")}
            class="min-h-0 w-full flex-1 bg-transparent text-[13.5px] leading-[21.94px] text-foreground"
          />
          {emoji.picker()}
        </View>
      </View>
    </KnowledgeEntryView>
  );
}

export function MemorySection(props: MemorySectionProps) {
  const memory = () => props.memory ?? EMPTY_MEMORY;
  const scope = signal<AgentMemoryScope>("project");
  let scopePicked = false;
  const runtimeIsCurrent = untracked(captureRuntimeInstance);

  effect(() => {
    if (scopePicked) return;
    const { global, project } = memory();
    const current = untracked(scope);
    if (current === "project" && project.length === 0 && global.length > 0) scope.set("global");
    if (current === "global" && global.length === 0 && project.length > 0) scope.set("project");
  });

  const isPending = (memoryScope: AgentMemoryScope, id: string) => props.isPendingDelete?.(memoryScope, id) === true;
  const entries = () => (scope() === "global" ? memory().global : memory().project);
  const scopeFailed = () => (scope() === "global" ? memory().globalFailed : memory().projectFailed);
  const viewKey = () => memoryViewKey(scope(), props.projectPath);
  const baseline = signal(0);

  effect(() => {
    const key = viewKey();
    baseline.set(useUIStore.getState().agentMemoryViewedAt[key] ?? 0);
    return () => useUIStore.getState().markAgentMemoryViewed(key, Date.now());
  });

  const visibleEntries = () => entries().filter((entry) => !isPending(scope(), entry.id) && matchesRankQuery([entry.title, entry.body], props.query));

  let followedQuery = "";
  effect(() => {
    const trimmed = props.query.trim();
    if (trimmed === followedQuery) return;
    followedQuery = trimmed;
    if (!trimmed || untracked(visibleEntries).length > 0) return;
    const other: AgentMemoryScope = untracked(scope) === "global" ? "project" : "global";
    const otherEntries = other === "global" ? memory().global : memory().project;
    if (otherEntries.some((entry) => matchesRankQuery([entry.title, entry.body], props.query))) scope.set(other);
  });

  const openEntry = () => (props.openMemoryId ? entries().find((entry) => entry.id === props.openMemoryId) ?? null : null);

  effect(() => {
    if (props.openMemoryId && !openEntry()) untracked(() => props.onOpenMemory(null));
  });

  const remove = (memoryId: string) => {
    const memoryScope = scope();
    if (props.openMemoryId === memoryId) props.onOpenMemory(null);
    const { deleteEntry, projectPath } = props;
    const run = () => deleteEntry?.(memoryScope, memoryId, projectPath) ?? Promise.resolve(false);
    const onFailure = () => {
      const detail = memory().error;
      toast.error(t("rightSidebar.contextNotesTodo.memory.toast.deleteFailed"), detail ? { description: detail } : undefined);
    };
    const request: MemoryDeleteRequest = {
      scope: memoryScope,
      memoryId,
      message: t("rightSidebar.contextNotesTodo.deleted.memory"),
      undoLabel: t("rightSidebar.contextNotesTodo.undo"),
      run,
      onFailure,
    };
    if (props.scheduleDelete) {
      props.scheduleDelete(request);
      return;
    }
    void run().then((done) => {
      if (!done) onFailure();
    });
  };

  const save = async (memoryScope: AgentMemoryScope, projectPath: string | null, memoryId: string, patch: { title?: string; body?: string }) => {
    if (runtimeIsCurrent() && await props.saveEntry?.(memoryScope, projectPath, memoryId, patch)) return;
    const detail = memory().error;
    toast.error(t("rightSidebar.contextNotesTodo.memory.toast.saveFailed"), detail ? { description: detail } : undefined);
  };

  const scopeDream = () => (scope() === "global" ? memory().dream.global : memory().dream.project);
  const toDocsEntries = () => {
    const ids = new Set(scope() === "project" ? scopeDream()?.toDocs ?? [] : []);
    return memory().project.filter((entry) => ids.has(entry.id));
  };
  const undoing = signal(false);
  const undoDream = async () => {
    undoing.set(true);
    const undone = (await props.undoDream?.(scope(), props.projectPath)) === true;
    undoing.set(false);
    if (!undone) toast.error(t("rightSidebar.contextNotesTodo.memory.dream.undoFailed"));
  };

  const scopeOptions = () => [
    {
      id: "project" as const,
      label: t("rightSidebar.contextNotesTodo.memory.scope.project"),
      tooltip: t("contextTooltips.workspace.memory.scope.project"),
      count: memory().project.length,
    },
    {
      id: "global" as const,
      label: t("rightSidebar.contextNotesTodo.memory.scope.global"),
      tooltip: t("contextTooltips.workspace.memory.scope.global"),
      count: memory().global.length,
    },
  ];

  const opened = computed(() => {
    const entry = openEntry();
    return entry ? [entry] : [];
  });
  const isOpen = computed(() => opened().length > 0);
  const openView = () => isOpen() ? <Each of={opened()} key={(entry) => entry.id}>{(entry) => {
    const { id, memoryScope, projectPath } = untracked(() => ({ id: entry().id, memoryScope: scope(), projectPath: props.projectPath }));
    return (
      <MemoryView
        testID={part(props.testID, "view")}
        entry={entry()}
        badge={classifyMemory(entry(), baseline())}
        scopeLabel={scopeOptions().find((option) => option.id === scope())?.label ?? ""}
        onSave={(patch) => void save(memoryScope, projectPath, id, patch)}
        onDelete={() => remove(id)}
        showBack={!props.split}
        onClose={() => props.onOpenMemory(null)}
        titleMaxLength={props.titleMaxLength ?? AGENT_MEMORY_TITLE_MAX_LENGTH}
        bodyMaxLength={props.bodyMaxLength ?? AGENT_MEMORY_BODY_MAX_LENGTH}
      />
    );
  }}</Each> : null;

  const list = () => (
    <View testID={props.testID} class="flex-col gap-2">
      <View class="flex-row items-center gap-1">
        <View role="group" accessibilityLabel={t("rightSidebar.contextNotesTodo.memory.scope.label")} class="flex-row items-center gap-1">
          {scopeOptions().map((option) => (
            <Tooltip sideOffset={6} content={<Text>{option.tooltip}</Text>}>
              <Button
                testID={part(props.testID, `scope-${option.id}`)}
                variant="chip"
                size="xs"
                pressed={scope() === option.id}
                class="font-normal"
                onPress={() => {
                  scopePicked = true;
                  scope.set(option.id);
                }}
                label={`${option.label} ${option.count}`}
              />
            </Tooltip>
          ))}
        </View>
        <MemoryTidyButton testID={part(props.testID, "tidy")} projectPath={props.projectPath} ready={memory().tidyReady} start={props.startMemoryTidy} memory={memory()} />
      </View>
      {(() => {
        const dream = scopeDream();
        return dream ? <DreamLine testID={part(props.testID, "dream")} dream={dream} undoing={undoing()} onUndo={() => void undoDream()} /> : null;
      })()}
      {scope() === "project" && props.projectPath && toDocsEntries().length > 0 ? (
        <DocsLine testID={part(props.testID, "docs")} projectPath={props.projectPath} entries={toDocsEntries()} start={props.startMemoryToDocs} />
      ) : null}
      {scope() === "project" && !props.projectPath ? (
        <Text testID={part(props.testID, "empty")} class={META}>{t("rightSidebar.contextNotesTodo.memory.empty.noProject")}</Text>
      ) : scopeFailed() ? (
        <Text testID={part(props.testID, "empty")} class={META}>{t("rightSidebar.contextNotesTodo.memory.empty.unavailable")}</Text>
      ) : visibleEntries().length === 0 ? (
        <Text testID={part(props.testID, "empty")} class={META}>
          {props.query.trim() ? t("rightSidebar.contextNotesTodo.memory.empty.noMatches") : t("rightSidebar.contextNotesTodo.memory.empty.nothing")}
        </Text>
      ) : (
        <View role="list" class="flex-col gap-1.5">
          {visibleEntries().map((entry) => (
            <MemoryCard
              testID={part(props.testID, `card-${entry.id}`)}
              selected={props.split && entry.id === props.openMemoryId}
              entry={entry}
              badge={classifyMemory(entry, baseline())}
              onOpen={() => props.onOpenMemory(entry.id)}
              onDelete={() => remove(entry.id)}
            />
          ))}
        </View>
      )}
    </View>
  );

  return () => {
    if (props.split) return <KnowledgeSplit list={list()} detail={openView()} emptyLabel={t("rightSidebar.contextNotesTodo.memory.selectHint")} />;
    return openView() ?? list();
  };
}
