import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';

export const DisclosureSummary: React.FC<React.ComponentPropsWithoutRef<'summary'>> = ({ className, children, ...props }) => (
  <summary
    className={cn('flex cursor-pointer list-none items-start gap-1.5 [&::-webkit-details-marker]:hidden', className)}
    {...props}
  >
    <span className="flex h-[1lh] shrink-0 items-center">
      <Icon name="arrow-right-s" className="size-3.5 transition-transform [details[open]>summary>span>&]:rotate-90 rtl:[details[open]>summary>span>&]:-rotate-90" />
    </span>
    <span className="min-w-0 self-baseline">{children}</span>
  </summary>
);
