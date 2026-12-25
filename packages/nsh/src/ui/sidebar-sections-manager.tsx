import { computed, effect, Overlay, signal, untracked, View, windowSize } from "nsh";
import type { Point, ViewRef } from "nsh";

import { FLOATING_SHADOW } from "./elevation";
import { direction, t } from "../lib/i18n";
import type { SidebarSectionsUiState, SidebarSectionsActions, SidebarDisplayState, SidebarDisplayChange, SidebarSectionsProject, SidebarSectionsFolder, SidebarSectionsPage, Model } from "./sidebar-sections-model";
import { SectionList, PageList } from "./sidebar-section-rows";
import { SectionEditor } from "./sidebar-section-editor";

export type { SidebarSectionsUiState, SidebarSectionsActions, SidebarDisplayState, SidebarDisplayChange, SidebarSectionsProject, SidebarSectionsFolder, SidebarSectionsPage } from "./sidebar-sections-model";

const SECTIONS_PANEL_CLASS = `relative bg-surface-elevated rounded-xl ${FLOATING_SHADOW}`;

export type SidebarSectionsManagerProps = {
  anchor?: ViewRef | null;
  pressedTrigger?: (point: Point) => boolean;
  pages: boolean;
  ui?: SidebarSectionsUiState;
  actions?: SidebarSectionsActions;
  display?: SidebarDisplayState;
  onDisplayChange?: (change: SidebarDisplayChange) => void;
  sessionWorkEnabled?: boolean;
  projects?: readonly SidebarSectionsProject[];
  foldersByProject?: Readonly<Record<string, readonly SidebarSectionsFolder[]>>;
  arrangedPages?: readonly SidebarSectionsPage[];
  directoryName?: (path: string) => string;
  testID?: string;
};

const CLOSED_UI: SidebarSectionsUiState = { managerOpen: false, draft: null, draftIsNew: false, draftMatchCount: null, pagesListOpen: false };

const EMPTY_DISPLAY: SidebarDisplayState = {
  sections: [],
  pinLists: [],
  hiddenSections: [],
  hiddenPages: [],
  showChatsSection: true,
  showPinnedSection: true,
  showWorkSection: true,
  keepWorkInPlace: false,
  keepPinnedInPlace: false,
  pinnedInWork: false,
  sessionBatchSize: null,
};

const noop = () => undefined;

const NO_ACTIONS: SidebarSectionsActions = {
  canAddSidebarSection: () => false,
  closeSectionsManager: noop,
  closeSidebarPagesList: noop,
  commitSectionDraft: noop,
  deleteSidebarPinList: noop,
  deleteSidebarSection: noop,
  discardSectionDraft: noop,
  editSection: noop,
  openSidebarPagesList: noop,
  saveSidebarPageOrder: noop,
  saveSidebarSections: noop,
  setSidebarPageHidden: noop,
  setSidebarSectionHidden: noop,
  updateSectionDraft: noop,
};

type PanelSide = "left" | "right" | "bottom";

const PANEL_GAP = 8;
const PANEL_EDGE = 8;

const panelWidth = () => Math.max(0, Math.min(416, windowSize().width - 32));

/**
 * Base UI's flip: the panel opens beside the anchor on its inline-end side, then on the other side, and under the anchor
 * (aligned to its start) when the window has no room for it on either side, as on a phone where the sidebar fills the width.
 */
function panelSide(anchor: { left: number; right: number }, rtl: boolean): PanelSide {
  const room = windowSize().width;
  const width = panelWidth();
  const fitsRight = anchor.right + PANEL_GAP + width <= room - PANEL_EDGE;
  const fitsLeft = anchor.left - PANEL_GAP - width >= PANEL_EDGE;
  if (rtl) return fitsLeft ? "left" : fitsRight ? "right" : "bottom";
  return fitsRight ? "right" : fitsLeft ? "left" : "bottom";
}

export function SidebarSectionsManager(props: SidebarSectionsManagerProps) {
  const model: Model = {
    ui: () => props.ui ?? CLOSED_UI,
    actions: () => props.actions ?? NO_ACTIONS,
    display: () => props.display ?? EMPTY_DISPLAY,
    change: (change) => props.onDisplayChange?.(change),
    workEnabled: () => props.sessionWorkEnabled ?? false,
    projects: () => props.projects ?? [],
    folders: () => props.foldersByProject ?? {},
    pages: () => props.arrangedPages ?? [],
    directoryName: (path) => (props.directoryName ? props.directoryName(path) : path),
    partID: (part) => (props.testID ? `${props.testID}-${part}` : undefined),
  };
  const draftID = computed(() => model.ui().draft?.id ?? null);
  const managerOpen = computed(() => model.ui().managerOpen);
  const view = signal<"list" | "pages" | "editor">("list");
  effect(() => {
    view.set(draftID() !== null ? "editor" : model.ui().pagesListOpen && props.pages ? "pages" : "list");
  });
  const content = () => {
    const current = view();
    if (current === "editor") {
      const id = draftID();
      const initial = untracked(() => model.ui().draft);
      return id !== null && initial ? <SectionEditor model={model} initial={initial} /> : null;
    }
    if (current === "pages") return <PageList model={model} />;
    return <SectionList pages={props.pages} model={model} />;
  };
  const side = signal<PanelSide | null>(null);
  effect(() => {
    const anchor = managerOpen() ? props.anchor : null;
    windowSize();
    if (!anchor) {
      side.set(null);
      return;
    }
    const rtl = direction() === "rtl";
    let active = true;
    void anchor.measure().then((measured) => {
      if (!active || !measured) return;
      const left = measured.pagePosition.x;
      side.set(panelSide({ left, right: left + measured.bounds.size.width }, rtl));
    });
    return () => {
      active = false;
    };
  });
  return () =>
    managerOpen() && props.anchor && side() ? (
      <Overlay
        anchor={props.anchor}
        placement={side() ?? "right"}
        align="start"
        offset={PANEL_GAP}
        margin={PANEL_EDGE}
        onPressOutside={({ pagePosition }) => {
          if (!props.pressedTrigger?.(pagePosition)) model.actions().closeSectionsManager();
        }}
        onCancel={() => model.actions().closeSectionsManager()}
      >
        <View
          testID={props.testID}
          role="dialog"
          accessibilityLabel={t("sessions.sidebar.sections.title")}
          class={`${SECTIONS_PANEL_CLASS} flex-col`}
          style={{
            width: panelWidth(),
            maxHeight: Math.max(0, Math.min(640, windowSize().height - 64)),
          }}
        >
          <View class="min-h-0 shrink flex-col overflow-hidden rounded-xl">{content()}</View>
        </View>
      </Overlay>
    ) : null;
}
