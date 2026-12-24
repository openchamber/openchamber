import { addTranslations } from "nsh/i18n";

import { CATALOG_URLS } from "../src/lib/i18n/catalog.generated";

export async function loadEngineLocale(target: keyof typeof CATALOG_URLS): Promise<void> {
  const response = await fetch(CATALOG_URLS[target]);
  if (!response.ok) throw new Error(`the ${target} catalog did not load (${response.status})`);
  // SAFETY: CATALOG_URLS name the catalogs tools/i18n/codegen.mjs writes, each a flat object of key to text.
  addTranslations({ [target]: (await response.json()) as Record<string, string> });
}
