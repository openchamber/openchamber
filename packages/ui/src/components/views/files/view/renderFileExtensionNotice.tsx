import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { type useFileKinds } from './useFileKinds';
import { type useFileCanvas } from './useFileCanvas';
import { useI18n } from '@/lib/i18n';

const NOTICE_ROW = 'flex flex-shrink-0 items-center gap-2 border-b border-edge-muted bg-[var(--surface-muted)] px-3 py-1.5 typography-ui text-muted-foreground';

export function renderFileExtensionNotice({ fileCanvas, fileKinds, t }: {
  fileCanvas: Pick<ReturnType<typeof useFileCanvas>, 'openExcalidrawExtensionCard'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'hasUnknownEncoding' | 'suggestExcalidrawExtension'>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { openExcalidrawExtensionCard } = fileCanvas;
  const { hasUnknownEncoding, suggestExcalidrawExtension } = fileKinds;
  if (hasUnknownEncoding) {
    return (
      <div className={NOTICE_ROW}>
        <Icon name="information" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{t('filesView.editor.unknownEncoding')}</span>
      </div>
    );
  }
  return (
suggestExcalidrawExtension ? (
        <div className={NOTICE_ROW}>
          <Icon name="information" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t('filesView.excalidraw.installHint')}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="xs" variant="outline" onClick={openExcalidrawExtensionCard}>
                {t('filesView.excalidraw.installAction')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.files.excalidrawSettings')}</TooltipContent>
          </Tooltip>
        </div>
      ) : null
  );
}
