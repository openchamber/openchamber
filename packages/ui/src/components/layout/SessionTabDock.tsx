import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useLayoutAnimationMs } from '@/hooks/useLayoutAnimationMs';
import { useI18n } from '@/lib/i18n';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { NewSessionTabButton } from './SessionTabsStrip';

const modeKey = 'openchamber.web.tabs.split';
const tabSplitHeightKey = 'openchamber.web.tabs.height';
const WORKSPACE_RESERVE_PX = 320;

export function SessionTabDock({ compact, setHost }: { compact: boolean; setHost: React.RefCallback<HTMLDivElement> }) {
  const { t } = useI18n();
  const [folded, setFolded] = React.useState(() => getSafeStorage().getItem(modeKey) === 'folded');
  const [height, setHeight] = React.useState(() => Number(getSafeStorage().getItem(tabSplitHeightKey)));
  const mode = folded ? 'folded' : 'split';
  const toggle = () => {
    getSafeStorage().setItem(modeKey, folded ? 'split' : 'folded');
    setFolded(!folded);
  };
  const label = t(folded ? 'header.sessionTabs.expand' : 'header.sessionTabs.collapse');
  const animate = useLayoutAnimationMs() > 0;
  const sectionId = React.useId();
  const limit = `min(${height ? `${Math.max(72, height)}px` : '36%'}, max(72px, 100% - ${WORKSPACE_RESERVE_PX}px))`;
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const drag = React.useRef<{ y: number; height: number } | null>(null);
  const resize = (value: number, save: boolean) => {
    const available = hostRef.current?.parentElement?.clientHeight ?? 0;
    const next = Math.round(Math.max(72, Math.min(value, available - WORKSPACE_RESERVE_PX)));
    setHeight(next);
    if (save) getSafeStorage().setItem(tabSplitHeightKey, String(next));
  };
  const register = React.useCallback((node: HTMLDivElement | null) => {
    hostRef.current = node;
    setHost(node);
  }, [setHost]);
  return (
    <>
      <div data-rail-add={compact ? '' : undefined} data-tabs-heading={compact ? undefined : ''}
        className="flex h-8 shrink-0 select-none items-center gap-1 px-2 text-muted-foreground">
        {!compact && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start gap-2 px-1.5" aria-label={label}
              aria-expanded={!folded} aria-controls={sectionId} onClick={toggle}>
              <Icon name={folded ? 'arrow-right-s' : 'arrow-down-s'} className="size-4 shrink-0" />
              <span className="typography-ui-label oc-group-label truncate">{t('header.sessionTabs.open')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{label}</TooltipContent>
        </Tooltip>
        )}
        <NewSessionTabButton rail={compact} />
      </div>
      <div ref={register} id={sectionId} data-rail-tabs={compact ? '' : undefined} data-tabs-section={compact ? undefined : mode}
        data-tab-motion={!compact && animate || undefined}
        className={`flex min-h-0 flex-col px-1 ${compact ? 'flex-1' : 'shrink-0 overflow-clip'}`}
        style={compact ? undefined : { height: `min(var(--oc-tab-list-height), ${limit})`, maxHeight: limit }} />
      {compact ? null : folded ? <div className="mx-2 h-2 shrink-0" /> : (
        <div role="separator" aria-orientation="horizontal" aria-label={t('header.sessionTabs.open')} tabIndex={0}
          className="relative mx-2 h-2 shrink-0 cursor-row-resize touch-none after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-border hover:after:bg-primary focus-visible:after:bg-primary"
          onPointerDown={(event) => {
            if (event.button !== 0 || !hostRef.current) return;
            hostRef.current.setAttribute('data-tab-resizing', '');
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { y: event.clientY, height: hostRef.current.clientHeight };
          }}
          onPointerMove={(event) => {
            if (drag.current) resize(drag.current.height + event.clientY - drag.current.y, false);
          }}
          onLostPointerCapture={() => {
            if (drag.current && hostRef.current) resize(hostRef.current.clientHeight, true);
            hostRef.current?.removeAttribute('data-tab-resizing');
            drag.current = null;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            resize((hostRef.current?.clientHeight ?? 0) + (event.key === 'ArrowUp' ? -32 : 32), true);
          }} />
      )}
    </>
  );
}
