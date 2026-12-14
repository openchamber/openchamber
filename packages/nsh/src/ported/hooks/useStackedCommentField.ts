import { useState } from "react";

import type { InputHostProps } from "nsh";

export function commentSendRow(dictating: boolean, stacked: boolean): string {
  if (stacked) return dictating ? "row-start-3" : "row-start-2";
  return dictating ? "row-start-2" : "row-start-1";
}

export function useStackedCommentField(lineHeight: number, hasText: boolean) {
  const [stacked, setStacked] = useState(false);
  if (stacked && !hasText) setStacked(false);

  const onContentSizeChange: InputHostProps["onContentSizeChange"] = ({ size }) => {
    if (hasText && !stacked && Number.isFinite(lineHeight) && lineHeight > 0 && size.height > lineHeight * 1.5) {
      setStacked(true);
    }
  };

  return { stacked: stacked && hasText, onContentSizeChange };
}
