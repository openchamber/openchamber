import { useState } from "react";

import { ChatQuoteHighlightContext, type ChatQuoteHighlightApi } from "@/components/chat/hooks/chatQuoteHighlightStore";
import { ComposerContextRows } from "@/components/chat/composer/ui/ComposerContextRows";
import { foldContextRows } from "@/components/chat/composer/ui/contextRowFold";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useInputStore } from "@/sync/input-store";

import { ATTACHED_FILES, composerContextRowsStates } from "../../../src/ui/composer-context-rows.states";
import { Tagger } from "./tag";

type AttachedFile = ReturnType<typeof useInputStore.getState>["attachedFiles"][number];

const quoteHighlights: ChatQuoteHighlightApi = {
  publishMarks: () => undefined,
  focusMark: () => undefined,
  reveal: () => undefined,
};

const keyOf = (state: (typeof composerContextRowsStates)[number]) =>
  state.target ? getInlineCommentDraftKey(getRuntimeKey(), state.target.directory, state.target.sessionKey) : null;

function installStores() {
  const drafts: Record<string, (typeof composerContextRowsStates)[number]["drafts"]> = {};
  for (const state of composerContextRowsStates) {
    const key = keyOf(state);
    if (key) drafts[key] = state.drafts;
  }
  useInlineCommentDraftStore.setState({ drafts });
  const files: AttachedFile[] = ATTACHED_FILES.map((file) => ({
    ...file,
    file: new File([new Uint8Array(4)], file.filename, { type: "image/png" }),
    dataUrl: "data:image/png;base64,AAAA",
    mimeType: "image/png",
    size: 4,
    source: "local",
  }));
  useInputStore.setState({ attachedFiles: files });
}

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagClosed = (row: Element, rowID: string) => {
  const spans = Array.from(row.querySelectorAll(":scope > span"));
  const actions = spans[spans.length - 1];
  set(actions, `${rowID}-actions`);
  for (const span of spans.slice(1, -1)) {
    if (span.classList.contains("text-foreground")) set(span, `${rowID}-comment`);
    else if (span.classList.contains("flex-1") && span.textContent === "Add an optional comment...") set(span, `${rowID}-placeholder`);
    else set(span, `${rowID}-snippet`);
  }
  set(row.querySelector(':scope > button[aria-label^="Open file"]'), `${rowID}-source`);
  set(row.querySelector(":scope > svg[aria-label]"), `${rowID}-screenshot-icon`);
  set(actions?.querySelector('button[aria-label="Show in the original message"]'), `${rowID}-reveal`);
  set(actions?.querySelector('button[aria-label="Remove"]'), `${rowID}-remove`);
};

const tagOpen = (row: Element, rowID: string) => {
  const header = row.querySelector(':scope > [role="button"]');
  set(header, `${rowID}-header`);
  set(header?.querySelector(':scope > button[aria-label^="Open file"]'), `${rowID}-source`);
  set(header?.querySelector(":scope > span[title]"), `${rowID}-title`);
  const actions = header?.querySelector(":scope > span:last-child");
  set(actions, `${rowID}-actions`);
  set(actions?.querySelector('button[aria-label="Remove"]'), `${rowID}-remove`);
  for (const child of Array.from(row.children).slice(1)) {
    if (child.classList.contains("max-h-60")) set(child, `${rowID}-quote`);
    else if (child.classList.contains("group/shot")) {
      set(child, `${rowID}-screenshot`);
      const buttons = child.querySelectorAll(":scope > button");
      set(buttons[0], `${rowID}-screenshot-chip`);
      set(child.querySelector('button[aria-label="Remove screenshot"]'), `${rowID}-remove-screenshot`);
    } else if (child.classList.contains("whitespace-pre-wrap")) set(child, `${rowID}-comment`);
    else set(child, `${rowID}-editor`);
  }
};

const tagState = (root: HTMLElement, state: (typeof composerContextRowsStates)[number]) => {
  const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
  const list = frame?.firstElementChild;
  if (!list) return;
  set(list, state.id);
  const key = keyOf(state);
  const drafts = key ? useInlineCommentDraftStore.getState().drafts[key] ?? [] : [];
  const more = list.querySelector(":scope > button");
  set(more, `${state.id}-more`);
  const showAll = more?.textContent === "Show less";
  const keepId = state.surfaceActive ? drafts.filter((draft) => draft.composing).at(-1)?.id ?? null : null;
  const { visible } = foldContextRows(drafts, { limit: 4, showAll, keepId });
  const rows = Array.from(list.querySelectorAll('[role="button"][aria-expanded="false"], .oc-tile'))
    .filter((element) => !element.parentElement?.closest(".oc-tile"));
  rows.forEach((row, index) => {
    const draft = visible[index];
    if (!draft) return;
    const rowID = `${state.id}-row-${draft.id}`;
    set(row, rowID);
    if (row.classList.contains("oc-tile")) tagOpen(row, rowID);
    else tagClosed(row, rowID);
  });
};

const tagAll = (root: HTMLElement) => {
  for (const state of composerContextRowsStates) tagState(root, state);
};

const onOpenAttachment = () => undefined;

export function ComposerContextRowsFixture() {
  useState(() => {
    installStores();
    return true;
  });
  return (
    <I18nProvider>
      <ChatQuoteHighlightContext.Provider value={quoteHighlights}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {composerContextRowsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <ComposerContextRows
                draftTarget={state.target}
                isMobile={state.isMobile}
                onOpenAttachment={onOpenAttachment}
                surfaceActive={state.surfaceActive}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tagAll} />
      </ChatQuoteHighlightContext.Provider>
    </I18nProvider>
  );
}
