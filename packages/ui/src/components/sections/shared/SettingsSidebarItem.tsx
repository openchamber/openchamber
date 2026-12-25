import React from 'react';
import { cn } from '@/lib/utils';

interface SettingsSidebarItemProps {
  title: React.ReactNode;
  selected?: boolean;
  onSelect: () => void;
  icon?: React.ReactNode;
}

export const SettingsSidebarItem: React.FC<SettingsSidebarItemProps> = ({
  title,
  selected = false,
  onSelect,
  icon,
}) => {
  const rowClassName = cn(
    'group relative flex items-center rounded-md px-1.5 py-0.5 transition-all duration-200',
    selected
      ? 'oc-selected'
      : 'hover:bg-interactive-hover'
  );

  return (
    <div className={rowClassName}>
      <div className="flex min-w-0 flex-1 items-center">
        <button
          onClick={onSelect}
          className="flex min-w-0 flex-1 flex-col gap-0 rounded-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          tabIndex={0}
        >
          <div className="flex items-center gap-1.5">
            {icon}
            <span className="typography-ui-label font-normal truncate text-foreground">
              {title}
            </span>
          </div>
        </button>
      </div>
    </div>
  );
};
