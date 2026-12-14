import { cleanup, effect, untracked } from "nsh";

import { trace, tracing } from "../testbuild/trace";
import type { ComposerFormProps } from "./render-composer-form";

const RATE_WINDOW_MS = 5000;

const SCALAR_PROPS = [
  "sessionId", "directory", "selectionDirectory", "newSessionDraftOpen", "inputMode", "isMobile", "isVSCode", "expansion",
  "mobileComposerExpanded", "radius", "columnMaxWidth", "columnPadding", "inputBarOffset", "keyboardOpen", "mobileReturnKeySends",
  "inputSpellcheckEnabled", "editorAutoCorrect", "useCompactChatPlaceholder", "hasContent", "pendingFirstSend", "canSend",
  "unavailableDraftMachine", "canAbort", "isPageWaiting", "sessionBusy", "autoReviewRunning", "localCommand", "columnPinned",
  "hasOpenDropdown", "isEditorComposing", "isBtwActive", "isBtwPanelVisible", "hasPendingPermission", "messageSelectionActive",
  "recordingActive", "desktopDictating", "mobileDictationVisible", "dictationContentHeight", "dictationHeightLimit",
  "historySearchOpen", "isDragging", "isInternalDrag",
] as const satisfies readonly (keyof ComposerFormProps)[];

type FormInputs = Map<string, string>;

function readFormInputs(props: ComposerFormProps): FormInputs {
  const inputs: FormInputs = new Map();
  for (const key of SCALAR_PROPS) inputs.set(key, String(JSON.stringify(props[key])));
  inputs.set("footer", JSON.stringify({
    messageLength: props.footer.messageLength, sendLabel: props.footer.sendLabel, dictationActive: props.footer.dictationActive,
  }));
  inputs.set("pill.messageLength", String(props.pill.message.length));
  inputs.set("attachmentFilenames", String(props.attachmentFilenames?.length ?? 0));
  inputs.set("draftTargets", JSON.stringify(props.draftTargets ? { showSelectors: props.draftTargets.showSelectors } : null));
  inputs.set("draftPresentation", JSON.stringify(props.draftPresentation
    ? { heading: props.draftPresentation.heading, projectLabel: props.draftPresentation.projectLabel ?? null } : null));
  inputs.set("largeTextPasteOffer", String(props.largeTextPasteOffer?.id ?? null));
  inputs.set("autocomplete", String(Boolean(props.autocomplete)));
  inputs.set("historySearch", String(Boolean(props.historySearch)));
  inputs.set("mobileComment", String(props.mobileComment?.draft.generation ?? null));
  inputs.set("parallel", String(props.parallel?.parallel.isActive ?? null));
  inputs.set("mobileShell.expanded", String(props.isMobile ? props.mobileShell?.expanded() ?? null : null));
  return inputs;
}

function changedInputs(previous: FormInputs | null, next: FormInputs): string[] {
  if (!previous) return ["mount"];
  return [...next.keys()].filter((key) => previous.get(key) !== next.get(key));
}

export function traceComposerFormRenders(props: ComposerFormProps): void {
  if (!tracing("chat-focus")) return;
  let renders = 0;
  let inWindow = 0;
  let previous: FormInputs | null = null;
  effect(() => {
    const inputs = readFormInputs(props);
    renders += 1;
    inWindow += 1;
    const changed = changedInputs(previous, inputs);
    previous = inputs;
    untracked(() => trace("chat-focus", "composer-form-render", { n: renders, changed, inputs, t: Date.now() }));
  });
  const timer = setInterval(() => {
    trace("chat-focus", "composer-form-render-rate", { count: inWindow, perSecond: inWindow / (RATE_WINDOW_MS / 1000), windowMs: RATE_WINDOW_MS, total: renders, t: Date.now() });
    inWindow = 0;
  }, RATE_WINDOW_MS);
  cleanup(() => clearInterval(timer));
}
