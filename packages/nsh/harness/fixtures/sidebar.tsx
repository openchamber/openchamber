import { host, platform, signal, Text, View } from "nsh";
import { addTranslations, t as localizedText } from "nsh/i18n";

import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../src/lib/i18n";
import ukrainian from "../../src/lib/i18n/catalogs/uk.json";
import { Sidebar } from "../../src/ui/sidebar";
import type { SidebarPeek } from "../../src/ui/sidebar";
import { FRAME_HEIGHT, FRAME_WIDTH, SIDEBAR_ACTION_LABEL, SIDEBAR_DISABLED_LABEL, SIDEBAR_FIXTURE_ERROR, SIDEBAR_LONG_TEXT, SIDEBAR_TOGGLE_LABEL, sidebarRows, sidebarVariants } from "../../src/ui/sidebar.states";
import type { SidebarState, SidebarVariant } from "../../src/ui/sidebar.states";
import { probe } from "../probe";

function FailingContent(): never {
  throw new Error(SIDEBAR_FIXTURE_ERROR);
}

function SidebarActions(props: { state: SidebarState; visible: boolean }) {
  const { id } = props.state;
  const active = signal(props.state.selected ?? false);
  return (
    <>
      <View
        testID={props.visible ? `${id}-action` : undefined}
        role="button"
        focusable={props.visible}
        accessibilityLabel={t(SIDEBAR_ACTION_LABEL)}
        accessibilityState={{ pressed: active() }}
        class={`h-7 items-center justify-center ${active() ? "bg-interactive-selection" : ""}`}
        onPress={() => {
          probe(`${id}:action`)();
          active.set(!active());
        }}
      >
        <Text class="text-[14px] leading-5">{t(SIDEBAR_ACTION_LABEL)}</Text>
      </View>
      <View
        testID={props.visible ? `${id}-disabled` : undefined}
        role="button"
        disabled
        accessibilityLabel={t(SIDEBAR_DISABLED_LABEL)}
        accessibilityState={{ disabled: true }}
        class="h-7 items-center justify-center opacity-50"
        onPress={probe(`${id}:disabled`)}
      >
        <Text class="text-[14px] leading-5">{t(SIDEBAR_DISABLED_LABEL)}</Text>
      </View>
    </>
  );
}

function SidebarFrame({ state, variant }: { state: SidebarState; variant?: SidebarVariant }) {
  const { id } = state;
  const open = signal(state.isOpen);
  const peek = signal<SidebarPeek["state"]>(state.peek ?? false);
  const titlebarWidth = signal(280);
  const overlayRef: SidebarPeek["overlayRef"] = { current: null };
  const visible = () => open() || peek() !== false;
  const content = () => {
    if (state.content === "controls") {
      return <SidebarActions state={state} visible={visible()} />;
    }
    if (!state.content) return null;
    const key = state.content === "long" ? SIDEBAR_LONG_TEXT : state.content === "loading"
      ? "sessions.sidebar.group.empty.loadingSessions" : "sessions.sidebar.group.empty.loadFailed";
    return (
      <View class="px-3 py-2">
        <Text testID={`${id}-text`} class="text-start text-[14px] leading-5">
          {id === "sidebar-narrow" ? localizedText(SIDEBAR_LONG_TEXT, { locale: "uk" }) : t(key)}
        </Text>
      </View>
    );
  };

  const reportError = state.content === "error" && (variant === "sidebar-child-error" || host.params.sidebarThrow === "true");
  const animate = variant === "sidebar-animated" || host.params.sidebarAnimate === "true";
  const handlers = {
    onPointerEnter: probe(`${id}:enter`),
    onPointerLeave: () => {
      if (state.peek !== "in") return;
      probe(`${id}:leave`)();
      peek.set(false);
    },
    onAnimationEnd: probe(`${id}:animation-end`),
  };
  return (
    <View
      testID={`${id}-frame`}
      class="relative flex-row bg-oc-shell"
      style={{ width: state.width ?? FRAME_WIDTH, height: FRAME_HEIGHT, direction: state.rtl ? "rtl" : "ltr" }}
    >
      <Sidebar
        testID={id}
        isOpen={open()}
        isMobile={state.isMobile ?? false}
        direction={state.rtl ? "rtl" : "ltr"}
        layoutAnimationMs={0}
        peek={state.peek ? { state: peek(), animationMs: animate ? 180 : 0, overlayRef, overlayHandlers: handlers } : undefined}
        onPublishedWidthChange={variant === "sidebar-titlebar" && id === "sidebar-open" ? (width, resizing) => {
          titlebarWidth.set(width);
          probe(`sidebar:titlebar:${width}:${resizing}`)();
        } : undefined}
        topBar={state.topBar ? (
          <View class="h-7 shrink-0 justify-center bg-muted/30 px-3">
            <Text testID={visible() ? `${id}-top` : undefined} class="self-start text-[14px] leading-5">
              {t("layout.mainTab.chat")}
            </Text>
          </View>
        ) : undefined}
      >
        {reportError ? <FailingContent /> : content()}
      </Sidebar>
      {variant === "sidebar-titlebar" && id === "sidebar-open" ? (
        <View testID="sidebar-titlebar-cap" class="absolute start-0 top-0 h-7 pointer-events-none" style={{ width: titlebarWidth() }} />
      ) : null}
      {state.toggle ? (
        <View
          testID={`${id}-toggle`}
          role="button"
          focusable
          accessibilityLabel={t(SIDEBAR_TOGGLE_LABEL)}
          class="absolute end-0 top-0 h-7 w-32 items-center justify-center bg-muted"
          onPress={() => {
            probe(`${id}:toggle`)();
            open.set(!open());
          }}
        >
          <Text class="text-[14px] leading-5">{t(SIDEBAR_TOGGLE_LABEL)}</Text>
        </View>
      ) : null}
    </View>
  );
}

function fixture(variant?: SidebarVariant) {
  addTranslations({ uk: { [SIDEBAR_LONG_TEXT]: ukrainian[SIDEBAR_LONG_TEXT] } });
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const setSidebarWidth = useUIStore.getState().setSidebarWidth;
  useUIStore.setState({
    sidebarWidth: 280,
    layoutAnimations: false,
    setSidebarWidth: (width) => {
      probe(`sidebar:width:${width}`)();
      setSidebarWidth(width);
    },
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sidebarRows.map((row) => (
        <View testID={`${row[0].id}-row`} class="flex-row gap-3">
          {row.map((state) => <SidebarFrame state={state} variant={variant} />)}
        </View>
      ))}
    </View>
  );
}

export function SidebarFixture() {
  return fixture();
}

export const sidebarFixtureVariants = sidebarVariants.map((variant) => [variant, () => fixture(variant)] as const);
