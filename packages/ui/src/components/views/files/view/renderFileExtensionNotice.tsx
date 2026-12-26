import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { type useFileKinds } from './useFileKinds';
import { type useFileCanvas } from './useFileCanvas';
import { useI18n } from '@/lib/i18n';

const NOTICE_ROW = 'shrink-0 rounded-none py-1.5';

export function renderFileExtensionNotice({ fileCanvas, fileKinds, t }: {
  fileCanvas: Pick<ReturnType<typeof useFileCanvas>, 'openExcalidrawExtensionCard'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'hasUnknownEncoding' | 'suggestExcalidrawExtension'>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { openExcalidrawExtensionCard } = fileCanvas;
  const { hasUnknownEncoding, suggestExcalidrawExtension } = fileKinds;
  if (hasUnknownEncoding) {
    return <Banner className={NOTICE_ROW}>{t('filesView.editor.unknownEncoding')}</Banner>;
  }
  return (
suggestExcalidrawExtension ? (
        <Banner
          className={NOTICE_ROW}
          action={(
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" size="xs" variant="outline" onClick={openExcalidrawExtensionCard}>
                  {t('filesView.excalidraw.installAction')}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.files.excalidrawSettings')}</TooltipContent>
            </Tooltip>
          )}
        >
          {t('filesView.excalidraw.installHint')}
        </Banner>
      ) : null
  );
}
