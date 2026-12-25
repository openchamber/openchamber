import { computed, effect, signal, untracked, View } from "nsh";

import { getContextObligatoryMessages } from "@/lib/contextObligatoryMessages";
import type { ContextObligatoryMessage } from "@/lib/contextObligatoryMessages";
import { opencodeClient } from "@/lib/opencode/client";
import type { Part, Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { takesPointerClass } from "./dropdown-menu/menu-held-area";
import { Icon } from "./icon";
import { plainToast as toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { WorkStatusRow, WorkStatusSection } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

export type WorkStatusPinnedSectionProps = {
  sessionId: string | null;
  directory: string | null;
  directorySession?: Session;
  parts?: Readonly<Record<string, readonly Part[] | undefined>>;
  messageFocusInFlightId?: string | null;
  requestMessageFocus?: (sessionId: string, messageId: string) => void;
  setContextObligatoryMessage?: (sessionId: string, directory: string | null, message: ContextObligatoryMessage, pinned: boolean) => Promise<void>;
  leaveWorkStatus?: () => void;
  reportWorkStatusPresence?: (id: string, present: boolean) => void;
  testID?: string;
};

type Fetched = { key: string; texts: ReadonlyMap<string, string | null> };

type PinnedEntry = { id: string; text: string | null };

const firstText = (parts: readonly Part[] | undefined, sessionID?: string, messageID?: string): string | null => {
  const text = (parts ?? []).find(
    (part): part is Extract<Part, { type: "text" }> => part.type === "text"
      && (!sessionID || part.sessionID === sessionID)
      && (!messageID || part.messageID === messageID),
  )?.text;
  if (!text) return null;
  const plain = text
    .replace(/^\s*(`{3,}|~{3,})[^\n]*$/gm, "")
    .replace(/^\s*(>\s*)+/gm, "")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain || null;
};

const sameTexts = (a: readonly (string | null)[], b: readonly (string | null)[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export function WorkStatusPinnedSection(props: WorkStatusPinnedSectionProps) {
  const touch = WorkStatusTouch();
  const globalSession = select(useGlobalSessionsStore, (state) => (props.sessionId ? state.entityById.get(props.sessionId) : undefined));
  const session = computed(() => props.directorySession ?? globalSession());
  const entries = computed(() => getContextObligatoryMessages(session()));
  const loadedTexts = computed(
    () => entries().map((entry) => firstText(props.parts?.[entry.id], props.sessionId ?? undefined, entry.id)),
    { equals: sameTexts },
  );
  const busyId = signal<string | null>(null);
  const fetched = signal<Fetched>({ key: "", texts: new Map() });
  const fetchKey = () => `${props.sessionId ?? ""}\u0000${props.directory ?? ""}`;
  const fetchedTexts = () => (fetched().key === fetchKey() ? fetched().texts : null);
  const unresolvedKey = computed(() => {
    const texts = loadedTexts();
    const known = fetchedTexts();
    return entries()
      .filter((entry, index) => texts[index] === null && !known?.has(entry.id))
      .map((entry) => entry.id)
      .join(" ");
  });

  effect(() => {
    const sessionId = props.sessionId;
    const directory = props.directory;
    const key = fetchKey();
    const unresolved = unresolvedKey();
    if (!sessionId || !unresolved) return;
    let cancelled = false;
    const ids = unresolved.split(" ");
    void Promise.all(ids.map((id) => opencodeClient.getSessionMessage(sessionId, id, directory)
      .then((message) => firstText(message.parts, sessionId, id))
      .catch(() => null)))
      .then((texts) => {
        if (cancelled) return;
        const current = untracked(fetched);
        const next = new Map(current.key === key ? current.texts : []);
        ids.forEach((id, index) => next.set(id, texts[index]));
        fetched.set({ key, texts: next });
      });
    return () => {
      cancelled = true;
    };
  });

  const pinned = computed((): PinnedEntry[] => {
    const texts = loadedTexts();
    const known = fetchedTexts();
    return entries().map((entry, index) => ({ id: entry.id, text: texts[index] ?? known?.get(entry.id) ?? null }));
  });

  const handleUnpin = async (messageId: string) => {
    const sessionId = props.sessionId;
    if (!sessionId || untracked(busyId)) return;
    busyId.set(messageId);
    try {
      await props.setContextObligatoryMessage?.(sessionId, props.directory, { id: messageId, createdAt: 0, role: "user" }, false);
    } catch {
      toast.error(t("chat.workStatus.pinned.unpinFailed"));
    } finally {
      if (untracked(busyId) === messageId) busyId.set(null);
    }
  };

  const handleReveal = (messageId: string) => {
    const sessionId = props.sessionId;
    if (!sessionId) return;
    props.requestMessageFocus?.(sessionId, messageId);
    props.leaveWorkStatus?.();
  };

  const present = computed(() => pinned().length > 0);
  effect(() => {
    const shown = present();
    const report = props.reportWorkStatusPresence;
    report?.("pinned", shown);
    return () => report?.("pinned", false);
  });

  return () => pinned().length === 0 ? null : (
    <View testID={props.testID} class="flex-col">
      <WorkStatusSection title={t("chat.workStatus.section.pinned")} icon="pushpin">
        {pinned().map((entry, index) => (
          <WorkStatusRow
            leading={(
              <Tooltip
                side="top"
                sideOffset={4}
                triggerClass={`${takesPointerClass()} shrink-0 flex-row`}
                content={t("chat.workStatus.pinned.unpin")}
              >
                <TooltipPressable
                  testID={props.testID ? `${props.testID}-unpin-${index}` : undefined}
                  role="button"
                  accessibilityLabel={t("chat.workStatus.pinned.unpin")}
                  accessibilityState={{ disabled: busyId() === entry.id }}
                  disabled={busyId() === entry.id}
                  onPress={() => void handleUnpin(entry.id)}
                  class={`-m-0.5 shrink-0 rounded p-0.5 transition-opacity ${busyId() === entry.id ? "opacity-40" : "opacity-70 hover:opacity-100"}`}
                >
                  <Icon name="pushpin-2-fill" class={`${touch ? "size-4" : "size-[0.8125rem]"} text-primary`} />
                </TooltipPressable>
              </Tooltip>
            )}
            muted
            label={entry.text ?? t("chat.workStatus.pinned.unavailable")}
            labelDir={entry.text ? "auto" : undefined}
            value={props.messageFocusInFlightId === entry.id
              ? <Icon testID={props.testID ? `${props.testID}-loader-${index}` : undefined} name="loader-4" class="size-[0.8125rem] animate-spin text-muted-foreground" />
              : undefined}
            onClick={() => handleReveal(entry.id)}
            ariaLabel={t("chat.workStatus.pinned.reveal")}
          />
        ))}
      </WorkStatusSection>
    </View>
  );
}
