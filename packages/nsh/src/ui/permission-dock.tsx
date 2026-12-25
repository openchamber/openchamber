import { effect, signal, Text, untracked, View, windowSize } from "nsh";

import type { PermissionReply, PermissionRequest } from "@/types/permission";
import { canSavePermission, describeSavePatterns } from "@/components/chat/permissionSummary";
import { shortcutRegistry } from "@/lib/shortcuts";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { cx } from "./class-names";
import { ComposerFloatingPanel } from "./composer-floating-panel";
import type { FloatingPanelClearance } from "./composer-floating-panel";
import { Icon } from "./icon";
import { PermissionActions, PermissionRequestContent, type PermissionShortcutHints } from "./permission-card";
import { permissionContentOf } from "./permission-content";
import { getPermissionToolPresentation } from "./permission-tool-presentation";
import { ScrollableOverlay } from "./scrollable-overlay";
import { META_TEXT } from "./tool-row-text";
import { TooltipContent, TooltipView } from "./tooltip";

export type PermissionDockProps = {
  sessionId: string | null;
  directory?: string;
  hidden: boolean;
  permissions?: readonly PermissionRequest[];
  subscribeReveal?: (ids: readonly string[], onReveal: (id: string) => void) => () => void;
  respond?: (permission: PermissionRequest, response: PermissionReply, note?: string) => Promise<void>;
  sourceCommand?: (permission: PermissionRequest) => string | undefined;
  displayPath?: (path: string) => string;
  offline?: boolean;
  shortcutHints?: (permission: PermissionRequest) => PermissionShortcutHints | undefined;
  isFromSubagent?: (sessionID: string) => boolean;
  availableMaxHeight?: number;
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
  testID?: string;
};

export function PermissionDock(props: PermissionDockProps) {
  const permissions = () => props.permissions ?? [];
  const selectedId = signal<string | null>(null);
  const collapsed = signal(false);
  const responding = signal<ReadonlySet<string>>(new Set());
  const denyReason = signal("");
  const noteFocused = signal(false);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  effect(() => {
    const subscribe = props.subscribeReveal;
    if (!subscribe || props.hidden) return;
    const ids = permissions().map((permission) => permission.id);
    return untracked(() => subscribe(ids, (revealed) => {
      selectedId.set(revealed);
      collapsed.set(false);
    }));
  });

  const currentIndex = () => Math.max(0, permissions().findIndex((permission) => permission.id === selectedId()));
  const current = () => permissions()[currentIndex()];
  const currentKey = memo(() => JSON.stringify([props.hidden, current()?.sessionID, current()?.id]));
  effect(() => {
    currentKey();
    untracked(() => denyReason.set(""));
  });
  const title = () => t("chat.permissionCard.title");
  const toggleLabel = () => (collapsed() ? t("chat.permissionDock.expandAria") : t("chat.permissionDock.collapseAria"));

  const respond = async (permission: PermissionRequest, response: PermissionReply) => {
    if (props.offline || responding().has(permission.id) || !props.respond) return;
    if (response === "always" && !canSavePermission(permission.save)) return;
    responding.set(new Set([...responding(), permission.id]));
    const answered = currentKey();
    try {
      await props.respond(permission, response, response === "reject" ? denyReason().trim() || undefined : undefined);
      if (currentKey() === answered) denyReason.set("");
    } catch (error) {
      console.error("[PermissionDock] Failed to respond to permission:", error);
    } finally {
      const next = new Set(responding());
      next.delete(permission.id);
      responding.set(next);
    }
  };
  const handleShortcut = (reply: PermissionReply) => {
    const permission = current();
    if (props.hidden || props.offline || !permission || !props.respond || responding().has(permission.id)) return false;
    if (reply === "always" && !canSavePermission(permission.save)) return false;
    void respond(permission, reply);
    return true;
  };
  const answersKeys = memo(() => Boolean(props.shortcutHints) && !props.hidden && !props.offline && !noteFocused() && Boolean(current()));
  const savesKeys = memo(() => answersKeys() && canSavePermission(current()?.save));
  effect(() => {
    if (!answersKeys()) return;
    const once = shortcutRegistry.register("permission_allow_once", () => handleShortcut("once"));
    const deny = shortcutRegistry.register("permission_deny", () => handleShortcut("reject"));
    return () => { once(); deny(); };
  });
  effect(() => {
    if (!savesKeys()) return;
    return shortcutRegistry.register("permission_allow_always", () => handleShortcut("always"));
  });

  const bodyMaxHeight = () => {
    const viewportCap = windowSize().height * 0.5;
    return props.availableMaxHeight === undefined ? viewportCap : Math.min(viewportCap, Math.max(120, props.availableMaxHeight - 96));
  };

  return (
    <If when={!props.hidden && permissions().length > 0 ? current() : null}>
      {(permission) => {
        const tool = () => getPermissionToolPresentation(permission());
        return (
          <ComposerFloatingPanel
            testID={props.testID}
            role="dialog"
            ariaLabel={title()}
            compact={collapsed()}
            onClearanceChange={props.onClearanceChange}
            header={(
              <>
                <TooltipView
                  testID={id("toggle")}
                  role="button"
                  onPress={() => collapsed.set(!collapsed())}
                  accessibilityState={{ expanded: !collapsed() }}
                  accessibilityLabel={toggleLabel()}
                  class="flex min-w-0 flex-1 flex-row items-center gap-2 max-[1025px]:pointer-coarse:min-h-9 text-start text-muted-foreground transition-colors hover:text-foreground"
                  tooltip={<TooltipContent side="top" sideOffset={6}><Text>{toggleLabel()}</Text></TooltipContent>}
                >
                  <Icon name="question" class="size-3.5 shrink-0 text-status-warning" />
                  <Icon name={collapsed() ? "arrow-up-s" : "arrow-down-s"} class="size-4 shrink-0" />
                  <Text testID={id("title")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] min-w-0 shrink truncate text-foreground">{title()}</Text>
                  <If when={props.isFromSubagent?.(permission().sessionID) ?? false}>
                    <Text testID={id("subagent")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground">
                      {t("chat.questionCard.fromSubagent")}
                    </Text>
                  </If>
                  <If when={permissions().length > 1}>
                    <Text testID={id("progress")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] shrink-0 tabular-nums text-muted-foreground">
                      {t("chat.formDock.progress", { current: String(currentIndex() + 1), total: String(permissions().length) })}
                    </Text>
                  </If>
                </TooltipView>
                <If when={!collapsed() && permissions().length > 1}>
                  <View testID={id("steps")} class="flex shrink-0 flex-row items-center gap-1" role="tablist">
                    <Each of={[...permissions()]} key={(entry) => entry.id}>
                      {(entry, index) => {
                        const label = () => t("chat.permissionDock.stepAria", { index: String(index() + 1), tool: getPermissionToolPresentation(entry()).name });
                        return (
                          <TooltipView
                            testID={id(`step-${index()}`)}
                            role="tab"
                            accessibilityState={{ selected: index() === currentIndex() }}
                            accessibilityLabel={label()}
                            onPress={() => selectedId.set(entry().id)}
                            class="flex size-4 items-center justify-center max-[1025px]:pointer-coarse:size-9"
                            tooltip={<TooltipContent side="top" sideOffset={6}><Text>{label()}</Text></TooltipContent>}
                          >
                            <View class={cx("size-1.5 rounded-full transition-colors", index() === currentIndex() ? "bg-primary" : "bg-foreground/15")} />
                          </TooltipView>
                        );
                      }}
                    </Each>
                  </View>
                </If>
                <View testID={id("tool")} class="flex shrink-0 flex-row items-center gap-1.5 text-muted-foreground">
                  {tool().icon}
                  <Text class={cx(META_TEXT, "font-medium")}>{tool().name}</Text>
                </View>
              </>
            )}
          >
            <If when={!collapsed()}>
              <View testID={id("body")}>
                <ScrollableOverlay
                  outerClass={`max-h-[${Math.round(bodyMaxHeight())}px]`}
                  class="px-1.5"
                  disableHorizontal
                  useScrollShadow
                  scrollShadowSize={16}
                  fillContainer={false}
                >
                  <Each of={[permission().id]}>
                    {() => (
                      <PermissionRequestContent
                        permission={permission()}
                        testID={id("content")}
                        {...permissionContentOf(permission(), props.sourceCommand?.(permission()))}
                        displayPath={props.displayPath}
                      />
                    )}
                  </Each>
                </ScrollableOverlay>
                <Each of={[currentKey()]}>
                  {() => (
                    <PermissionActions
                      permission={permission()}
                      isResponding={responding().has(permission().id)}
                      onRespond={(response: PermissionReply) => void respond(permission(), response)}
                      denyReason={denyReason()}
                      onDenyReasonChange={(value) => denyReason.set(value)}
                      onNoteFocusChange={(focused) => noteFocused.set(focused)}
                      offline={props.offline}
                      canSave={canSavePermission(permission().save ?? [])}
                      savePatterns={describeSavePatterns(permission().action, permission().save ?? []).map((pattern) => props.displayPath?.(pattern) ?? pattern)}
                      shortcutHints={props.shortcutHints?.(permission())}
                      testID={id("actions")}
                      variant="dock"
                    />
                  )}
                </Each>
              </View>
            </If>
          </ComposerFloatingPanel>
        );
      }}
    </If>
  );
}
