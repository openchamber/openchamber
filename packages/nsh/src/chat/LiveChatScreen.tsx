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
import { Data } from "openchamber-native";
import { Button } from "../ui/button";
import { promptAttachment } from "../sources/live-source";
import { ChoicesBar, createChoices, DraftPane, ProjectPicker } from "../testbuild/choices";
import { rememberProject } from "../testbuild/TestBuild";
import { GitPanel } from "../testbuild/git-panel";

export function LiveChatScreen() {
  bridgePackagesUi();
  followFilesystemHome();
  const drafts = createLiveDrafts();
  const sending = signal<ReadonlySet<string>>(new Set());
  let composer: ComposerApi | undefined;
  let loaded: string | null = null;
  const DRAFT_KEY = "testbuild:new-session";
  const draft = signal(false);
  const draftDir = signal("");
  const starting = signal(false);
  const gitOpen = signal(false);
  const sessionDirectory = () => listed().items.find((item) => item.id === live().session)?.directory ?? status().project;
  const directory = () => (draft() ? draftDir() : sessionDirectory());
  const choices = createChoices(directory, () => (draft() ? `draft:${draftDir()}` : live().session));
  const sessionAgent = () => listed().items.find((item) => item.id === live().session)?.agent ?? null;
  const transcript = createTranscriptStore(liveSource(() => choices.picks()));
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
  const navigate = mentionNavigation(sessions, transcript);
  const leaveDraft = () => {
    if (!draft()) return;
    draft.set(false);
    show(live().session, drafts.draft(live().session));
  };
  const openSession: typeof navigate = (...args) => {
    leaveDraft();
    return navigate(...args);
  };
  const newSession = () => {
    if (draft()) return;
    draftDir.set(sessionDirectory() || status().project);
    draft.set(true);
    composer?.setDraft(drafts.draft(DRAFT_KEY));
    composer?.setNotice(drafts.error(DRAFT_KEY));
  };
  const draftKey = () => (draft() ? DRAFT_KEY : live().session || "");
  const contracts = liveChatContracts(openSession);
  followDirectoryActions();

  const projectName = () => status().project.split(/[\\/]/).filter(Boolean).pop() ?? status().project;
  const now = Date.now();

  return (
    <LiveChatContracts.Provider value={contracts}>
    <View class="flex-1 flex-row bg-background">
      <View class="w-[280px] shrink-0 bg-sidebar">
        <View class="flex-row items-center gap-2 border-r border-border px-3 pt-2" testID="testbuild-project-switch">
          <ProjectPicker
            allProjects
            directory={() => status().project}
            onPick={(dir) => {
              Data.switchProject(dir || null);
              void rememberProject(dir);
            }}
          />
        </View>
        <View class="flex-1">
          <Sidebar store={{ ...sessions, select: openSession }} project={projectName() || "All projects"} now={now} />
        </View>
      </View>
      <View class="flex-1">
        <View class="h-12 flex-row items-center gap-3 border-b border-border px-4">
          <Text class="flex-1 text-[14px] font-medium text-foreground whitespace-nowrap">{draft() ? "New session" : transcript.session()?.title ?? ""}</Text>
          <Button label="Git" variant={gitOpen() ? "default" : "outline"} size="xs" pressed={gitOpen()} onPress={() => gitOpen.update((open) => !open)} testID="testbuild-git-toggle" />
          <Button label="New session" variant="outline" size="xs" onPress={newSession} testID="testbuild-new-session" />
        </View>
        {gitOpen() ? <GitPanel directory={directory} /> : null}
        <View class={gitOpen() ? "hidden" : "flex-1"}>
          {draft() ? <DraftPane directory={draftDir} onPick={(dir) => draftDir.set(dir)} /> : <Transcript store={transcript} />}
          <View class="absolute bottom-0 inset-x-0 items-center gap-1.5 px-6 pb-4">
            <ChoicesBar state={choices} defaultAgent={draft() ? null : sessionAgent()} />
            <Composer
              sendDisabled={draft() ? draftDir() === "" || starting() : transcript.session() == null || transcript.running() || sending().has(live().session)}
              onReady={(api) => {
                composer = api;
                api.resetDraft();
                show(live().session, drafts.draft(live().session));
              }}
              onDraftChange={(text) => {
                const id = draftKey();
                const hadError = drafts.error(id) !== null;
                drafts.edit(id, text, drafts.draft(id).attachments);
                if (hadError && draftKey() === id) composer?.setNotice(null);
              }}
              onAttachmentsChange={(attachments) => {
                const id = draftKey();
                drafts.edit(id, composer?.text() ?? drafts.draft(id).text, attachments);
              }}
              onSend={({ text, attachments }) => {
                if (draft()) {
                  starting.set(true);
                  const picks = choices.picks();
                  void Promise.all(attachments.map(promptAttachment))
                    .then((files) => Data.start(text, files, draftDir(), picks.agent, picks.model, picks.variant))
                    .then(() => {
                      if (draft()) leaveDraft();
                    })
                    .catch((error: unknown) => {
                      const current = drafts.draft(DRAFT_KEY);
                      if (current.text === "" && current.attachments.length === 0) drafts.edit(DRAFT_KEY, text, attachments);
                      if (draft()) {
                        composer?.setDraft(drafts.draft(DRAFT_KEY));
                        composer?.setNotice(`Session not started: ${String(error)}`);
                      }
                    })
                    .finally(() => starting.set(false));
                  return;
                }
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
