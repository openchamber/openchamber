import React from 'react';

import { cn } from '@/lib/utils';
import { SimpleMarkdownRenderer } from './MarkdownRenderer';

interface FormMarkdownProps {
  content: string;
  size: 'meta' | 'micro';
  className?: string;
  directory?: string | null;
}

export function FormMarkdown({ content, size, className, directory }: FormMarkdownProps) {
  const classes = cn('form-markdown', size === 'meta' ? 'typography-meta' : 'typography-micro', className);

  if (directory === null) return <div className={cn(classes, 'whitespace-pre-wrap')}>{content}</div>;

  return (
    <SimpleMarkdownRenderer
      singleTilde={false}
      content={content}
      directory={directory}
      variant="tool"
      className={classes}
      fallbackContent={<div className={cn(classes, 'whitespace-pre-wrap')}>{content}</div>}
    />
  );
}
