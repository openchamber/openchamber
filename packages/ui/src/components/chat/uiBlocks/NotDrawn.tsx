import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { MarkdownPresentationContext } from '../markdown/MarkdownPresentationContext';
import { localizedProblem } from './strayQuote';

export function NotDrawn({ source, errors, partial = false, unread = null }: { source: string; errors: string[]; partial?: boolean; unread?: string | null }) {
  const { t } = useI18n();
  const image = React.useContext(MarkdownPresentationContext)?.purpose === 'image';
  const [open, setOpen] = React.useState(image);
  const panelId = React.useId();
  const shown = unread ? [] : errors.map((error) => localizedProblem(error, t));
  const muted = partial || unread !== null;
  return (
    <div className="flex flex-col gap-1 typography-meta">
      <div className={muted ? 'text-muted-foreground' : 'text-[var(--status-error)]'}>{unread ?? t(partial ? 'chat.uiBlock.partial' : 'chat.uiBlock.invalid')}</div>
      {[...new Set(shown)].map((error) => <div key={error} className="text-muted-foreground">{error}</div>)}
      <button
        type="button"
        data-export-ignore
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-fit items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
      >
        <Icon name="arrow-right-s" className={cn('size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-90 rtl:-rotate-90')} />
        {t('chat.uiBlock.source')}
      </button>
      <pre id={panelId} hidden={!open} dir="ltr"><code>{source}</code></pre>
    </div>
  );
}
