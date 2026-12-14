import React from 'react';
import type { ScrollRef, ViewRef } from 'nsh';

// What the hook needs of a row: an NSH view ref has it.
export type AutocompleteItemTarget = Pick<ViewRef, 'reveal'>;

export function useAutocompleteSelectionScroll(
  selectedIndex: number,
  itemRefs: React.RefObject<(AutocompleteItemTarget | null)[]>,
) {
  const listRef = React.useRef<ScrollRef | null>(null);
  const [keyboardRequest, onKeyboardNavigate] = React.useReducer((value: number) => value + 1, 0);

  React.useLayoutEffect(() => {
    // scrollIntoView({ block: 'nearest' }) moves the list only as far as it must, on both axes,
    // and jumps; NSH's reveal animates unless told not to.
    itemRefs.current[selectedIndex]?.reveal({ vertical: 'nearest', horizontal: 'nearest', animated: false });
  }, [selectedIndex, keyboardRequest, itemRefs]);

  return { listRef, onKeyboardNavigate };
}
