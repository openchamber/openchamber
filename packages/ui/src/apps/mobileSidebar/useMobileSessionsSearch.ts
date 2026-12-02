import React from 'react';
import { clearSidebarFocus, useSidebarSectionsUiStore } from '@/components/session/sidebar/sections/sectionActions';
import type { SearchScope } from '@/lib/search/omniQuery';

export const useMobileSessionsSearch = (stopEditingOrder: () => void) => {
  const [searchText, setSearchTextState] = React.useState('');
  const [searchScope, setSearchScope] = React.useState<SearchScope>('everything');
  const [searchOpen, setSearchOpen] = React.useState(false);
  const focus = useSidebarSectionsUiStore((state) => state.focus);
  const [shownFocus, setShownFocus] = React.useState(focus);
  if (focus !== shownFocus) {
    setShownFocus(focus);
    if (focus) {
      setSearchTextState('');
      setSearchScope('everything');
      setSearchOpen(false);
      stopEditingOrder();
    }
  }
  const setSearchText = React.useCallback((text: string) => {
    setSearchTextState(text);
    if (text === '') setSearchScope('everything');
    else clearSidebarFocus();
  }, []);
  const clearSearchText = React.useCallback(() => setSearchText(''), [setSearchText]);
  return { searchText, setSearchText, clearSearchText, searchScope, setSearchScope, searchOpen, setSearchOpen };
};
