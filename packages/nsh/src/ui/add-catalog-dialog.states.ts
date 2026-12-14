import type { SkillCatalogConfig } from "@/lib/settings/parsers";

import type { CatalogIdentity } from "./add-catalog-dialog";

export type AddCatalogDialogState = {
  id: string;
  direction: "ltr" | "rtl";
  catalogId: string | null;
  identities: readonly CatalogIdentity[];
};

export const ADD_CATALOG_FRAME = { width: 800, height: 640 };

export const addCatalogExistingCatalogs: SkillCatalogConfig[] = [
  { id: "custom:team", label: "acme/skills", source: "https://github.com/acme/skills.git", subpath: "skills", gitIdentityId: "work-ssh" },
  { id: "custom:docs", label: "openchamber/docs-skills", source: "openchamber/docs-skills" },
];

export const addCatalogIdentities: CatalogIdentity[] = [
  { id: "work-ssh", name: "Work laptop key", transport: "ssh" },
  { id: "personal-github", name: "Personal account with a long display name for truncation", transport: "account", account: { provider: "github" } },
];

const EDIT: AddCatalogDialogState = { id: "catalog-edit", direction: "ltr", catalogId: "custom:team", identities: addCatalogIdentities };

export const addCatalogDialogStates: readonly AddCatalogDialogState[] = [
  { id: "catalog-add", direction: "ltr", catalogId: null, identities: [] },
  { id: "catalog-add-identities", direction: "ltr", catalogId: null, identities: addCatalogIdentities },
  EDIT,
  { id: "catalog-edit-rtl", direction: "rtl", catalogId: "custom:team", identities: addCatalogIdentities },
];

export const addCatalogStateOf = (id: string | null | undefined): AddCatalogDialogState => (
  addCatalogDialogStates.find((state) => state.id === id) ?? EDIT
);
