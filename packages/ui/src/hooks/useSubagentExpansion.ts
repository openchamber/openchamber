import React from 'react';
import { useUIStore } from '@/stores/useUIStore';

export function useSubagentExpansion(hasChildren: boolean) {
  const hadChildren = React.useRef(hasChildren);
  React.useEffect(() => {
    if (hasChildren && !hadChildren.current) useUIStore.getState().setWorkStatusSectionExpanded('subagents', true);
    hadChildren.current = hasChildren;
  }, [hasChildren]);
}
