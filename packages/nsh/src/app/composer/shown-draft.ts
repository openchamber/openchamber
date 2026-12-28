import { cleanup, effect, untracked } from "nsh";

import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";

import type { createLiveDrafts } from "../../chat/live-drafts";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerApi } from "../../ui/composer/Composer";
import { moveComposerContext } from "./composer-context";
import { takeFirstKeys } from "./composer-key-redirect";
import { flushOnLeaving } from "./flush-on-leaving";
import type { createStartText } from "./start-text";

type ShownDraft = { id: string; draftId: number | null; runtimeKey: string; directory: string; btw: boolean };

export function followShownDraft(options: {
  drafts: ReturnType<typeof createLiveDrafts>;
  startText: ReturnType<typeof createStartText> | null;
  newChat: () => boolean;
  key: () => string;
  draftId: () => number | null;
  directory: () => string;
  session: () => string | null;
  btw: () => boolean;
  composer: () => ComposerApi | null;
  onOtherDraft: () => void;
  onShown: () => void;
  show: (id: string, selectText?: boolean) => void;
}) {
  const { drafts, show } = options;
  let shown: ShownDraft | null = null;
  effect(() => {
    const id = options.key();
    const draftId = options.draftId();
    const runtimeKey = getRuntimeKey();
    const directory = options.directory();
    const session = options.session();
    const btw = options.btw();
    const previous = shown;
    shown = { id, draftId, runtimeKey, directory, btw };
    const showOther = () => {
      if (previous) drafts.flush(previous.id);
      drafts.bind(id, createChatDraftIdentity(runtimeKey, directory, session));
      if (previous?.id === id && previous.directory === directory) return;
      options.onOtherDraft();
      const sameNewChat = previous !== null && draftId !== null && previous.draftId === draftId;
      const moveHere = () => {
        if (id !== "") drafts.move("", id);
        if (!sameNewChat || previous.runtimeKey !== runtimeKey) return;
        drafts.move(previous.id, id);
        if (previous.directory && directory) {
          moveComposerContext(
            { directory: previous.directory, sessionKey: "draft" },
            { directory, sessionKey: "draft" },
            runtimeKey,
          );
        }
      };
      if (options.startText && options.newChat()) options.startText.showsDraft(id, moveHere);
      else moveHere();
      const typedAtStart = !options.newChat() && session !== null && options.startText?.showsChat(id, session) === true;
      const composer = options.composer();
      const carried = previous?.id === id || sameNewChat ? composer?.text() ?? "" : "";
      if (carried !== "" && carried === drafts.draft(id).text) return;
      composer?.resetDraft();
      show(id, !typedAtStart && carried === "" && !btw && !previous?.btw);
      if (previous) takeFirstKeys();
    };
    untracked(() => {
      showOther();
      options.onShown();
    });
  });
  cleanup(drafts.onDelete((id) => { if (id === shown?.id) show(id); }));
  flushOnLeaving(() => { if (shown) drafts.flush(shown.id); });
}
