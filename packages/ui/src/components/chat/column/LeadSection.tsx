import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { usePageValue } from '@/hooks/useLeadPages';

const sections = {
  decisions: { title: 'lead.decisions', icon: 'bookmark' },
  sources: { title: 'lead.sources', icon: 'file' },
} as const;

export function LeadDisclosure({ id, title, detail, strong, open = false, children }: {
  id: string; title: React.ReactNode; detail?: React.ReactNode; strong?: boolean; open?: boolean; children: React.ReactNode;
}) {
  const [expanded, toggle] = usePageValue(`detail:${id}`, open ? 1 : 0);
  return <div data-lead-disclosure={id}>
    <button type="button" aria-expanded={!!expanded} onClick={() => toggle(expanded ? 0 : 1)}
      className={cn('flex min-h-8 w-full min-w-0 items-start gap-1.5 rounded-md py-1.5 text-start typography-meta transition-colors pointer-coarse:min-h-11',
        strong ? 'text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover' : 'text-[var(--oc-text-intermediate)] hover:text-foreground focus-visible:text-foreground')}>
      <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        {title}
        {detail ? <span className="block typography-micro text-muted-foreground">{detail}</span> : null}
      </span>
    </button>
    {expanded ? <div className="ms-[1.375rem] space-y-2 pb-2">{children}</div> : null}
  </div>;
}

export function LeadSection({ kind, count, more, children }: {
  kind: keyof typeof sections; count?: number; more?: boolean; children: () => React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = usePageValue(kind);
  const section = sections[kind];
  return (
    <section data-lead-section={kind}>
      <h3>
        <button type="button" aria-expanded={!!expanded} onClick={() => setExpanded(expanded ? 0 : 1)}
          className="group/lead-section flex min-h-[2.55rem] w-full items-center gap-2 rounded-md px-2 text-start typography-meta text-[var(--oc-text-intermediate)] transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11">
          <Icon name={section.icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium">{t(section.title)}</span>
          {count !== undefined ? <bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{kind === 'sources' ? t('lead.shown', { count: count.toLocaleString(locale) }) : count.toLocaleString(locale)}{more ? '+' : null}</bdi> : null}
          <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className="ms-auto size-4 shrink-0 text-muted-foreground transition-colors group-hover/lead-section:text-foreground" />
        </button>
      </h3>
      {expanded ? <div className="pb-2">{children()}</div> : null}
    </section>
  );
}
