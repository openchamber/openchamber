import { effect, keymap, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Dialog } from "nsh/base";

import { leaveField, shortcutCaptureFocused } from "../host/focus";
import { t } from "../lib/i18n";
import { DialogCollisionBoundary } from "./dialog/collision-boundary";
import { DIALOG_BACKDROP, dialogRoot, DialogRootContext, NestedDialogShade } from "./dialog/dialog";
import { dialogGrowth } from "./dialog/growth";
import { dialogOpenAbove, holdDialogOpen } from "./dialog/open-dialogs";
import { areaHeldByMenu, MenuHeldArea } from "./dropdown-menu/menu-held-area";
import { Edge } from "./edge";
import { bindEscapeWithHint } from "./tooltip-escape";
import { WINDOW_CORNERS, WINDOW_RADIUS } from "./window-corners";
import { SettingsView, type SettingsViewProps } from "./settings-view";
import { settingsWindowHeight, settingsWindowWidth } from "./settings-window-size";
import { PageRoot } from "../web/page/page-root";

type CloseTarget = { close: () => void; area: ViewRef; priority: 1 };

export type SettingsWindowProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings?: Omit<SettingsViewProps, "onClose" | "isWindowed" | "onShown">;
  floatingMenuOpen?: boolean;
  registerCloseTarget?: (target: CloseTarget) => () => void;
  focusSettingsSearch?: () => boolean;
  renderInOverlay?: (content: JSX.Element) => JSX.Element;
  onOverlayClosed?: () => void;
  testID?: string;
};

const SHADOW = "shadow-[0_2px_6px_-1px_rgba(0,0,0,0.053),0_12px_28px_-6px_rgba(0,0,0,0.107),0_32px_72px_-12px_rgba(0,0,0,0.16)] dark:shadow-[0_2px_6px_-1px_rgba(0,0,0,0.3),0_12px_28px_-6px_rgba(0,0,0,0.45),0_32px_72px_-12px_rgba(0,0,0,0.6)]";

export function SettingsWindow(props: SettingsWindowProps) {
  const root = dialogRoot(() => props.open, (open) => props.onOpenChange(open));
  const area = signal<ViewRef | null>(null);
  const holdsFocus = signal(false);
  const holdFocus = () => {
    holdsFocus.set(true);
    requestAnimationFrame(() => area()?.focus());
  };
  const { growthClass, onLayout, atOnce, waits, showWhole } = dialogGrowth(() => props.open, true);
  const owner = Symbol();
  const covered = () => root.nestedOpen() || dialogOpenAbove(owner);
  const close = () => {
    if (props.open && !props.floatingMenuOpen && !covered()) {
      leaveField();
      props.onOpenChange(false);
    }
  };
  const heldArea = Symbol("settings");
  const canCloseFromKeys = () => !props.floatingMenuOpen && !covered() && !shortcutCaptureFocused();
  effect(() => {
    if (props.open) return holdDialogOpen(owner);
  });
  effect(() => {
    if (!props.open || !canCloseFromKeys()) return;
    return bindEscapeWithHint(close, { when: "always" });
  });
  effect(() => {
    if (!props.open || props.registerCloseTarget || !canCloseFromKeys()) return;
    return keymap.bind("mod+w", close, { when: "always", overFocused: true });
  });
  effect(() => {
    const register = props.registerCloseTarget;
    const view = area();
    if (!props.open || !register || !view) return;
    return register({ close, area: view, priority: 1 });
  });
  let shown = false;
  effect(() => {
    if (props.open) {
      shown = true;
    } else if (shown) {
      shown = false;
      leaveField();
      untracked(() => props.onOverlayClosed?.());
    }
  });
  const popup = () => (
    <DialogRootContext.Provider value={root}>
      <Dialog
        open={props.open}
        animation={atOnce() ? "none" : "fade"}
        role="dialog"
        autoFocus={!props.focusSettingsSearch}
        accessibilityDescription={t("settings.window.description")}
        closeOnBackdropPress={!props.floatingMenuOpen}
        closeOnEscape={canCloseFromKeys()}
        closeOnSwipe={!props.floatingMenuOpen}
        onOpen={() => { if (props.focusSettingsSearch && !props.focusSettingsSearch()) holdFocus(); }}
        onOpenChange={close}
        testID={props.testID ? `${props.testID}-dialog` : undefined}
        backdropTestID={props.testID ? `${props.testID}-backdrop` : undefined}
        class="flex-1 items-center justify-center pointer-events-none"
        backdropClass={`${DIALOG_BACKDROP} ${waits() ? "opacity-0" : ""}`}
      >
        {areaHeldByMenu(heldArea) ? <View class="pointer-events-auto absolute inset-0" accessible={false} /> : null}
        <View
          ref={area.set}
          focusable={holdsFocus() || undefined}
          onBlur={() => holdsFocus.set(false)}
          testID={props.testID}
          class={`relative ${areaHeldByMenu(heldArea) ? "pointer-events-none" : "pointer-events-auto"} ${WINDOW_CORNERS} bg-background ${SHADOW} ${growthClass()} ${waits() ? "opacity-0" : ""}`}
          onLayout={onLayout}
          style={{ width: settingsWindowWidth(), height: settingsWindowHeight() }}
        >
          <View class={`h-full w-full overflow-hidden ${WINDOW_CORNERS}`}>
            {/* A spread is read once when the view mounts, so each field is its own prop: pages that
                arrive later (Routing once the server's settings land), the jump request and the
                rest reach a window that is already open. */}
            <DialogCollisionBoundary.Provider value={area}>
              <MenuHeldArea.Provider value={heldArea}>
                <PageRoot surface="settings">
                  {() => (
                    <SettingsView
                      forceMobile={props.settings?.forceMobile}
                      visiblePageSlugs={props.settings?.visiblePageSlugs}
                      registerBackHandler={props.settings?.registerBackHandler}
                      registerSearchFocus={props.settings?.registerSearchFocus}
                      initialMobileStage={props.settings?.initialMobileStage}
                      testID={props.settings?.testID}
                      isMobile={props.settings?.isMobile}
                      isVSCode={props.settings?.isVSCode}
                      accountPageClosed={props.settings?.accountPageClosed}
                      settingsSlug={props.settings?.settingsSlug}
                      setSettingsPage={props.settings?.setSettingsPage}
                      pages={props.settings?.pages}
                      newSettingPages={props.settings?.newSettingPages}
                      acknowledgeNewSettingPage={props.settings?.acknowledgeNewSettingPage}
                      closeShortcut={props.settings?.closeShortcut}
                      runtimeKey={props.settings?.runtimeKey}
                      answersFor={props.settings?.answersFor}
                      getSearchResults={props.settings?.getSearchResults}
                      prepareSearchTarget={props.settings?.prepareSearchTarget}
                      jumpRequest={props.settings?.jumpRequest}
                      consumeJumpRequest={props.settings?.consumeJumpRequest}
                      revealSearchItem={props.settings?.revealSearchItem}
                      openPluginAdd={props.settings?.openPluginAdd}
                      target={props.settings?.target}
                      navGroupTarget={props.settings?.navGroupTarget}
                      selectTarget={props.settings?.selectTarget}
                      targetDialog={props.settings?.targetDialog}
                      renderMachineTarget={props.settings?.renderMachineTarget}
                      detailHistory={props.settings?.detailHistory}
                      onPageVisible={props.settings?.onPageVisible}
                      renderSnippetDialog={props.settings?.renderSnippetDialog}
                      renderPage={props.settings?.renderPage}
                      renderSidebar={props.settings?.renderSidebar}
                      onFocusPageHeading={props.settings?.onFocusPageHeading ?? holdFocus}
                      onShown={showWhole}
                      onClose={close}
                      isWindowed
                    />
                  )}
                </PageRoot>
              </MenuHeldArea.Provider>
            </DialogCollisionBoundary.Provider>
          </View>
          <Edge radius={WINDOW_RADIUS} outside class="border-oc-elevation-ring corner-squircle" />
          <NestedDialogShade root={root} corners={WINDOW_CORNERS} testID={props.testID ? `${props.testID}-shade` : undefined} />
        </View>
      </Dialog>
    </DialogRootContext.Provider>
  );
  return <>{props.renderInOverlay ? props.renderInOverlay(popup()) : popup()}</>;
}
