import { computed, effect, keymap, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ComposerFloatingPanel, type FloatingPanelClearance } from "./composer-floating-panel";
import { FOCUS_FILL } from "./focus";
import { FormCard } from "./form-card";
import { Icon, type IconName } from "./icon";
import { MessageList } from "./message-list";
import { PauseClock } from "./pause-clock";
import { PermissionCard } from "./permission-card";
import { SessionErrorNotice } from "./session-error-notice";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type SessionRef = { parentSessionId: string; btwSessionId: string; directory: string };
type ListProps = Parameters<typeof MessageList>[0];
type FormProps = Parameters<typeof FormCard>[0];
type PermissionProps = Parameters<typeof PermissionCard>[0];

export type BtwPanelState = {
  parentPromoted: boolean;
  btwSessionId: string | null;
  btwDirectory: string | null;
  boundaryMessageID: string | null;
  collapsed: boolean;
  creating: boolean;
  pending: boolean;
};

export type BtwPanelProps = {
  parentSessionId: string;
  panel: BtwPanelState;
  hidden: boolean;
  onExit: () => void;
  testID?: string;
  collapsedBusy?: boolean;
  frameMaxHeight?: number;
  bodyMaxHeight?: number;
  transcript?: Omit<ListProps, "sessionKey" | "isLoadingOlder" | "directory" | "listFooter" | "stickyUserHeader">;
  forms?: readonly { key: string; props: FormProps }[];
  recoveredQuestions?: readonly { key: string; props: FormProps }[];
  permissions?: readonly { key: string; props: PermissionProps }[];
  errorNotice?: Partial<Parameters<typeof SessionErrorNotice>[0]>;
  /** Draws the expanded sheet's body itself (the live fork's transcript) in place of `transcript`. */
  renderLiveBody?: (session: SessionRef) => JSX.Element;
  /** How far the panel reaches above the composer, for the column's fade, tail and riders. */
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
  onSetCollapsed?: (parentSessionId: string, collapsed: boolean) => void;
  onPromote?: (session: SessionRef) => Promise<void>;
  onDestroy?: (session: SessionRef) => Promise<boolean>;
};

const HEADER_BUTTON = "size-7 rounded-lg text-muted-foreground transition-colors hover:text-foreground hover:bg-transparent active:bg-transparent";

export function BtwPanel(props: BtwPanelProps) {
  const id = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const forkId = computed(() => props.panel.btwSessionId);
  const forkDirectory = computed(() => props.panel.btwDirectory);
  const boundary = computed(() => props.panel.boundaryMessageID);
  const isCollapsed = computed(() => props.panel.collapsed);
  const isHidden = computed(() => props.hidden);
  const session = (): SessionRef | null => {
    const btwSessionId = forkId();
    const directory = forkDirectory();
    boundary();
    return btwSessionId && directory ? { parentSessionId: props.parentSessionId, btwSessionId, directory } : null;
  };
  effect(() => {
    const { collapsed, pending, creating, btwSessionId } = props.panel;
    if (!collapsed && (pending || creating || btwSessionId)) {
      return keymap.bind("escape", () => props.onExit(), { when: "always" });
    }
  });

  const action = (suffix: string, label: string, icon: IconName, onPress: () => void, compact = true) => (
    <Tooltip side="top" sideOffset={6} content={label}>
      <Button testID={id(suffix)} size="icon" variant="ghost" class={compact ? HEADER_BUTTON : undefined} accessibilityLabel={label} onPress={onPress}>
        <Icon name={icon} class={icon === "external-link" ? "size-3.5" : "size-4"} />
      </Button>
    </Tooltip>
  );
  const loading = () => (
    <View testID={id("loading")} class="flex-row items-center gap-2 px-4 py-4 text-muted-foreground">
      <Icon name="loader-4" class="size-4 animate-spin" />
      <Text class="text-sm">{t("chat.btw.loading")}</Text>
    </View>
  );
  const frame = (actions: JSX.Element, body?: JSX.Element, toggle?: () => void, draftHint?: string) => {
    const collapsed = isCollapsed();
    const label = t(collapsed ? "chat.btw.expandAria" : "chat.btw.collapseAria");
    return (
      <ComposerFloatingPanel
        constrainAccessibleBounds
        testID={props.testID}
        role="dialog"
        ariaLabel="btw"
        compact={toggle || draftHint ? collapsed : false}
        maxHeight={toggle && !collapsed ? props.frameMaxHeight : undefined}
        onClearanceChange={props.onClearanceChange}
        header={<>
          {toggle ? (
            <Tooltip side="top" sideOffset={6} content={label}>
              <TooltipPressable testID={id("toggle")} role="button" accessibilityLabel={label} accessibilityState={{ disabled: false }} onPress={toggle}
                class={`min-w-0 flex-row items-center justify-center gap-2 text-muted-foreground transition-colors hover:text-foreground max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 ${FOCUS_FILL}`}>
                {collapsed && props.collapsedBusy ? <Spinner class="size-3.5" /> : <Icon name="chat-ai-3" class="size-3.5" />}
                <Icon name={collapsed ? "arrow-up-s" : "arrow-down-s"} class="size-4" />
              </TooltipPressable>
            </Tooltip>
          ) : (
            <View class="min-w-0 flex-row items-center gap-2 text-muted-foreground">
              <Icon name="chat-ai-3" class="size-3.5" />
              {draftHint ? <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px]">{draftHint}</Text> : null}
            </View>
          )}
          <View class="min-w-0 flex-1" />
          {actions}
        </>}
      >
        {body ? <>{body}<View class="h-2" /></> : null}
      </ComposerFloatingPanel>
    );
  };
  const footer = (ref: SessionRef) => {
    const working = props.transcript?.sessionIsWorking === true;
    const hasRequests = Boolean(props.forms?.length || props.recoveredQuestions?.length || props.permissions?.length);
    return (
      <>
        {hasRequests ? <View>
          <Each of={props.forms} key={(entry) => entry.key}>{(entry) => <FormCard {...entry().props} keepDraft directory={ref.directory} />}</Each>
          <Each of={props.recoveredQuestions} key={(entry) => entry.key}>{(entry) => <FormCard {...entry().props} />}</Each>
          <Each of={props.permissions} key={(entry) => entry.key}>{(entry) => <PermissionCard {...entry().props} />}</Each>
        </View> : null}
        <SessionErrorNotice {...props.errorNotice} sessionId={ref.btwSessionId} directory={ref.directory} />
        <View testID={id("working")} accessibilityElementsHidden={!working} class={`flex-row items-center gap-2 px-1 py-2 text-muted-foreground ${working ? "" : "opacity-0"}`}>
          <PauseClock paused={!working}><Spinner class="size-3.5" /></PauseClock>
          <Text class="text-xs">{t("chat.btw.working")}</Text>
        </View>
      </>
    );
  };
  const sheet = (ref: SessionRef) => {
    const promote = () => {
      void props.onPromote?.(ref).catch(() => toast.error(t("chat.btw.toast.promoteFailed")));
    };
    const destroy = () => {
      void props.onDestroy?.(ref).then((ok) => {
        if (!ok) toast.error(t("chat.btw.toast.destroyFailed"));
      });
    };
    const actions = (
      <View class="shrink-0 flex-row items-center gap-0.5">
        {action("promote", t("chat.btw.promoteAria"), "external-link", promote)}
        {action("destroy", t("chat.btw.destroyAria"), "close", destroy)}
      </View>
    );
    const transcript = props.transcript;
    const body = isCollapsed() ? undefined : props.renderLiveBody ? props.renderLiveBody(ref) : !transcript?.messages.length ? loading() : (
      <View testID={id("body")} class="relative min-h-0 w-full overflow-hidden" style={{ height: Math.min(520, props.bodyMaxHeight ?? 520) }}>
        <MessageList
          key={ref.btwSessionId}
          {...transcript}
          sessionKey={ref.btwSessionId}
          directory={ref.directory}
          isLoadingOlder={false}
          stickyUserHeader={false}
          listFooter={footer(ref)}
        />
      </View>
    );
    return frame(actions, body, () => props.onSetCollapsed?.(ref.parentSessionId, !isCollapsed()));
  };
  const stage = () => {
    if (isHidden()) return null;
    const ref = session();
    if (ref) return sheet(ref);
    if (props.panel.creating) return frame(null, loading());
    if (props.panel.pending) return frame(action("cancel", t("chat.btw.cancelAria"), "close", () => props.onExit(), false), undefined, undefined, t("chat.btw.draftHint"));
    return null;
  };
  return <>{stage()}</>;
}
