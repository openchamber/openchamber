import type { Accessor } from "nsh";

import { orderSidebarPages } from "@/components/session/sidebar/pages/sidebarPageOrder";
import { useGuestPages } from "@/hooks/useGuestSurfaces";
import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { shallow } from "../../state/zustand-shallow";
import type { SidebarPage } from "../../ui/sidebar-page-row";

type BuiltinPage = "overview" | "source-board" | "scheduled" | "archive" | "stats" | "integrations";

const ICON = {
  overview: "compass-3",
  "source-board": "git-pull-request",
  scheduled: "calendar-schedule",
  archive: "archive",
  stats: "bar-chart",
  integrations: "apps-2-add",
} satisfies Record<BuiltinPage, string>;

const NO_PAGES: readonly SidebarPage[] = [];

export type SidebarPages = { arranged: Accessor<readonly SidebarPage[]>; visible: Accessor<readonly SidebarPage[]> };

export function sidebarPages(enabled: Accessor<boolean>): SidebarPages {
  const open = select(useUIStore, (state) => ({
    overviewAvailable: state.overviewFeatureAvailable,
    overview: state.isOverviewOpen,
    sourceBoard: state.isSourceBoardOpen,
    scheduled: state.isScheduledTasksDialogOpen,
    archive: state.isArchivePageOpen,
    stats: state.isUsageStatsPageOpen,
    integrations: state.isIntegrationsCatalogOpen,
    guestPage: state.openGuestPageId,
  }), shallow);
  const pageOrder = select(useSessionDisplayStore, (state) => state.pageOrder);
  const hiddenPages = select(useSessionDisplayStore, (state) => state.hiddenPages);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const guestPages = useHook(() => useGuestPages());

  const arranged = memo(() => {
    if (!enabled()) return NO_PAGES;
    const ui = useUIStore.getState;
    const state = open();
    const builtin = (id: BuiltinPage, label: string, isOpen: boolean, set: (next: boolean) => void, shortcut: string | null = null): SidebarPage => (
      { id, label, icon: ICON[id], iconSrc: null, open: isOpen, toggle: () => set(!isOpen), shortcut }
    );
    const pages: SidebarPage[] = [];
    if (state.overviewAvailable) pages.push(builtin("overview", t("overview.title"), state.overview, (next) => ui().setOverviewOpen(next), "open_overview"));
    pages.push(
      builtin("source-board", t("sourceBoard.title"), state.sourceBoard, (next) => ui().setSourceBoardOpen(next), "toggle_source_board"),
      builtin("scheduled", t("sessions.sidebar.header.actions.scheduledTasks"), state.scheduled, (next) => ui().setScheduledTasksDialogOpen(next)),
      builtin("archive", t("sessions.sidebar.nav.archive"), state.archive, (next) => ui().setArchivePageOpen(next), "open_archive"),
      builtin("stats", t("usageStats.openAction"), state.stats, (next) => ui().setUsageStatsPageOpen(next)),
    );
    if (!enterpriseMode()) {
      pages.push(builtin("integrations", t("integrationsCatalog.sidebar.open"), state.integrations, (next) => ui().setIntegrationsCatalogOpen(next)));
    }
    for (const guest of guestPages()) {
      const isOpen = state.guestPage === guest.id;
      pages.push({
        id: `guest:${guest.id}`,
        label: guest.pageTitle ?? guest.name,
        icon: resolveGuestIconName(guest.icon),
        iconSrc: guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset) ?? null,
        open: isOpen,
        toggle: () => ui().setOpenGuestPage(isOpen ? null : guest.id),
        shortcut: null,
      });
    }
    return pageOrder().length === 0 ? pages : orderSidebarPages(pages, pageOrder());
  });
  const visible = memo(() => {
    const hidden = new Set(hiddenPages());
    return hidden.size === 0 ? arranged() : arranged().filter((page) => !hidden.has(page.id));
  });
  return { arranged, visible };
}
