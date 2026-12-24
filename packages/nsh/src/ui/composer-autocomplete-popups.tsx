import { computed, untracked, View } from "nsh";
import type { AutocompleteKind } from "@/components/chat/composer/language/triggers";
import type { GuestMention } from "@/lib/guests/mentions";
import type { Session } from "@/lib/opencode/model";
import { useSnippetsStore, type SnippetQuickCreate } from "@/stores/useSnippetsStore";
import type { Snippet } from "@/types/snippet";

import { select } from "../state/bind";
import { CommandAutocomplete } from "./command-autocomplete";
import type { CommandAutocompleteHandle, CommandInfo } from "./command-autocomplete";
import { EmojiAutocomplete } from "./emoji-autocomplete";
import type { EmojiAutocompleteHandle, EmojiAutocompleteProps } from "./emoji-autocomplete";
import { FileMentionAutocomplete } from "./file-mention-autocomplete";
import type { FileMentionAutocompleteProps, FileMentionHandle } from "./file-mention-autocomplete";
import { GlassPopupMotion } from "./glass-popup-motion";
import { liveProps } from "./live-props";
import { SkillAutocomplete } from "./skill-autocomplete";
import type { SkillAutocompleteHandle, SkillAutocompleteProps } from "./skill-autocomplete";
import { SnippetAutocomplete } from "./snippet-autocomplete";
import type { SnippetAutocompleteHandle } from "./snippet-autocomplete";

export interface AutocompleteOverlayPosition {
  top: number;
  left: number;
  width: number;
  place: "above" | "below";
  maxHeight: number;
}

type OwnMentionProps = "searchQuery" | "onFileSelect" | "onAgentSelect" | "onSessionSelect" | "onExtensionMentionSelect" | "currentSessionId" | "onClose" | "style" | "ref";

export type ComposerAutocompletePopupsProps = {
  open: AutocompleteKind | null;
  query: string;
  overlayPosition: AutocompleteOverlayPosition | null;
  commandRef: (handle: CommandAutocompleteHandle | null) => void;
  skillRef: (handle: SkillAutocompleteHandle | null) => void;
  snippetRef: (handle: SnippetAutocompleteHandle | null) => void;
  mentionRef: (handle: FileMentionHandle | null) => void;
  emojiRef: (handle: EmojiAutocompleteHandle | null) => void;
  onCommandSelect: (command: CommandInfo) => void;
  onSkillSelect: (skillName: string) => void;
  onSnippetSelect: (snippet: Snippet, trigger: string) => void;
  snippetDraftText?: string;
  onSnippetDraftSaved?: (name: string) => void;
  onFileSelect: (file: { name: string; path: string; relativePath?: string }) => void;
  onAgentSelect: (agentName: string) => void;
  onSessionSelect?: (session: Session) => void;
  onExtensionMentionSelect?: (mention: GuestMention) => void;
  currentSessionId: string | null;
  onEmojiSelect: (emoji: string) => void;
  onClose: () => void;
  mentionProps?: Omit<FileMentionAutocompleteProps, OwnMentionProps>;
  commandProps?: Pick<Parameters<typeof CommandAutocomplete>[0], "commandsWithMetadata" | "refreshCommands" | "guestCommands">;
  skillProps?: Pick<SkillAutocompleteProps, "filteredSkills" | "skillsLoading">;
  emojiProps?: Pick<EmojiAutocompleteProps, "results" | "emojiTable">;
  testID?: string;
};

type CaretStyle = {
  left: number;
  right: "auto";
  top: number;
  bottom: "auto";
  width: number;
  maxWidth: number;
  maxHeight: number;
  marginBottom: number;
  transform: "translateY(-100%)" | undefined;
};

function caretStyle(position: AutocompleteOverlayPosition | null): CaretStyle | undefined {
  if (!position) return undefined;
  return {
    left: position.left,
    right: "auto",
    top: position.top,
    bottom: "auto",
    width: position.width,
    maxWidth: position.width,
    maxHeight: position.maxHeight,
    marginBottom: 0,
    transform: position.place === "above" ? "translateY(-100%)" : undefined,
  };
}

type PopupProps = ComposerAutocompletePopupsProps & {
  snippets: readonly Snippet[];
  openQuickCreate: (request: SnippetQuickCreate) => void;
};

const loadSnippets = () => useSnippetsStore.getState().loadSnippets();

function heldCaretStyle(position: AutocompleteOverlayPosition | null) {
  const style = caretStyle(position);
  if (!position || !style?.transform) return style;
  return { ...style, top: "auto" as const, bottom: -position.top, transform: undefined };
}

const NO_PROPS = {};

function AutocompletePopup(props: PopupProps) {
  const kind = computed(() => props.open);
  const style = computed(() => heldCaretStyle(props.overlayPosition));
  const popup = (open: AutocompleteKind) => {
    switch (open) {
      case "command":
        return <CommandAutocomplete {...liveProps(() => props.commandProps ?? NO_PROPS)} currentSessionId={props.currentSessionId} ref={props.commandRef} searchQuery={props.query} onCommandSelect={props.onCommandSelect} onClose={props.onClose} style={caretStyle(props.overlayPosition)} />;
      case "skill":
        return <SkillAutocomplete {...liveProps(() => props.skillProps ?? NO_PROPS)} ref={props.skillRef} searchQuery={props.query} onSkillSelect={props.onSkillSelect} onClose={props.onClose} style={style()} />;
      case "snippet":
        return (
          <SnippetAutocomplete
            ref={props.snippetRef}
            searchQuery={props.query}
            onSnippetSelect={props.onSnippetSelect}
            draftText={props.snippetDraftText}
            onDraftSaved={props.onSnippetDraftSaved}
            snippets={props.snippets}
            loadSnippets={loadSnippets}
            openQuickCreate={props.openQuickCreate}
            onClose={props.onClose}
            style={style()}
          />
        );
      case "mention":
        return (
          <FileMentionAutocomplete
            {...liveProps(() => props.mentionProps ?? NO_PROPS)}
            testID={props.testID ? `${props.testID}-mention` : undefined}
            ref={props.mentionRef}
            searchQuery={props.query}
            onFileSelect={props.onFileSelect}
            onAgentSelect={props.onAgentSelect}
            onSessionSelect={props.onSessionSelect}
            onExtensionMentionSelect={props.onExtensionMentionSelect}
            currentSessionId={props.currentSessionId}
            onClose={props.onClose}
            style={style()}
          />
        );
      case "emoji":
        return <EmojiAutocomplete {...liveProps(() => props.emojiProps ?? NO_PROPS)} ref={props.emojiRef} searchQuery={props.query} onEmojiSelect={props.onEmojiSelect} onClose={props.onClose} style={style()} />;
    }
  };
  return () => {
    const open = kind();
    return open ? untracked(() => popup(open)) : null;
  };
}

export function ComposerAutocompletePopups(props: ComposerAutocompletePopupsProps) {
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  const kind = computed(() => props.open);
  return () => {
    return (
      <>
        {kind() ? (
          <GlassPopupMotion pace="brief" class="absolute inset-x-0 top-0 z-[100] h-0 origin-top-left rtl:origin-top-right">
            <View testID={props.testID} class="relative h-0 w-full">
              {/* "Add new snippet" opens the app-level New snippet dialog through the store, as React does
                  (testbuild/AppRoot.tsx hosts it): these popups are made again as the picker closes, so a
                  dialog of their own was gone before it could show. */}
              <AutocompletePopup {...props} snippets={snippets()} openQuickCreate={useSnippetsStore.getState().openQuickCreate} />
            </View>
          </GlassPopupMotion>
        ) : null}
      </>
    );
  };
}
