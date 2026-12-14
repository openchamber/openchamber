import { signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { IntegrationsCatalogView } from "../../src/ui/integrations-catalog-view";
import { catalogDirectory, catalogFrames, catalogPdfSkill, catalogServers, catalogStatuses, outsideCatalogSkills } from "../../src/ui/integrations-catalog-view.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";
import { catalogFixtureLogo } from "./integrations-catalog-logos";

export function IntegrationsCatalogViewFixture() {
  const statusesByName = new Map(Object.entries(catalogStatuses));
  const servers = signal<readonly { name: string; disabled?: boolean }[]>(catalogServers);
  const skills = signal(outsideCatalogSkills);
  const ui = useUIStore.getState();
  ui.setIntegrationsCatalogOpen(true);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-2">
        <Button testID="catalog-fixture-clear" label={t("integrationsCatalog.category.all")} onPress={() => {
          servers.set([]);
          skills.set(outsideCatalogSkills);
        }} />
        <Button testID="catalog-fixture-skill" label={t("integrationsCatalog.status.skill")} onPress={() => skills.set([...outsideCatalogSkills, catalogPdfSkill])} />
        <Button testID="catalog-fixture-close" label={t("mobile.surface.closeAria")} onPress={() => ui.setArchivePageOpen(true)} />
        <Button testID="catalog-fixture-open" label={t("integrationsCatalog.page.title")} onPress={() => ui.setIntegrationsCatalogOpen(true)} />
        <Button testID="catalog-fixture-ar" label={label("ar")} onPress={() => void showLocale("ar")} />
      </View>
      {catalogFrames.map(({ id, width, height, direction }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }} class="relative">
          <IntegrationsCatalogView
            testID={id}
            directory={catalogDirectory}
            vendorLogo={catalogFixtureLogo}
            mcp={{
              servers: servers(),
              statuses: Object.fromEntries(servers().flatMap(({ name }) => {
                const status = statusesByName.get(name);
                return status ? [[name, status]] : [];
              })),
              create: async (draft) => {
                probe(`create:${draft.name}:${draft.type}:${draft.url}:${draft.command.join(" ")}`)();
                if (draft.name === "azure-devops") return new Promise(() => undefined);
                if (draft.name === "deepwiki") return { ok: false };
                servers.set([...servers(), { name: draft.name }]);
                return { ok: true };
              },
              remove: async (name) => {
                probe(`remove:${name}`)();
                servers.set(servers().filter((server) => server.name !== name));
                return { ok: true };
              },
              refresh: async ({ directory, silent }) => probe(`refresh:${directory}:${silent === true}`)(),
              connect: (name, directory) => probe(`connect:${name}:${directory}`)(),
              select: (name) => probe(`select:${name}`)(),
            }}
            plugins={{
              entries: [],
              registryInfo: {},
              create: async ({ spec, scope }) => {
                probe(`plugin:${spec}:${scope}`)();
                return { ok: true };
              },
            }}
            skills={{ installed: skills() }}
          />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
