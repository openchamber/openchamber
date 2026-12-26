import React from 'react';
import { toast } from 'sonner';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { importVSCodeTheme } from '@/lib/theme/vscode/import';
import { MAX_THEME_IMPORT_BYTES, ThemeImportError, type ThemeImportErrorCode } from '@/lib/theme/importErrors';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { isThemePackageFile } from '@/lib/theme/themePackage';
import { ThemeCatalogDialog } from './ThemeCatalogDialog';
import type { ThemePackageInstaller } from './useThemePackageInstaller';

const definitionErrorKey = (code: ThemeImportErrorCode) => {
  switch (code) {
    case 'invalid': case 'include': case 'size': case 'background': case 'connection': case 'unsupported': case 'conflict':
      return `settings.themeImport.error.${code}` as const;
    default:
      return 'settings.themeImport.error.save';
  }
};

export function ThemeImportButton({ installer }: { installer: ThemePackageInstaller }) {
  const { t } = useI18n();
  const { importTheme, customThemesLoading } = useThemeSystem();
  const apis = useRuntimeAPIs();
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const runtimeGenerationRef = React.useRef(0);
  const pickerRuntimeRef = React.useRef<{ key: string; generation: number } | null>(null);
  const [importing, setImporting] = React.useState(false);
  const busy = importing || installer.busy;
  const setBusy = setImporting;
  React.useEffect(() => subscribeRuntimeEndpointChanged(() => { runtimeGenerationRef.current += 1; setOpen(false); }), []);

  const importFile = async (file: Blob & { name: string } | { name: string; size: number; text: () => Promise<string> }, scope: { key: string; generation: number }) => {
    if (isThemePackageFile(file.name)) {
      if (!(file instanceof Blob)) return;
      if (scope.key !== getRuntimeKey() || scope.generation !== runtimeGenerationRef.current) return;
      if (await installer.install(file)) setOpen(false);
      return;
    }
    setBusy(true);
    try {
      if (file.size > MAX_THEME_IMPORT_BYTES) throw new ThemeImportError('size');
      const text = await file.text();
      if (scope.key !== getRuntimeKey() || scope.generation !== runtimeGenerationRef.current) throw new ThemeImportError('connection');
      const theme = await importTheme(importVSCodeTheme(text, file.name));
      toast.success(t('settings.themeImport.success', { name: theme.metadata.name }));
      setOpen(false);
    } catch (error) {
      toast.error(t(definitionErrorKey(error instanceof ThemeImportError ? error.code : 'invalid')));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    if (busy) return;
    const scope = { key: getRuntimeKey(), generation: runtimeGenerationRef.current };
    pickerRuntimeRef.current = scope;
    if (!apis.themeFiles) { inputRef.current?.click(); return; }
    setBusy(true);
    try {
      const result = await apis.themeFiles.pick();
      if (result?.status === 'picked') {
        if (result.file) {
          const file = result.file;
          if (isThemePackageFile(file.name) && !file.bytes) {
            toast.error(t('settings.themePackage.error.size'));
            return;
          }
          await importFile(file.bytes ? new File([file.bytes.slice()], file.name) : { name: file.name, size: file.size, text: async () => file.text ?? '' }, scope);
        }
        return;
      }
      inputRef.current?.click();
    } catch { toast.error(t('settings.themeImport.error.invalid')); }
    finally { setBusy(false); }
  };

  const handleFile: React.ChangeEventHandler<HTMLInputElement> = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file && !busy && pickerRuntimeRef.current) await importFile(file, pickerRuntimeRef.current);
  };

  return (
    <div className="flex items-center gap-2" data-settings-item="appearance.import-theme">
      <Button
        variant="outline"
        size="sm"
        disabled={busy || customThemesLoading}
        onClick={() => setOpen(true)}
        aria-busy={busy}
        aria-label={t(busy ? 'settings.themeImport.busy' : 'settings.themeImport.action')}
        className="w-7 px-0 @xl:w-auto @xl:px-2"
      >
        <ButtonFeedback state={busy ? 'pending' : null}>
          <Icon name="search" className="size-3.5" />
          <span className="hidden @xl:inline">{t('settings.themeImport.action')}</span>
        </ButtonFeedback>
      </Button>
      <input ref={inputRef} type="file" accept=".json,.jsonc,.octheme" className="hidden" aria-label={t('settings.themeImport.chooseFile')} onChange={handleFile} />
      {open && <ThemeCatalogDialog pickFile={() => void pickFile()} fileBusy={busy} onClose={close} />}
    </div>
  );
}
