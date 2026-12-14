import { effect, host, keymap, signal, View } from "nsh";

import { setLocale } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { VSCodeLayout } from "../../src/ui/vs-code-layout";
import { first, refused, second, vscodeLayoutState } from "../../src/ui/vs-code-layout.states";
import { probe } from "../probe";

export function VSCodeLayoutFixture() {
  const state = vscodeLayoutState(String(host.params.state ?? ""));
  const current = signal(state.session === "first" ? first : state.session === "second" ? second : null);
  const work = signal({ enabled: state.enabled, fits: state.fits, overlayOpen: false, reserved: state.reserved });
  const sidebarWidth = signal(280);
  const archived = signal(state.archived);
  if (state.dir === "rtl") void setLocale("ar");
  effect(() => keymap.bind("f8", () => current.set(current()?.id === "first" ? second : first), { when: "always" }));
  return () => <View testID="fixture" class="self-start bg-background p-4 text-foreground">
    <View testID={`${state.id}-frame`} style={{ width: state.width, height: 620, direction: state.dir }}>
      <VSCodeLayout mode={state.mode} testID={state.id} sessionsOnly={state.only} initialWidth={state.width} ready
        session={current()} draftOpen={state.draft} archivedVisible={archived()} onToggleArchived={() => archived.set(!archived())}
        sidebarOpen={state.sidebarOpen} sidebarWidth={sidebarWidth()} onSidebarWidthChange={(width) => sidebarWidth.set(width)}
        target={state.target ? { type: "session", id: second.id, globalDirectory: second.directory, localDirectory: null } : undefined}
        selectInitialSession={(id, directory) => { probe(`initial:${id}:${directory}`)(); if (id === second.id) current.set(second); }}
        renameSession={async (id, title) => {
          probe(`rename:${id}:${title}`)();
          if (state.failure) throw new Error(refused);
          const session = current();
          if (session?.id === id) current.set({ ...session, title });
        }}
        workStatus={work()} onWorkStatusEnabled={(enabled) => { probe(`enabled:${enabled}`)(); work.set({ ...work(), enabled, reserved: enabled && state.reserved }); }}
        onWorkStatusOverlayOpen={(open) => { probe(`overlay:${open}`)(); work.set({ ...work(), overlayOpen: open }); }}
      />
      <View testID={`${state.id}-outside`} class="absolute bottom-0 end-0 size-5" accessible={false} onPress={() => undefined} />
      <Toaster position="top-center" />
    </View>
  </View>;
}
