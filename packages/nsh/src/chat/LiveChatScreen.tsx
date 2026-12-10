import { cleanup, effect, Text, View } from "nsh";

import { Sidebar } from "../layout/Sidebar";
import { sessions as listed, status, transcript as live } from "../sources/desktop-data";
import { createLiveSessionsStore } from "../stores/live-sessions";
import { createTranscriptStore } from "../stores/transcript";
import { liveSource } from "../sources/live-source";
import { Composer } from "../ui/composer/Composer";
import type { ComposerApi } from "../ui/composer/Composer";
import { Transcript } from "./Transcript";
import { createLiveDrafts } from "./live-drafts";

export function LiveChatScreen() {
  const drafts = createLiveDrafts();
  let composer: ComposerApi | undefined;
  let loaded: string | null = null;
  const transcript = createTranscriptStore(liveSource());
  const sessions = createLiveSessionsStore(listed, live);
  const show = (id: string, text: string) => {
    if (live().session !== id) return;
    composer?.setText(text);
    composer?.setNotice(drafts.error(id));
  };

  transcript.follow();
  effect(() => {
    const id = live().session;
    if (!id || id === loaded) return;
    loaded = id;
    transcript.open();
    drafts.move("", id);
    composer?.resetDraft();
    show(id, drafts.draft(id));
  });
  cleanup(() => transcript.dispose());

  const projectName = () => status().project.split(/[\\/]/).filter(Boolean).pop() ?? status().project;
  const now = Date.now();

  return (
    <View class="flex-1 flex-row bg-background">
      <Sidebar store={sessions} project={projectName()} now={now} />
      <View class="flex-1">
        <View class="h-12 flex-row items-center border-b border-border px-4">
          <Text class="text-[14px] font-medium text-foreground whitespace-nowrap">{transcript.session()?.title ?? ""}</Text>
        </View>
        <View class="flex-1">
          <Transcript store={transcript} />
          <View class="absolute bottom-0 inset-x-0 items-center px-6 pb-4">
            <Composer
              textOnly
              sendDisabled={transcript.session() == null || transcript.busy()}
              onReady={(api) => {
                composer = api;
                api.resetDraft();
                show(live().session, drafts.draft(live().session));
              }}
              onDraftChange={(text) => {
                const id = live().session || "";
                const hadError = drafts.error(id) !== null;
                drafts.edit(id, text);
                if (hadError && live().session === id) composer?.setNotice(null);
              }}
              onSend={({ text }) => {
                const id = live().session;
                if (!id) return;
                drafts.sent(id);
                void transcript.send(id, text).catch((error: Error) => {
                  const newer = drafts.draft(id).length > 0;
                  const draft = drafts.failed(id, text, `Message not sent: ${String(error)}`);
                  if (live().session !== id) return;
                  if (!newer) composer?.setText(draft);
                  composer?.setNotice(drafts.error(id));
                });
              }}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
