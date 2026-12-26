// React's useColumnTurnNavigation and usePromptRail for the desktop ChatColumn: the prompt
// navigator rail over the transcript, and the prompts and turn steps the Conversation Timeline
// reads. The prompts come from the transcript store (chat/prompt-previews.ts says what text they
// carry); the active turn is the turn at the top of the view, which the Transcript reports as the
// reader scrolls.
import { effect, platform, signal } from "nsh";

import { resolveTurnOffsetTarget } from "@/components/chat/hooks/useChatTurnNavigation";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { createChosenTurn } from "../../chat/active-turn";
import type { PromptContext } from "../../chat/message-contexts";
import { filterPromptEntries, getMessagePreview } from "../../chat/prompt-preview-text";
import { promptEntriesOf, promptRailOf, railActiveTurnId, timelinePromptOf, type PromptPreview } from "../../chat/prompt-previews";
import { translateUi } from "../../lib/i18n/ui-translate";
import { memo, select } from "../../state/bind";
import type { TranscriptStore } from "../../stores/transcript";
import { PromptRailSlot } from "../../ui/chat-viewport";

const noop = () => undefined;

// The rail draws and searches as React's: getMessagePreview's labelled summaries, the whole text's match.
const RAIL_PROPS = {
  getMessagePreview: (parts: Parameters<typeof getMessagePreview>[0], maxLength: number) => getMessagePreview(parts, maxLength, translateUi),
  filterPromptEntries,
};

export function createPromptNavigation(options: {
  transcript: TranscriptStore;
  sessionId: () => string | null;
  directory: () => string | null;
  /** The column shows its transcript (no placeholder over it). */
  transcriptShown: () => boolean;
  /** The comments folded into each prompt (chat/message-contexts.ts), as React's attachSyntheticContext folds them. */
  contextsOf: (messageId: string) => readonly PromptContext[];
  resumeToBottom: () => void;
  testID?: string;
}) {
  const { transcript } = options;
  const enabled = select(useUIStore, (state) => state.promptNavigatorEnabled);
  const promptsAreOwn = select(useGlobalSessionsStore, (state) => isOperatorChildSession(state.entityById.get(options.sessionId() ?? "")));
  const seenTurn = signal<string | null>(null);
  const chosen = createChosenTurn();
  // React's showPromptNavigator: not on phones, not in mini chat (another column), with the
  // setting on and at least two turns.
  const showPromptNavigator = memo(() => platform.idiom !== "phone" && enabled() && transcript.prompts().length >= 2);
  const entriesOf = (prompts: readonly PromptPreview[]) => promptEntriesOf(options.sessionId() ?? "", prompts, transcript.promptTexts(), options.contextsOf);
  const shownEntries = () => entriesOf(transcript.shownPromptPreviews());
  // The whole texts are read only while the rail can show.
  const rail = memo(() => promptRailOf(showPromptNavigator() ? shownEntries() : [], promptsAreOwn()));
  const activeTurn = memo(() => {
    const { promptPreviewsByTurnId } = rail();
    return railActiveTurnId(seenTurn(), transcript.turnIds(), (turnId) => promptPreviewsByTurnId.has(turnId));
  });
  effect(() => {
    if (!showPromptNavigator()) useUIStore.getState().setPromptNavigatorPanelOpen(false);
  });
  effect(() => {
    options.sessionId();
    chosen.forget();
    seenTurn.set(null);
  });

  const selectTurn = (turnId: string) => {
    chosen.choose(turnId);
    seenTurn.set(turnId);
    transcript.revealMessage(turnId);
  };

  return {
    onActiveTurn: (turnId: string | null) => {
      if (chosen.accepts(turnId)) seenTurn.set(turnId);
    },
    timelinePrompts: () => entriesOf(transcript.promptPreviews()).map(timelinePromptOf),
    /** React's scrollByTurnOffset over the prompts, from the active turn or the last one. */
    scrollByTurnOffset: (offset: number, { resumePastEnd = true }: { resumePastEnd?: boolean } = {}) => {
      const ids = promptRailOf(shownEntries(), promptsAreOwn()).promptTurnIds;
      const target = resolveTurnOffsetTarget(ids, transcript.turnIds(), seenTurn(), offset);
      if (target.kind === "turn") selectTurn(target.turnId);
      else if (target.kind === "resume" && resumePastEnd) options.resumeToBottom();
      else if (target.kind === "resume" && !target.belowLastPrompt) selectTurn(ids[ids.length - 1]);
    },
    rail: () => (
      <PromptRailSlot
        testID={options.testID}
        shown={options.transcriptShown() && showPromptNavigator()}
        rail={{ ...rail(), railActiveTurnId: activeTurn() }}
        railProps={RAIL_PROPS}
        sessionId={options.sessionId() ?? ""}
        directory={options.directory() ?? undefined}
        onSelectTurn={selectTurn}
        canLoadEarlier={false}
        isLoadingOlder={false}
        onLoadEarlier={noop}
      />
    ),
  };
}
