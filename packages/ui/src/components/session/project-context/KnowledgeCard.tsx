import React from 'react';

import { cn } from '@/lib/utils';
import { KnowledgeRowContextMenu, type KnowledgeMenuItem } from './KnowledgeActions';

export const KnowledgeCard: React.FC<{
  entryId: string;
  selected: boolean;
  onOpen: () => void;
  label: string;
  header: React.ReactNode;
  children: React.ReactNode;
  actions: React.ReactNode;
  menuItems: KnowledgeMenuItem[];
  footer: React.ReactNode;
}> = ({ entryId, selected, onOpen, label, header, children, actions, menuItems, footer }) => {
  const card = (
    <li
      data-knowledge-entry-id={entryId}
      className={cn(
        'group/knowledge flex cursor-pointer flex-col gap-1 rounded-lg px-2.5 py-2 transition-colors oc-control-focus outline-none',
        selected ? 'bg-interactive-selection/40' : 'oc-tile oc-tile-hover focus-visible:bg-interactive-hover',
      )}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={label}
    />
  );
  const content = (
    <>
      <div className="flex min-h-6 min-w-0 items-start gap-2">
        <div className="flex min-h-6 min-w-0 flex-1 items-center gap-1.5">{header}</div>

        <div
          className="-me-1 flex flex-shrink-0 items-center gap-0.5"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {actions}
        </div>
      </div>

      {children}

      <div className="min-w-0">{footer}</div>
    </>
  );
  return <KnowledgeRowContextMenu items={menuItems} render={card}>{content}</KnowledgeRowContextMenu>;
};
