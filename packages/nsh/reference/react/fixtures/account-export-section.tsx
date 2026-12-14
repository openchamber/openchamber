import { useEffect, useLayoutEffect, useState } from "react";

import { AccountExportSection } from "@/components/sections/account/storage/AccountExportSection";
import { Toaster } from "@/components/ui/sonner";
import { accountStorageBackend, StorageRequestError } from "@/lib/account/storage";
import type { AccountStorageBackend } from "@/lib/account/storage";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import {
  accountExportFixtureContents,
  accountExportFixtureFilename,
  accountExportFixtureLocale,
  accountExportSectionStates,
} from "../../../src/ui/account-export-section.states";
import type { AccountExportSectionState } from "../../../src/ui/account-export-section.states";

function frameBackend(backend: AccountStorageBackend, { outcome }: AccountExportSectionState): AccountStorageBackend {
  return {
    ...backend,
    exportArchive: async () => {
      if (outcome === "pending") return new Promise(() => {});
      if (outcome === "sync_off") throw new StorageRequestError("sync_off", "");
      if (outcome === "failed") throw new Error("Export failed");
      return { filename: accountExportFixtureFilename, blob: new Blob([accountExportFixtureContents]) };
    },
  };
}

function tagFixture(root: HTMLElement) {
  for (const { id } of accountExportSectionStates.flat()) {
    const body = root.querySelector(`[data-testid="${id}"] section`);
    body?.querySelector("p")?.setAttribute("data-testid", `${id}-description`);
    body?.querySelector("button")?.setAttribute("data-testid", `${id}-action`);
    body?.querySelector('[role="button"]')?.setAttribute("data-testid", `${id}-secrets-row`);
    const box = body?.querySelector('[role="checkbox"]');
    box?.setAttribute("data-testid", `${id}-secrets-box`);
    const mark = box?.querySelector("svg");
    if (box?.getAttribute("aria-checked") === "true") mark?.setAttribute("data-testid", `${id}-secrets-box-mark`);
    else mark?.removeAttribute("data-testid");
  }
  for (const [index, toast] of Array.from(root.querySelectorAll("[data-sonner-toast]")).entries()) {
    const id = `toast-${index + 1}`;
    toast.setAttribute("data-testid", id);
    toast.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
    toast.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
    toast.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
    toast.querySelector("[data-button]")?.setAttribute("data-testid", `${id}-action`);
  }
}

export function AccountExportSectionFixture() {
  const [backend, setBackend] = useState<AccountStorageBackend>();
  const locale = useI18nStore((state) => state.locale);

  useEffect(() => {
    void accountStorageBackend().then(setBackend);
    void useI18nStore.getState().setLocale(accountExportFixtureLocale);
  }, []);

  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const observer = new MutationObserver(() => tagFixture(root));
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked"] });
    tagFixture(root);
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16, width: "100vw", minHeight: "100vh" }}>
        {backend && locale === accountExportFixtureLocale ? accountExportSectionStates.map((row) => (
          <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            {row.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={state.id} style={{ width: state.width }}>
                <AccountExportSection backend={frameBackend(backend, state)} secretsAllowed={state.secretsAllowed} />
              </div>
            ))}
          </div>
        )) : null}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
