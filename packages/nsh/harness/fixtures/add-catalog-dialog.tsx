import { host, signal, View } from "nsh";

import type { SkillsRepoScanResponse } from "@/lib/api/skills-catalog";

import { AddCatalogDialog } from "../../src/ui/add-catalog-dialog";
import { ADD_CATALOG_FRAME, addCatalogExistingCatalogs, addCatalogStateOf } from "../../src/ui/add-catalog-dialog.states";
import { probe } from "../probe";

const FOUND: SkillsRepoScanResponse = {
  ok: true,
  items: [],
};

export function AddCatalogDialogFixture() {
  const state = addCatalogStateOf(String(host.params.state ?? ""));
  const open = signal(true);
  const scanned = probe(`${state.id}-scan`);
  const saved = probe(`${state.id}-save`);
  const closed = probe(`${state.id}-close`);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...ADD_CATALOG_FRAME, direction: state.direction }}>
      <AddCatalogDialog
        testID={state.id}
        open={open()}
        onOpenChange={(next) => {
          if (!next) closed();
          open.set(next);
        }}
        catalogId={state.catalogId}
        readCatalogs={async () => addCatalogExistingCatalogs}
        writeCatalogs={async () => {
          saved();
          return { ok: true };
        }}
        identities={state.identities}
        scanRepo={async () => {
          scanned();
          return FOUND;
        }}
      />
    </View>
  );
}
