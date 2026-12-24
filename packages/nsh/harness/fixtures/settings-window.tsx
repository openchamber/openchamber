import { effect, host, keymap, platform, signal, Text, View } from "nsh";

import { setLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";
import { SettingsWindow } from "../../src/ui/settings-window";
import type { SettingsWindowProps } from "../../src/ui/settings-window";
import { settingsWindowStates } from "../../src/ui/settings-window.states";
import { probe } from "../probe";

type State = typeof settingsWindowStates[number];

function fixture(state: State) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const rtl = "rtl" in state;
  const mobile = "narrow" in state;
  if (rtl) void setLocale("ar");
  const open = signal(state.open);
  const question = signal(false);
  if (host.params.question === "true") effect(() => keymap.bind("mod+j", () => question.set(true), { when: "always", overFocused: true }));
  const page = signal<"general" | "appearance">("general");
  const withAppearance = host.params.appearance === "true";
  let focusSearch: (() => void) | null = null;
  const overlay = signal("overlay" in state);
  const closeTarget = signal<(() => void) | null>(null);
  const register: NonNullable<SettingsWindowProps["registerCloseTarget"]> = ({ close, area, priority }) => {
    probe(`register:${priority}:${Boolean(area)}`)();
    closeTarget.set(close);
    return () => { closeTarget.set(null); probe(`release:${priority}`)(); };
  };
  effect(() => keymap.bind("mod+w", () => {
    const close = closeTarget();
    if (close) close();
    else probe("page-close-target")();
  }, { when: "always", overFocused: true }));
  return (
    <View testID="fixture" class="h-full w-full bg-background" style={{ direction: rtl ? "rtl" : "ltr" }}>
      {overlay() ? <View testID="covering-screen" class="absolute inset-0 bg-background"><Text>Server unavailable</Text></View> : null}
      <Button testID="open-settings" label="Open settings" onPress={() => open.set(true)} class="self-start" />
      <SettingsWindow
        open={open()}
        testID="settings-window"
        settings={{
          testID: "settings",
          forceMobile: mobile,
          visiblePageSlugs: withAppearance ? ["general", "appearance"] : ["general"],
          pages: withAppearance ? [
            { slug: "general", kind: "single", group: "general", icon: "settings-3" },
            { slug: "appearance", kind: "single", group: "general", icon: "palette" },
          ] : undefined,
          settingsSlug: page(),
          setSettingsPage: (slug) => {
            probe(`page:${slug}`)();
            if (slug === "general" || slug === "appearance") page.set(slug);
          },
          registerSearchFocus: (focus) => { focusSearch = focus; },
        }}
        focusSettingsSearch={withAppearance ? () => {
          if (!focusSearch) return false;
          focusSearch();
          return true;
        } : undefined}
        registerCloseTarget={register}
        onOpenChange={(next) => {
          probe(`open:${next}`)();
          open.set(next);
        }}
        renderInOverlay={overlay() ? (content) => <View testID="settings-overlay-host" class="absolute h-px w-px">{content}</View> : undefined}
        onOverlayClosed={() => {
          if (overlay()) probe("clear-overlay")();
          overlay.set(false);
        }}
      />
      <Dialog open={question()} onOpenChange={question.set}>
        <DialogContent testID="app-question"><DialogTitle>Question</DialogTitle></DialogContent>
      </Dialog>
    </View>
  );
}

export function SettingsWindowFixture() {
  return fixture(settingsWindowStates[0]);
}

export const settingsWindowVariants = settingsWindowStates.slice(1).map((state) => (
  [`settings-window-${state.id}`, () => fixture(state)] as const
));
