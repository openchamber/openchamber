import { computed, effect, signal, Text, View } from "nsh";

import { contextSurfaceGroup, sortContextSurfaces } from "@/lib/surfaces/registry";
import type { ContextSurfaceDescriptor } from "@/lib/surfaces/registry";
import { selectWorkflowsSurfaceAvailable } from "@/lib/workflows/availability";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t, template } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { SettingsSortableVisibilityList } from "./settings-sortable-visibility-list";

export type ContextRailSurfacesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  guestSurfaces?: readonly ContextSurfaceDescriptor[];
  browserOffered?: boolean;
  sheet?: boolean;
  testID?: string;
};

export function ContextRailSurfacesDialog(props: ContextRailSurfacesDialogProps) {
  const order = select(useUIStore, (state) => state.contextRailOrder);
  const hidden = select(useUIStore, (state) => state.contextRailHiddenSurfaces);
  const workflowsAvailable = select(useUIStore, selectWorkflowsSurfaceAvailable);
  const surfaces = computed(() => sortContextSurfaces(order(), props.guestSurfaces)
    .filter((surface) => (workflowsAvailable() || surface.id !== "workflows") && (props.browserOffered !== false || surface.id !== "browser")));
  const items = computed(() => surfaces().map((surface, index, list) => ({
    id: surface.id,
    label: surface.label ?? template(surface.labelKey),
    visible: !hidden().includes(surface.id),
    groupStart: index > 0 && contextSurfaceGroup(list[index - 1]) !== contextSurfaceGroup(surface),
  })));
  const noneVisible = () => items().every((item) => !item.visible);
  const dragging = signal(false);
  const sheet = () => props.sheet ?? dialogSheetSurface();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    if (!props.open) dragging.set(false);
  });

  const reorder = (next: string[]) => {
    const { contextRailOrder, setContextRailOrder } = useUIStore.getState();
    const grouped = sortContextSurfaces(next, props.guestSurfaces).map((surface) => surface.id).filter((id) => next.includes(id));
    const shown = new Set<string>(grouped);
    setContextRailOrder([...grouped, ...contextRailOrder.filter((id) => !shown.has(id))]);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        dragging.set(false);
        props.onOpenChange(next);
      }}
    >
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        closeOnEscape={!dragging()}
        sheet={sheet()}
        class="max-w-md overflow-hidden"
        ownPadding
        backdropClass="bg-surface-overlay/60"
        layerStyle={{ direction: direction() }}
      >
        <OverlayScroll
          fitContent
          class="shrink"
          rtl={direction() === "rtl"}
          contentClass={sheet() ? "gap-4 p-4" : "gap-4 p-5"}
        >
          <DialogHeader testID={id("header")}>
            <DialogTitle testID={id("title")}>{t("contextRail.configure.dialogTitle")}</DialogTitle>
            <DialogDescription testID={id("description")}>{t("contextRail.configure.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <SettingsSortableVisibilityList
            items={items()}
            onVisibleChange={(surface: string, visible: boolean) => useUIStore.getState().setContextRailSurfaceVisible(surface, visible)}
            onReorder={reorder}
            settingsItemPrefix="layout.context-rail.surface."
            dragInstructions={t("contextRail.configure.dragInstructions")}
            onDraggingChange={(next: boolean) => dragging.set(next)}
          />
          {hidden().some((id) => props.browserOffered !== false || id !== "browser") ? (
            <View testID={id("footer")} class="flex-row items-center justify-between border-t border-border pt-3">
              {noneVisible() ? (
                <Text testID={id("warning")} class="min-w-0 shrink text-xs leading-4 text-destructive">
                  {t("contextRail.configure.noneWarning")}
                </Text>
              ) : <View />}
              <Button
                testID={id("show-all")}
                variant="link"
                size="xs"
                onPress={() => useUIStore.getState().setContextRailHiddenSurfaces([])}
                class="normal-case text-muted-foreground hover:text-foreground"
                label={t("contextRail.configure.showAll")}
              />
            </View>
          ) : null}
        </OverlayScroll>
      </DialogContent>
    </Dialog>
  );
}
