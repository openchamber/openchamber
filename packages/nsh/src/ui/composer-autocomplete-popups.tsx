import { View } from "nsh";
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
  open: AutocompleteKind;
  snippets: readonly Snippet[];
  openQuickCreate: (request: SnippetQuickCreate) => void;
};

const loadSnippets = () => useSnippetsStore.getState().loadSnippets();

function AutocompletePopup(props: PopupProps) {
  return () => {
    const style = caretStyle(props.overlayPosition);
    switch (props.open) {
      case "command":
        return <CommandAutocomplete {...props.commandProps} currentSessionId={props.currentSessionId} ref={props.commandRef} searchQuery={props.query} onCommandSelect={props.onCommandSelect} onClose={props.onClose} style={style} />;
      case "skill":
        return <SkillAutocomplete {...props.skillProps} ref={props.skillRef} searchQuery={props.query} onSkillSelect={props.onSkillSelect} onClose={props.onClose} style={style} />;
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
            style={style}
          />
        );
      case "mention":
        return (
          <FileMentionAutocomplete
            {...props.mentionProps}
            testID={props.testID ? `${props.testID}-mention` : undefined}
            ref={props.mentionRef}
            searchQuery={props.query}
            onFileSelect={props.onFileSelect}
            onAgentSelect={props.onAgentSelect}
            onSessionSelect={props.onSessionSelect}
            onExtensionMentionSelect={props.onExtensionMentionSelect}
            currentSessionId={props.currentSessionId}
            onClose={props.onClose}
            style={style}
          />
        );
      case "emoji":
        return <EmojiAutocomplete {...props.emojiProps} ref={props.emojiRef} searchQuery={props.query} onEmojiSelect={props.onEmojiSelect} onClose={props.onClose} style={style} />;
    }
  };
}

export function ComposerAutocompletePopups(props: ComposerAutocompletePopupsProps) {
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  return () => {
    const open = props.open;
    return (
      <>
        {open ? (
          <GlassPopupMotion pace="brief" class="absolute inset-x-0 top-0 z-[100] h-0 origin-top-left rtl:origin-top-right">
            <View testID={props.testID} class="relative h-0 w-full">
              {/* "Add new snippet" opens the app-level New snippet dialog through the store, as React does
                  (testbuild/AppRoot.tsx hosts it): these popups are made again as the picker closes, so a
                  dialog of their own was gone before it could show. */}
              <AutocompletePopup {...props} open={open} snippets={snippets()} openQuickCreate={useSnippetsStore.getState().openQuickCreate} />
            </View>
          </GlassPopupMotion>
        ) : null}
      </>
    );
  };
}
