import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Spinner } from '@/components/ui/spinner';
import { ActivityItem } from './composer/ui/SessionActivity';

interface ComposerStatusStripProps {
  kind?: 'agent' | 'setup' | 'create' | 'space' | 'machine';
  icon?: IconName;
  spin?: boolean;
  text: string;
}

export const ComposerStatusStrip: React.FC<ComposerStatusStripProps> = React.memo(({ kind = 'setup', icon, spin = false, text }) => {
  return (
    <ActivityItem kind={kind} icon={icon ?? 'user'} label={text} attention={kind === 'machine' ? text : undefined}
      color={kind === 'machine' ? 'var(--status-error)' : spin ? 'var(--status-info)' : undefined}>
    <div role="status" className="border-b border-edge">
      <div className="flex oc-composer-row items-center gap-2 ps-3 pe-3">
        {spin
          ? <Spinner className="size-3.5 text-muted-foreground" aria-hidden="true" />
          : icon && <Icon name={icon} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground">{text}</span>
      </div>
    </div>
    </ActivityItem>
  );
});

ComposerStatusStrip.displayName = 'ComposerStatusStrip';
