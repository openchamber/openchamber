import { host, platform, signal, View } from "nsh";
import type { FormDraft, FormDraftScope } from "@/components/chat/formDrafts";

import { setLocale } from "../../src/lib/i18n";
import { BtwPanel } from "../../src/ui/btw-panel";
import { alternateFork, btwForm, btwPanelStates, btwPermission, fixturePanel, forkDirectory, forkId, hasFormControls, parentId, transcriptFor } from "../../src/ui/btw-panel.states";
import type { BtwCase } from "../../src/ui/btw-panel.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

function fixture(id: BtwCase) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const narrow = id === "narrow-rtl";
  if (narrow) void setLocale("ar");
  const initial = fixturePanel(id);
  const collapsed = signal(initial.collapsed);
  const closed = signal(false);
  const reference = `${parentId}:${forkId}:${forkDirectory}`;
  const fork = { parent: parentId, session: forkId, directory: forkDirectory };
  const alternate = alternateFork(id);
  const viewing = signal(fork);
  const present = signal(true);
  const secondQuestion = signal(false);
  const cache = new Map<string, FormDraft>();
  const draftKey = (scope: FormDraftScope) => [scope.runtimeKey, scope.directory, scope.sessionID, scope.formID].join("\u0000");
  const drafts = {
    scope: (form: typeof btwForm, directory: string | undefined) => ({ runtimeKey: "fixture", directory: directory ?? "", sessionID: form.sessionID, formID: form.id }),
    load: (scope: FormDraftScope) => cache.get(draftKey(scope)) ?? null,
    save: (scope: FormDraftScope, draft: FormDraft) => cache.set(draftKey(scope), draft),
    drop: (scope: FormDraftScope) => cache.delete(draftKey(scope)),
  };
  const formRows = () => {
    if (!hasFormControls(id)) return undefined;
    const current = viewing();
    if (current === fork && !present()) return [];
    const form = { ...btwForm, sessionID: current.session, title: current === fork && secondQuestion() ? "A different question" : btwForm.title };
    return [{ key: draftKey(drafts.scope(form, current.directory)), props: { form, drafts, testID: "btw-form" } }];
  };
  return (
    <View testID="fixture" class="relative self-start justify-end" style={{ width: narrow ? 260 : 660, height: 490, direction: narrow ? "rtl" : "ltr" }}>
      {hasFormControls(id) ? <View class="absolute start-0 top-0 flex-row">
        <Button label="First parent" testID="first-parent" onPress={() => viewing.set(fork)} />
        <Button label="Other parent" testID="other-parent" onPress={() => viewing.set(alternate)} />
        <Button label="Settle first form" testID="settle-first" onPress={() => {
          drafts.drop(drafts.scope(btwForm, forkDirectory));
          present.set(false);
        }} />
        <Button label="Reopen first form" testID="reopen-first" onPress={() => {
          secondQuestion.set(true);
          present.set(true);
        }} />
      </View> : null}
      <View class="relative h-12 w-full">
        <BtwPanel
          testID="btw"
          parentSessionId={viewing().parent}
          panel={closed() ? fixturePanel("no-stage") : {
            ...initial, collapsed: collapsed(),
            btwSessionId: initial.btwSessionId ? viewing().session : null,
            btwDirectory: initial.btwDirectory ? viewing().directory : null,
          }}
          hidden={id === "hidden"}
          collapsedBusy={id === "collapsed-busy"}
          frameMaxHeight={568}
          bodyMaxHeight={269.5}
          transcript={{
            messages: transcriptFor(id).tail.map(({ info, parts }) => ({
              info: { ...info, sessionID: viewing().session },
              parts: parts.map((part) => ({ ...part, sessionID: viewing().session })),
            })),
            sessionIsWorking: id === "working",
          }}
          forms={formRows()}
          permissions={id === "permission" ? [{ key: btwPermission.id, props: { permission: btwPermission } }] : undefined}
          onExit={() => { probe("exit")(); closed.set(true); }}
          onSetCollapsed={(parent, next) => { probe(`collapse:${parent}:${next}`)(); collapsed.set(next); }}
          onPromote={async (ref) => probe(`promote:${ref.parentSessionId}:${ref.btwSessionId}:${ref.directory}`)()}
          onDestroy={async (ref) => {
            const target = `${ref.parentSessionId}:${ref.btwSessionId}:${ref.directory}`;
            probe(`destroy:${target}`)();
            closed.set(target === reference);
            return target === reference;
          }}
        />
      </View>
    </View>
  );
}

export function BtwPanelFixture() {
  return fixture("pending");
}

export const btwPanelVariants = btwPanelStates.slice(1).map((id) => [`btw-panel-${id}`, () => fixture(id)] as const);
