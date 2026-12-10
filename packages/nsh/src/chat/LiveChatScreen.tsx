import { followFilesystemHome } from "../sources/filesystem-home";
import { cleanup, effect, signal, Text, View } from "nsh";

import { Sidebar } from "../layout/Sidebar";
import { sessions as listed, status, transcript as live } from "../sources/desktop-data";
import { createLiveSessionsStore } from "../stores/live-sessions";
import { bridgePackagesUi } from "../state/app-bridges";
import { createTranscriptStore } from "../stores/transcript";
import { liveSource } from "../sources/live-source";
import { Composer } from "../ui/composer/Composer";
import type { ComposerApi } from "../ui/composer/Composer";
import { Transcript } from "./Transcript";
import { createLiveDrafts } from "./live-drafts";
import { followDirectoryActions } from "./contracts/directory-action";
import { LiveChatContracts, liveChatContracts } from "./contracts/live";
import { mentionNavigation } from "./contracts/navigation";

export function LiveChatScreen() {
  bridgePackagesUi();
  followFilesystemHome();
  const drafts = createLiveDrafts();
  const sending = signal<ReadonlySet<string>>(new Set());
  let composer: ComposerApi | undefined;
  let loaded: string | null = null;
  const transcript = createTranscriptStore(liveSource());
  const sessions = createLiveSessionsStore(listed, live);

  const show = (id: string, draft: ReturnType<typeof drafts.draft>) => {
    if (live().session !== id) return;
    composer?.setDraft(draft);
    composer?.setNotice(drafts.error(id));
  };

  transcript.follow();
  effect(() => {
    const id = live().session;
    if (!id || id === loaded) return;
    loaded = id;
    transcript.open();
    transcript.scrollToEnd();
    drafts.move("", id);
    composer?.resetDraft();
    show(id, drafts.draft(id));
  });
  cleanup(() => transcript.dispose());
  const openSession = mentionNavigation(sessions, transcript);
  const contracts = liveChatContracts(openSession);
  followDirectoryActions();

  const projectName = () => status().project.split(/[\\/]/).filter(Boolean).pop() ?? status().project;
  const now = Date.now();

  return (
    <LiveChatContracts.Provider value={contracts}>
    <View class="flex-1 flex-row bg-background">
      <Sidebar store={{ ...sessions, select: openSession }} project={projectName()} now={now} />
      <View class="flex-1">
        <View class="h-12 flex-row items-center border-b border-border px-4">
          <Text class="text-[14px] font-medium text-foreground whitespace-nowrap">{transcript.session()?.title ?? ""}</Text>
        </View>
        <View class="flex-1">
          <Transcript store={transcript} />
          <View class="absolute bottom-0 inset-x-0 items-center px-6 pb-4">
            <Composer
              sendDisabled={transcript.session() == null || transcript.busy() || sending().has(live().session)}
              onReady={(api) => {
                composer = api;
                api.resetDraft();
                show(live().session, drafts.draft(live().session));
              }}
              onDraftChange={(text) => {
                const id = live().session || "";
                const hadError = drafts.error(id) !== null;
                drafts.edit(id, text, drafts.draft(id).attachments);
                if (hadError && live().session === id) composer?.setNotice(null);
              }}
              onAttachmentsChange={(attachments) => {
                const id = live().session || "";
                drafts.edit(id, composer?.text() ?? drafts.draft(id).text, attachments);
              }}
              onSend={({ text, attachments }) => {
                const id = live().session;
                if (!id) return;
                const token = drafts.sent(id);
                if (token === null) return;
                sending.update((current) => new Set(current).add(id));
                void transcript
                  .send(id, { text, attachments })
                  .catch((error: Error) => {
                    const draft = drafts.failed(id, { text, attachments }, `Message not sent: ${String(error)}`, token);
                    if (!draft || live().session !== id) return;
                    composer?.setDraft(draft);
                    composer?.setNotice(drafts.error(id));
                  })
                  .finally(() => {
                    drafts.settled(id, token);
                    sending.update((current) => {
                      if (!current.has(id)) return current;
                      const next = new Set(current);
                      next.delete(id);
                      return next;
                    });
                  });
              }}
            />
          </View>
        </View>
      </View>
    </View>
    </LiveChatContracts.Provider>
  );
}
