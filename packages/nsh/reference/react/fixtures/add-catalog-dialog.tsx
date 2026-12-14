import * as React from "react";

import { AddCatalogDialog } from "@/components/sections/skills/catalog/AddCatalogDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { ADD_CATALOG_FRAME, addCatalogExistingCatalogs, addCatalogStateOf } from "../../../src/ui/add-catalog-dialog.states";
import { PortalsInFixture } from "./portals";

const state = addCatalogStateOf(new URLSearchParams(window.location.search).get("state"));

const profiles = state.identities.map((identity) => {
  const profile: GitIdentityProfile = {
    id: identity.id,
    name: identity.name,
    userName: identity.name,
    userEmail: "dev@example.com",
    transport: identity.transport,
  };
  if (identity.transport === "ssh") profile.sshCredentialId = "key-1";
  if (identity.account?.provider) profile.account = { provider: identity.account.provider, instance: "github.com", accountId: "dev" };
  return profile;
});

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  if (target.includes("/api/config/settings")) return Response.json({ skillCatalogs: addCatalogExistingCatalogs });
  if (target.includes("/api/git/identities")) return Response.json(profiles);
  if (target.includes("/api/config/skills/catalog/scan")) return Response.json({ ok: true, items: [] });
  return originalFetch(input, init);
};

function tagDialog(duplicateMessage: string) {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return;
  dialog.setAttribute("data-testid", state.id);
  const inputs = Array.from(dialog.querySelectorAll("input"));
  ["name", "source", "subpath"].forEach((name, index) => inputs[index]?.setAttribute("data-testid", `${state.id}-${name}`));
  const buttons = Array.from(dialog.querySelectorAll("button")).filter((button) => button.closest('[data-slot="dialog-footer"]'));
  ["cancel", "scan", "add"].forEach((name, index) => buttons[index]?.setAttribute("data-testid", `${state.id}-${name}`));
  dialog.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${state.id}-title`);
  dialog.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${state.id}-description`);
  dialog.querySelector('[data-slot="select-trigger"], [role="combobox"]')?.setAttribute("data-testid", `${state.id}-identity`);
  for (const note of Array.from(dialog.querySelectorAll(".space-y-4 > div.typography-meta"))) {
    note.setAttribute("data-testid", `${state.id}-${note.textContent === duplicateMessage ? "duplicate" : "scan-result"}`);
  }
}

function DialogTags() {
  const { t } = useI18n();
  const duplicateMessage = t("settings.skills.catalog.add.duplicateMessage");
  React.useLayoutEffect(() => {
    const tag = () => tagDialog(duplicateMessage);
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    tag();
    return () => observer.disconnect();
  }, [duplicateMessage]);
  return null;
}

export function AddCatalogDialogFixture() {
  const [open, setOpen] = React.useState(true);
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <DialogTags />
        <div dir={state.direction} style={ADD_CATALOG_FRAME}>
          <AddCatalogDialog open={open} onOpenChange={setOpen} catalogId={state.catalogId} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
