import React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { ThemeImportError, type ThemeImportErrorCode } from '@/lib/theme/importErrors';
import { useThemeInstallRequestStore } from '@/lib/theme/themeInstallRequest';
import { themeSchema } from '@/lib/theme/definition';
import { inspectThemePackage } from '@/lib/theme/themePackage';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const errorKey = (code: ThemeImportErrorCode) => {
  switch (code) {
    case 'invalid': return 'settings.themePackage.error.invalid';
    case 'size': return 'settings.themePackage.error.size';
    case 'source': return 'settings.themePackage.error.source';
    case 'download': return 'settings.themePackage.error.download';
    case 'locked': return 'settings.themePackage.replace.descriptionLocked';
    case 'changed': return 'settings.themePackage.error.changed';
    case 'connection': return 'settings.themeImport.error.connection';
    case 'unsupported': return 'settings.themeImport.error.unsupported';
    default: return 'settings.themePackage.error.save';
  }
};

const linkHost = (url: string): string | null => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

export function useThemePackageInstaller() {
  const { t } = useI18n();
  const { importTheme } = useThemeSystem();
  const { confirm, dialog } = useConfirmDialog();
  const [busy, setBusy] = React.useState(false);

  const runInstall = React.useCallback(async (source: Blob | { url: string }): Promise<boolean> => {
    setBusy(true);
    try {
      const isCurrent = captureRuntimeInstance();
      const preview = await inspectThemePackage(source);
      if (!themeSchema.safeParse(preview.theme).success) throw new ThemeImportError('invalid');
      const { conflict } = preview;
      if (conflict?.locked) throw new ThemeImportError('locked', conflict.name);
      if (conflict) {
        const confirmed = await confirm({
          title: t('settings.themePackage.replace.title', { name: conflict.name }),
          message: t('settings.themePackage.replace.description'),
          action: t('settings.themePackage.replace.action'),
          destructive: true,
        });
        if (!confirmed) return false;
      }
      if (!isCurrent()) throw new ThemeImportError('connection');
      const theme = await importTheme({ package: source, digest: preview.digest, replace: conflict ? { id: conflict.id, revision: conflict.revision } : null });
      toast.success(t('settings.themePackage.success', { name: theme.metadata.name }));
      return true;
    } catch (error) {
      toast.error(t(errorKey(error instanceof ThemeImportError ? error.code : 'save')));
      return false;
    } finally {
      setBusy(false);
    }
  }, [confirm, importTheme, t]);

  const chain = React.useRef<Promise<unknown>>(Promise.resolve());
  const install = React.useCallback((source: Blob | { url: string }): Promise<boolean> => {
    const run = chain.current.then(() => runInstall(source), () => runInstall(source));
    chain.current = run.catch(() => {});
    return run;
  }, [runInstall]);

  const pendingLink = useThemeInstallRequestStore((state) => state.requests[0] ?? null);
  const settleLink = (accepted: boolean) => {
    const url = useThemeInstallRequestStore.getState().take();
    if (accepted && url) void install({ url });
  };
  const linkDialog = (
    <Dialog open={pendingLink !== null} onOpenChange={(open) => { if (!open) settleLink(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('settings.themePackage.link.title', { host: pendingLink ? linkHost(pendingLink.url) ?? pendingLink.url : '' })}</DialogTitle>
          <DialogDescription>{t('settings.themePackage.link.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" autoFocus onClick={() => settleLink(false)}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" onClick={() => settleLink(true)}>{t('settings.themePackage.link.action')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { install, busy, dialog: <>{dialog}{linkDialog}</> };
}

export type ThemePackageInstaller = ReturnType<typeof useThemePackageInstaller>;
