import { host, signal, View } from "nsh";

import type { SkillsRepoScanResponse } from "@/lib/api/skills-catalog";

import { AddCatalogDialog } from "../../src/ui/add-catalog-dialog";
import { ADD_CATALOG_FRAME, addCatalogExistingCatalogs, addCatalogStateOf } from "../../src/ui/add-catalog-dialog.states";
import { probe } from "../probe";

const FOUND: SkillsRepoScanResponse = {
  ok: true,
  items: [],
};

const FOUND_ONE: SkillsRepoScanResponse = {
  ok: true,
  items: [{ sourceId: "scan", repoSource: "acme/team", skillDir: "review", skillName: "review", installable: true }],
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
        writeCatalogs={async (catalogs) => {
          saved();
          probe(`${state.id}-saved:${JSON.stringify(catalogs.map(({ source, subpath }) => [source, subpath]))}`)();
          return { ok: true };
        }}
        identities={state.identities}
        remote={host.params.remote === "true"}
        readRemoteIdentities={async () => [{ id: "remote-key", name: "Workshop key", transport: "ssh" }]}
        loadIdentities={probe(`${state.id}-load-identities`)}
        scanRepo={async ({ source, subpath }) => {
          scanned();
          probe(`${state.id}-scanned:${JSON.stringify([source, subpath])}`)();
          return host.params.found === "one" ? FOUND_ONE : FOUND;
        }}
      />
    </View>
  );
}
