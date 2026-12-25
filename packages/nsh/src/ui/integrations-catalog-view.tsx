import { untracked, View } from "nsh";
import type { CatalogPluginComponent } from "@/lib/integrations-catalog/registry";

import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ScrollableOverlay } from "./scrollable-overlay";
import { t } from "../lib/i18n";
import type { IntegrationsCatalogViewProps } from "./integrations-catalog-model";
import { part } from "./integrations-catalog-model";
import { createIntegrationsCatalog } from "./integrations-catalog-state";
import { createCatalogBrowse } from "./integrations-catalog-browse";
import { createCatalogDetail } from "./integrations-catalog-detail";

export type { CatalogMcpApi, CatalogPluginApi, CatalogSkillApi, CatalogExtensionApi, IntegrationsCatalogViewProps } from "./integrations-catalog-model";

export function IntegrationsCatalogView(props: IntegrationsCatalogViewProps) {
  const catalog = createIntegrationsCatalog(props);
  const { selectedEntry, selectedId, busyId, confirm, installEntry, uninstallEntry, open } = catalog;

  const browsing = createCatalogBrowse(catalog, props);
  const { rail, browse } = browsing;

  const details = createCatalogDetail(catalog, props);
  const { detail } = details;

  const confirmDialog = () => {
    const request = confirm();
    if (!request) return null;
    const entry = request.entry;
    const plugin = entry.components.find((candidate): candidate is CatalogPluginComponent => candidate.kind === "plugin");
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) confirm.set(null);
        }}
      >
        <DialogContent testID={part(props.testID, "confirm")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {request.kind === "plugin-install" ? t("integrationsCatalog.plugin.confirm.title", { name: entry.name }) : t("integrationsCatalog.uninstall.title", { name: entry.name })}
            </DialogTitle>
            <DialogDescription>
              {request.kind === "plugin-install"
                ? t("integrationsCatalog.plugin.confirm.description", { spec: plugin?.spec ?? "" })
                : t("integrationsCatalog.uninstall.description", { name: entry.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={part(props.testID, "confirm-cancel")} variant="ghost" size="sm" onPress={() => confirm.set(null)} label={t("integrationsCatalog.plugin.confirm.cancel")} />
            {request.kind === "plugin-install" ? (
              <Button
                testID={part(props.testID, "confirm-install")}
                size="sm"
                disabled={busyId() === entry.id}
                onPress={() => {
                  confirm.set(null);
                  void installEntry(entry, request.component);
                }}
                label={t("integrationsCatalog.action.install")}
              />
            ) : (
              <Button
                testID={part(props.testID, "confirm-uninstall")}
                variant="destructive"
                size="sm"
                disabled={busyId() === entry.id}
                onPress={() => void uninstallEntry(entry)}
                label={t("integrationsCatalog.uninstall.confirm")}
              />
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  };

  return () => {
    if (!open()) return null;
    const entry = selectedEntry();
    return (
      <View testID={props.testID} class="absolute inset-0 z-10 flex-row bg-background">
        {rail()}
        <ScrollableOverlay
          testID={part(props.testID, "main")}
          outerClass="min-w-0 flex-1"
          ref={(ref) => {
            catalog.scroller = ref;
          }}
          onScroll={(event) => {
            if (!untracked(selectedId)) catalog.browseScrollTop = event.offset.y;
          }}
          disableHorizontal
        >
          {entry ? detail(entry) : browse()}
        </ScrollableOverlay>
        {confirmDialog()}
      </View>
    );
  };
}
