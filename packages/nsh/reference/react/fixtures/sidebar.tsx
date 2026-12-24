import { useLayoutEffect, useRef, useState } from "react";

import { Sidebar } from "@/components/layout/Sidebar";
import type { SidebarPeek } from "@/components/layout/useSidebarPeek";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as ukrainian } from "@/lib/i18n/messages/uk";
import { I18nContext } from "@/lib/i18n/react-context";
import { useUIStore } from "@/stores/useUIStore";

import { FRAME_HEIGHT, FRAME_WIDTH, SIDEBAR_ACTION_LABEL, SIDEBAR_DISABLED_LABEL, SIDEBAR_FIXTURE_ERROR, SIDEBAR_LONG_TEXT, SIDEBAR_TOGGLE_LABEL, sidebarRows, sidebarVariants } from "../../../src/ui/sidebar.states";
import type { SidebarState, SidebarVariant } from "../../../src/ui/sidebar.states";
import { Tagger } from "./tag";

function labelSidebarParts(root: HTMLElement) {
  for (const row of sidebarRows) {
    for (const { id } of row) {
      const frame = root.querySelector(`[data-testid="${id}-frame"]`);
      const sidebar = frame?.querySelector("[data-left-sidebar]");
      sidebar?.setAttribute("data-testid", id);
      frame?.querySelector(":scope > [role=separator]")?.setAttribute("data-testid", `${id}-resize`);
      sidebar?.querySelector(":scope > aside")?.setAttribute("data-testid", `${id}-pane`);
    }
  }
}

function SidebarActions({ state, visible }: { state: SidebarState; visible: boolean }) {
  const { t } = useI18n();
  const { id } = state;
  const [active, setActive] = useState(state.selected ?? false);
  return (
    <>
      <button
        data-testid={visible ? `${id}-action` : undefined}
        type="button"
        aria-pressed={active}
        className={`flex h-7 w-full items-center justify-center text-[14px] leading-5 ${active ? "bg-interactive-selection" : ""}`}
        onClick={() => setActive(!active)}
      >
        {t(SIDEBAR_ACTION_LABEL)}
      </button>
      <button
        data-testid={visible ? `${id}-disabled` : undefined}
        type="button"
        disabled
        className="flex h-7 w-full items-center justify-center text-[14px] leading-5 opacity-50"
      >
        {t(SIDEBAR_DISABLED_LABEL)}
      </button>
    </>
  );
}

function FailingContent(): never {
  throw new Error(SIDEBAR_FIXTURE_ERROR);
}

function SidebarFrame({ state, variant }: { state: SidebarState; variant?: SidebarVariant }) {
  const { id } = state;
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(state.isOpen);
  const [peek, setPeek] = useState<SidebarPeek["state"]>(state.peek ?? false);
  const overlayRef = useRef<HTMLElement | null>(null);
  const direction = state.rtl ? "rtl" : "ltr";
  const visible = open || peek !== false;
  let content = null;
  if (state.content === "controls") {
    content = <SidebarActions state={state} visible={visible} />;
  } else if (state.content) {
    const key = state.content === "long" ? SIDEBAR_LONG_TEXT : state.content === "loading"
      ? "sessions.sidebar.group.empty.loadingSessions" : "sessions.sidebar.group.empty.loadFailed";
    content = state.content === "error" && variant === "sidebar-child-error" ? <FailingContent /> : (
      <div className="px-3 py-2">
        <div data-testid={`${id}-text`} className="text-start text-[14px] leading-5">
          {id === "sidebar-narrow" ? formatMessage(ukrainian, SIDEBAR_LONG_TEXT) : t(key)}
        </div>
      </div>
    );
  }
  return (
    <div
      data-testid={`${id}-frame`}
      dir={direction}
      className="oc-workspace relative flex shrink-0"
      style={{ width: state.width ?? FRAME_WIDTH, height: FRAME_HEIGHT }}
    >
      <I18nContext.Provider value={{ ...i18n, direction }}>
        <Sidebar
          isOpen={open}
          isMobile={state.isMobile ?? false}
          peek={state.peek ? {
            state: peek,
            animationMs: variant === "sidebar-animated" ? 180 : 0,
            overlayRef,
            overlayHandlers: {
              onPointerLeave: () => { if (state.peek === "in") setPeek(false); },
              onPointerEnter: () => {},
              onAnimationEnd: () => {},
            },
          } : undefined}
          topBar={state.topBar ? (
            <div className="flex h-7 shrink-0 flex-col items-start justify-center bg-muted/30 px-3">
              <span data-testid={visible ? `${id}-top` : undefined} className="block text-[14px] leading-5">
                {t("layout.mainTab.chat")}
              </span>
            </div>
          ) : undefined}
        >
          {content}
        </Sidebar>
      </I18nContext.Provider>
      {variant === "sidebar-titlebar" && id === "sidebar-open" ? (
        <div data-testid="sidebar-titlebar-cap" data-titlebar-left-controls="" className="pointer-events-none absolute inset-s-0 top-0 h-7" style={{ width: "var(--oc-left-sidebar-width)" }} />
      ) : null}
      {state.toggle ? (
        <button
          data-testid={`${id}-toggle`}
          type="button"
          className="absolute inset-e-0 top-0 flex h-7 w-32 items-center justify-center bg-muted text-[14px] leading-5"
          onClick={() => setOpen(!open)}
        >
          {t(SIDEBAR_TOGGLE_LABEL)}
        </button>
      ) : null}
    </div>
  );
}

function Fixture({ variant }: { variant?: SidebarVariant }) {
  useLayoutEffect(() => {
    const previous = useUIStore.getState();
    useUIStore.setState({ sidebarWidth: 280, layoutAnimations: false });
    return () => useUIStore.setState({ sidebarWidth: previous.sidebarWidth, layoutAnimations: previous.layoutAnimations });
  }, []);
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {sidebarRows.map((row) => (
          <div key={row[0].id} data-testid={`${row[0].id}-row`} className="flex gap-3">
            {row.map((state) => <SidebarFrame key={state.id} state={state} variant={variant} />)}
          </div>
        ))}
        <Tagger apply={labelSidebarParts} />
      </div>
    </I18nProvider>
  );
}

export function SidebarFixture() {
  return <Fixture />;
}

export const sidebarFixtureVariants = sidebarVariants.map((variant) => [variant, () => <Fixture variant={variant} />] as const);
