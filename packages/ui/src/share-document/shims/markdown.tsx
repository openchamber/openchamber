import React from 'react';
import { defaultComponents, Streamdown, type ExtraProps } from 'streamdown';
import { useTableCellContent } from '@/components/chat/markdown/TableCellContent';

import { remarkPluginsWithoutSingleTilde } from '@/components/chat/markdown/streamdownGfm';
import { cn } from '@/lib/utils';

function TableCell({ node, children, ...props }: React.ComponentProps<'td'> & ExtraProps) {
  const Cell = defaultComponents.td;
  return <Cell node={node} {...props}>{useTableCellContent(node, children)}</Cell>;
}

export function MarkdownContent({ content, className }: { content: string; className?: string }) {
  return (
    <div data-markdown-content="" className={cn('markdown-content break-words w-full min-w-0 leading-relaxed', className)}>
      <Streamdown mode="static" components={{ td: TableCell }} remarkPlugins={remarkPluginsWithoutSingleTilde} controls={false} linkSafety={{ enabled: false }} className="min-w-0 space-y-0">
        {content}
      </Streamdown>
    </div>
  );
}
