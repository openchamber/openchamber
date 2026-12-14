import "../../src/host/install";

import { Storage, mount, signal, View } from "nsh";
import type { Sessions, SessionsByDirectory } from "openchamber-native";

import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useInputStore } from "@/sync/input-store";

import { CommentsProvider } from "../../src/app/comments/CommentsProvider";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { MultiFileDiffEntry } from "../../src/ui/multi-file-diff-entry";
import { FILE_COMMENTS_DRAFTS_KEY } from "./file-comments-keys";

const DIRECTORY = "/work/app";
const target = { directory: DIRECTORY, sessionKey: "draft" };

const sessions = signal<SessionsByDirectory>({ entries: [] });
const live = signal<Sessions>({ items: [], loaded: true });

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ sessions, live, load: async () => undefined, directory: () => DIRECTORY });
useInputStore.getState().setComposerAddress({ inline: target, attachments: null });
useInlineCommentDraftStore.getState().clearDrafts(target);
useInlineCommentDraftStore.subscribe(() => {
  void Storage.setItem(FILE_COMMENTS_DRAFTS_KEY, JSON.stringify(useInlineCommentDraftStore.getState().getDrafts(target)));
});

const entry = (path: string) => (
  <MultiFileDiffEntry
    testID={`entry-${path}`}
    directory={DIRECTORY}
    file={{ path, index: " ", working_dir: "M", insertions: 1, deletions: 0, isNew: false }}
    layout="inline"
    wrapLines={false}
    isSelected={false}
    isExpanded={false}
    isMounted={false}
    commentOrigin={{ kind: "working-tree", staged: false }}
    onSelect={() => undefined}
    onExpandedChange={() => undefined}
    registerSectionRef={() => undefined}
  />
);

mount(() => (
  <CommentsProvider>
    <View class="w-full bg-background">
      {entry("src/api/client.ts")}
      {entry("src/api/retry.ts")}
    </View>
  </CommentsProvider>
));
