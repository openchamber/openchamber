import { cleanup, signal } from "nsh";
import { z } from "zod";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { themeSchema } from "@/lib/theme/definition";
import type { ThemePackageSource } from "@/lib/theme/themePackage";

import { direction, t } from "../lib/i18n";
import { hasUnsupportedThemeLook } from "../state/theme-look";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { plainToast as toast } from "./toast";

type PackageInput = ThemePackageSource["package"];
type PendingLink = { url: string };

type PackagePreview = {
  theme: unknown;
  digest: string;
  conflict: { id: string; name: string; locked: boolean; revision: string } | null;
};

type InstallerOptions = {
  inspectThemePackage?: (source: PackageInput, signal?: AbortSignal) => Promise<PackagePreview>;
  importTheme?: (source: ThemePackageSource) => Promise<{ metadata: { name: string } }>;
  pendingLink?: PendingLink | null;
  takePendingLink?: () => string | null;
};

const adapterError = z.object({ code: z.string() });

function errorKey(code?: string) {
  switch (code) {
    case "invalid": return "settings.themePackage.error.invalid";
    case "size": return "settings.themePackage.error.size";
    case "source": return "settings.themePackage.error.source";
    case "download": return "settings.themePackage.error.download";
    case "locked": return "settings.themePackage.replace.descriptionLocked";
    case "changed": return "settings.themePackage.error.changed";
    case "connection": return "settings.themeImport.error.connection";
    case "unsupported": return "settings.themeImport.error.unsupported";
    default: return "settings.themePackage.error.save";
  }
}

function fail(code?: string): false {
  toast.error(t(errorKey(code)));
  return false;
}

function linkHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function useThemePackageInstaller(options: InstallerOptions = {}) {
  const { confirm, dialog } = useConfirmDialog({ get cancel() { return t("dialog.common.actions.cancel"); } }, "use-theme-package-installer-replace");
  const busy = signal(false);
  let chain = Promise.resolve(false);
  let disposed = false;
  let runtime = new AbortController();
  const unsubscribe = subscribeRuntimeEndpointChanged(() => {
    runtime.abort();
    runtime = new AbortController();
  });
  cleanup(() => {
    disposed = true;
    runtime.abort();
    unsubscribe();
  });

  const runInstall = async (source: PackageInput, scope: AbortSignal): Promise<boolean> => {
    if (disposed) return false;
    if (scope.aborted) return fail("connection");
    busy.set(true);
    try {
      const { inspectThemePackage, importTheme } = options;
      if (!inspectThemePackage || !importTheme) return fail("save");
      const preview = await inspectThemePackage(source, scope);
      if (disposed) return false;
      if (scope.aborted) return fail("connection");
      const inspected = themeSchema.safeParse(preview.theme);
      if (!inspected.success) return fail("invalid");
      const { conflict } = preview;
      if (conflict?.locked) return fail("locked");
      if (conflict && !await confirm({
        title: t("settings.themePackage.replace.title", { name: conflict.name }),
        message: t("settings.themePackage.replace.description"),
        action: t("settings.themePackage.replace.action"),
        destructive: true,
      })) return false;
      if (disposed) return false;
      if (scope.aborted) return fail("connection");
      const theme = await importTheme({
        package: source,
        digest: preview.digest,
        replace: conflict ? { id: conflict.id, revision: conflict.revision } : null,
      });
      if (disposed || scope.aborted) return false;
      toast.success(t("settings.themePackage.success", { name: theme.metadata.name }), {
        description: hasUnsupportedThemeLook(inspected.data) ? t("settings.themePackage.nshLookLimit") : undefined,
      });
      return true;
    } catch (error) {
      if (disposed) return false;
      if (scope.aborted) return fail("connection");
      const failure = error instanceof Error ? adapterError.safeParse(error) : null;
      return fail(failure?.data?.code);
    } finally {
      busy.set(false);
    }
  };

  const install = (source: PackageInput): Promise<boolean> => {
    const scope = runtime.signal;
    const run = chain.then(() => runInstall(source, scope), () => runInstall(source, scope));
    chain = run;
    return run;
  };

  const settleLink = (link: PendingLink, accepted: boolean) => {
    if (options.pendingLink !== link) return;
    const url = options.takePendingLink?.();
    if (accepted && url) void install({ url });
  };
  const pendingLinks = () => {
    const link = options.pendingLink;
    return link ? [link] : [];
  };
  const linkDialog = (
    <Each of={pendingLinks()}>
      {(link) => (
        <Dialog open onOpenChange={(open) => { if (!open) settleLink(link(), false); }}>
          <DialogContent
            testID="use-theme-package-installer-link-popup"
            backdropTestID="use-theme-package-installer-link-backdrop"
            class="max-w-md"
            layerStyle={{ direction: direction() }}
          >
            <DialogHeader testID="use-theme-package-installer-link-header">
              <DialogTitle testID="use-theme-package-installer-link-title">
                {t("settings.themePackage.link.title", { host: linkHost(link().url) })}
              </DialogTitle>
              <DialogDescription testID="use-theme-package-installer-link-message">{t("settings.themePackage.link.description")}</DialogDescription>
            </DialogHeader>
            <DialogFooter testID="use-theme-package-installer-link-footer">
              <Button
                testID="use-theme-package-installer-link-decline"
                size="sm"
                autoFocus
                variant="outline"
                label={t("dialog.common.actions.cancel")}
                onPress={() => settleLink(link(), false)}
              />
              <Button
                testID="use-theme-package-installer-link-action"
                size="sm"
                label={t("settings.themePackage.link.action")}
                onPress={() => settleLink(link(), true)}
              />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Each>
  );

  return { install, get busy() { return busy(); }, dialog: <>{dialog}{linkDialog}</> };
}

export type ThemePackageInstaller = ReturnType<typeof useThemePackageInstaller>;
