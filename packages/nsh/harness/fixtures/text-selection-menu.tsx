import { host, keymap, signal, View } from "nsh";
import type { ViewRef } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import type { MobileCommentScope } from "@/components/chat/composer/comment/mobileCommentDraft";
import { useUIStore } from "@/stores/useUIStore";

import german from "../../src/lib/i18n/catalogs/de.json";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { TextSelectionMenu } from "../../src/ui/text-selection-menu";
import type { NativeTextSelection, TextSelectionEvent } from "../../src/ui/text-selection-menu";
import {
  TEXT_SELECTION_DIRECTORY,
  TEXT_SELECTION_FRAME_HEIGHT,
  TEXT_SELECTION_MESSAGE_ID,
  TEXT_SELECTION_TEXT,
  textSelectionActions,
  textSelectionStateOf,
} from "../../src/ui/text-selection-menu.states";
import { probe } from "../probe";

export function TextSelectionMenuFixture() {
  const state = textSelectionStateOf(String(host.params.state ?? ""));
  if (state.locale) {
    addTranslations({ de: german });
    setLocale(state.locale);
  }
  useUIStore.setState({ isMobile: state.mobile });

  const container = signal<ViewRef | null>(null);
  const reading = signal(state.reading);
  const session = signal({ id: state.sessionId });
  const cleared = probe(`${state.id}-clear`);
  const nativeCleared = probe(`${state.id}-native-clear`);
  const focused = probe(`${state.id}-focus`);
  const quoted = probe(`${state.id}-quote`);
  const asked = probe(`${state.id}-ask`);
  const drafted = probe(`${state.id}-draft`);
  const ran = probe(`${state.id}-action`);
  const played = probe(`${state.id}-play`);
  const stopped = probe(`${state.id}-stop`);
  const noted = probe(`${state.id}-note`);
  let offset = { x: 0, y: 0 };
  let selected = true;

  const fieldBuilt = probe(`${state.id}-field-built`);
  const noFilenames: ReadonlySet<string> = new Set();
  const commentImagePaste: CommentImagePaste = {
    takePastedImages: () => null,
    attachCitedImages: () => Promise.resolve(),
    discardPastedImages: () => undefined,
    snapshotPastedImages: () => new Map(),
    adoptPastedImages: () => undefined,
    get pendingFilenames() {
      fieldBuilt();
      return noFilenames;
    },
  };

  const opened = probe(`${state.id}-mobile-comment`);
  const scope: MobileCommentScope = { runtimeKey: getRuntimeKey(), directory: TEXT_SELECTION_DIRECTORY, sessionKey: state.sessionId ?? "ses_selection_1" };
  const controller = {
    getScope: () => scope,
    open: () => {
      opened();
      return true;
    },
  };

  const pageRect = () => ({ ...state.rect, left: state.rect.left + offset.x, top: state.rect.top + offset.y });

  const textSelection: NativeTextSelection = {
    observe: (node, _options, listener: (event: TextSelectionEvent) => void) => {
      let live = true;
      void node.measure().then((measured) => {
        if (!live) return;
        if (measured) offset = measured.pagePosition;
        listener({ type: "selection", text: TEXT_SELECTION_TEXT, rect: pageRect(), frame: true, clear: cleared });
      });
      const unbind = keymap.bind("a", () => listener({ type: "typed", text: "a" }), { when: "notEditing", passThrough: true });
      const anywhere = { forFocus: true, when: "always", overFocused: true } as const;
      const unbindMove = keymap.bind("f7", () => {
        selected = true;
        offset = { ...offset, y: offset.y + 5 };
        listener({ type: "moved" });
      }, anywhere);
      const unbindRefresh = keymap.bind("f8", () => session.set({ id: state.sessionId }), anywhere);
      return () => {
        live = false;
        unbind();
        unbindMove();
        unbindRefresh();
      };
    },
    measure: () => (selected ? pageRect() : null),
    hasSelection: () => selected,
    clear: () => {
      selected = false;
      nativeCleared();
    },
  };

  return (
    <View
      testID="fixture"
      class="relative self-start bg-background text-foreground"
      style={{ width: state.width, height: TEXT_SELECTION_FRAME_HEIGHT, direction: state.direction }}
    >
      <View ref={container.set} testID={`${state.id}-container`} class="absolute inset-0" />
      <TextSelectionMenu
        testID={state.id}
        containerRef={container}
        readingKey={TEXT_SELECTION_MESSAGE_ID}
        canReadAloud={state.canReadAloud}
        frameSelections
        textSelection={textSelection}
        currentSessionId={session().id}
        columnPinned
        commentImagePaste={commentImagePaste}
        focusColumnInput={focused}
        setPendingInputText={quoted}
        requestBtwComposer={asked}
        addDraft={() => {
          drafted();
          return "draft-1";
        }}
        mobileCommentController={controller}
        messageTTS={{
          get isPlaying() {
            return reading();
          },
          play: () => {
            played();
            reading.set(true);
          },
          stop: () => {
            stopped();
            reading.set(false);
          },
        }}
        selectionActions={state.actions ? textSelectionActions : []}
        runSelectionAction={ran}
        isVSCodeRuntime={state.vscode}
        selectionDirectory={TEXT_SELECTION_DIRECTORY}
        currentProjectRef={{ id: "project-1", path: TEXT_SELECTION_DIRECTORY }}
        summarizeSelectionForNotes={() => new Promise<string>(() => undefined)}
        createNote={() => {
          noted();
          return Promise.resolve(true);
        }}
      />
    </View>
  );
}
