import { z } from "zod";

import { getDesktopAppVersion } from "@/lib/desktopNative";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { AboutDialog } from "../../ui/about-dialog/about-dialog";

const text = z.string().trim().nullable().catch(null);
const systemInfo = z.object({ openchamberVersion: text }).catch({ openchamberVersion: null });
const openCodeInfo = z.object({ currentVersion: text }).catch({ currentVersion: null });

async function read<Schema extends z.ZodType>(path: string, schema: Schema): Promise<z.infer<Schema> | null> {
  const response = await runtimeFetch(path, { headers: { Accept: "application/json" } });
  return response.ok ? schema.parse(await response.json()) : null;
}

const serverVersion = async () => (await read("/api/system/info", systemInfo))?.openchamberVersion ?? null;
const openCodeVersion = async () => (await read("/api/opencode/upgrade-status", openCodeInfo))?.currentVersion ?? null;

export function AboutDialogHost() {
  const open = select(useUIStore, (state) => state.isAboutDialogOpen);
  return (
    <AboutDialog
      open={open()}
      onOpenChange={(next) => snapshot(useUIStore).setAboutDialogOpen(next)}
      serverVersion={serverVersion}
      desktopVersion={getDesktopAppVersion}
      openCodeVersion={openCodeVersion}
      strings={{
        chamberVersion: (version) => t("aboutDialog.openChamberVersionLabel", { version }),
        codeVersion: (version) => t("aboutDialog.openCodeVersionLabel", { version }),
        unknown: t("settings.openchamber.about.state.unknown"),
        copy: t("aboutDialog.actions.copyDiagnostics"),
        copied: t("aboutDialog.actions.diagnosticsCopied"),
        preparing: t("aboutDialog.actions.preparingDiagnostics"),
        description: t("aboutDialog.diagnosticsDescription"),
        footer: t("aboutDialog.footerNote"),
        logo: t("openChamberLogo.aria.logo"),
      }}
    />
  );
}
