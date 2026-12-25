import { useI18n } from '@/lib/i18n';

export function CommandPaletteFooter() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-4 border-t border-border px-3 py-1.5 typography-micro text-muted-foreground" aria-hidden="true">
      <span><kbd className="font-sans">↑↓</kbd> {t('commandPalette.footer.navigate')}</span>
      <span><kbd className="font-sans">↵</kbd> {t('commandPalette.footer.open')}</span>
      <span><kbd className="font-sans">esc</kbd> {t('commandPalette.footer.close')}</span>
    </div>
  );
}
