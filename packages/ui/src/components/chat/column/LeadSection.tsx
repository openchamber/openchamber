import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const sections = {
  completed: { title: 'chat.todo.completed', icon: 'checkbox-circle' },
  decisions: { title: 'lead.decisions', icon: 'bookmark' },
  goal: { title: 'sessions.sidebar.sections.link.goal', icon: 'target' },
  sources: { title: 'lead.sources', icon: 'file' },
} as const;

export function LeadSection({ kind, count, more, children }: {
  kind: keyof typeof sections; count?: number; more?: boolean; children: () => React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const section = sections[kind];
  return (
    <section data-lead-section={kind}>
      <h3>
        <button type="button" data-lead-completed={kind === 'completed' ? '' : undefined}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="flex min-h-[2.55rem] w-full items-center gap-2 rounded-md px-2 text-start typography-meta text-foreground hover:bg-interactive-hover/50 pointer-coarse:min-h-11">
          <Icon name={section.icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="font-semibold">{t(section.title)}</span>
          {count !== undefined ? <bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{count.toLocaleString(locale)}{more ? '+' : null}</bdi> : null}
          <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className={cn('ms-auto size-4 shrink-0 text-muted-foreground', !expanded && 'rtl:rotate-180')} aria-hidden="true" />
        </button>
      </h3>
      {expanded ? <div className="pb-2">{children()}</div> : null}
    </section>
  );
}
