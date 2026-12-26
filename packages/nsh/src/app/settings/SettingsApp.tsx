import { platform } from "nsh";

import type { SettingsPageSlug } from "@/lib/settings/metadata";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";

import { useSettingsOverlayContainer } from "../../ported/components/views/settingsOverlayContainer";
import { registerCloseTab } from "../../host/close-tab-place";
import { select, snapshot } from "../../state/bind";
import { SettingsWindow } from "../../ui/settings-window";
import { SettingsView } from "../../ui/settings-view";
import type { SettingsViewProps } from "../../ui/settings-view";
import { PageRoot } from "../../web/page/page-root";
import { renderRegisteredPage, renderRegisteredSidebar, type SettingsPageRegistry } from "./registry";
import { loadPageStores, openSettingsTabFor, settingsShellContext, settingsTargets } from "./settings-context";

export type SettingsAppProps = {
  open?: boolean;
  onClose?: () => void;
  pages?: SettingsPageRegistry;
  mobile?: Pick<SettingsViewProps, "initialMobileStage" | "registerBackHandler" | "visiblePageSlugs" | "onClose">;
  testID?: string;
};

type JumpRequest = NonNullable<SettingsViewProps["jumpRequest"]>;

const displayPlatform = () => (platform.os === "macos" ? "macos" : platform.os === "windows" ? "windows" : "other");

const touchDevice = () => platform.idiom === "phone" || platform.idiom === "pad";

// SAFETY: useUIStore keeps the settings page as a plain string; every writer (SettingsView's setSettingsPage, openSettingsAt and requestSettingsJump callers) passes a SettingsPageSlug.
const storedSlug = (value: string) => value as SettingsPageSlug;

const sameJump = (left: JumpRequest | null, right: JumpRequest | null) =>
  left === right || (left !== null && right !== null && left.page === right.page && left.itemId === right.itemId);

export function SettingsApp(props: SettingsAppProps) {
  const storeOpen = select(useUIStore, (state) => state.isSettingsDialogOpen);
  const page = select(useUIStore, (state) => storedSlug(state.settingsPage));
  const jump = select(useUIStore, (state): JumpRequest | null => {
    const request = state.settingsJumpRequest;
    return request ? { page: storedSlug(request.page), itemId: request.itemId } : null;
  }, sameJump);
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const open = () => props.mobile !== undefined || (props.open ?? storeOpen());
  const shell = settingsShellContext(open);
  const targets = settingsTargets(page, shell.confirmSnippetReplacement);
  const answersFor = loadPageStores(page, open);

  const closeShortcut = () => {
    const combo = getEffectiveShortcutCombo("open_settings", overrides());
    return combo ? formatShortcutOnPlatform(combo, "Unassigned", displayPlatform()) : null;
  };
  let focusSearch: (() => void) | null = null;
  const focusSettingsSearch = () => {
    if (!focusSearch) return false;
    focusSearch();
    return true;
  };
  const changeOpen = (next: boolean) => {
    snapshot(useUIStore).setSettingsDialogOpen(next);
    if (!next) props.onClose?.();
  };

  const settings: NonNullable<Parameters<typeof SettingsWindow>[0]["settings"]> = {
    get testID() { return props.testID ? `${props.testID}-view` : undefined; },
    get pages() { return shell.pages(); },
    get isMobile() { return shell.isMobile(); },
    get accountPageClosed() { return shell.accountPageClosed(); },
    get newSettingPages() { return shell.newSettingPages(); },
    acknowledgeNewSettingPage: shell.acknowledgeNewSettingPage,
    getSearchResults: shell.getSearchResults,
    prepareSearchTarget: shell.prepareSearchTarget,
    revealSearchItem: shell.revealSearchItem,
    openPluginAdd: shell.openPluginAdd,
    renderSnippetDialog: shell.renderConfirmDialog,
    get target() { return targets.pageTarget(); },
    navGroupTarget: targets.navGroupTarget,
    selectTarget: targets.selectTarget,
    renderMachineTarget: targets.renderMachineTarget,
    registerSearchFocus: (focus) => { focusSearch = focus; },
    get settingsSlug() { return page(); },
    setSettingsPage: (slug) => snapshot(useUIStore).setSettingsPage(slug),
    get jumpRequest() { return jump(); },
    consumeJumpRequest: (itemId) => {
      snapshot(useUIStore).clearSettingsJumpRequest();
      if (itemId) openSettingsTabFor(itemId);
    },
    get closeShortcut() { return closeShortcut(); },
    get runtimeKey() { return getRuntimeKey(); },
    get answersFor() { return answersFor(); },
    renderPage: (slug) => shell.withAvailability(renderRegisteredPage(props.pages, slug)),
    renderSidebar: (slug, onItemSelect) => shell.withAvailability(renderRegisteredSidebar(props.pages, slug, onItemSelect)),
  };

  const mobile = props.mobile;
  // Each field is its own prop: a spread is read once when the view mounts (as in SettingsWindow).
  if (mobile) return (
    <PageRoot surface="settings">
      {() => <SettingsView {...mobile} testID={settings.testID} isMobile={settings.isMobile} accountPageClosed={settings.accountPageClosed} pages={settings.pages} newSettingPages={settings.newSettingPages} acknowledgeNewSettingPage={settings.acknowledgeNewSettingPage} getSearchResults={settings.getSearchResults} prepareSearchTarget={settings.prepareSearchTarget} revealSearchItem={settings.revealSearchItem} openPluginAdd={settings.openPluginAdd} renderSnippetDialog={settings.renderSnippetDialog} target={settings.target} navGroupTarget={settings.navGroupTarget} selectTarget={settings.selectTarget} renderMachineTarget={settings.renderMachineTarget} registerSearchFocus={settings.registerSearchFocus} setSettingsPage={settings.setSettingsPage} jumpRequest={settings.jumpRequest} consumeJumpRequest={settings.consumeJumpRequest} closeShortcut={settings.closeShortcut} runtimeKey={settings.runtimeKey} renderPage={settings.renderPage} renderSidebar={settings.renderSidebar} settingsSlug={page()} forceMobile isWindowed />}
    </PageRoot>
  );
  return (
    <SettingsWindow
      open={open()}
      onOpenChange={changeOpen}
      onOverlayClosed={() => useSettingsOverlayContainer.setState({ container: null })}
      focusSettingsSearch={touchDevice() ? undefined : focusSettingsSearch}
      testID={props.testID}
      registerCloseTarget={({ close, priority }) => registerCloseTab(close, priority)}
      settings={settings}
    />
  );
}
