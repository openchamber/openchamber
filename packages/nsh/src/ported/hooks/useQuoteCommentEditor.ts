import { useEffect, useEffectEvent, useId, useState } from "react";
import type { InputRef, Size } from "nsh";
import { scaled } from "../../ui/root-size";

const LINE_HEIGHT = 20;
const VERTICAL_PADDING = 12;
const MAX_FIELD_HEIGHT = 120;

type QuoteCommentEditorOptions = {
  fieldKey?: string;
  dictating?: boolean;
  discardFieldDictations?: (fieldKey: string) => void;
};

export function useQuoteCommentEditor(
  comment: string,
  editing: boolean,
  inputRef: { current: Pick<InputRef, "focus" | "setSelection"> | null },
  options: QuoteCommentEditorOptions = {},
) {
  const id = useId();
  const fieldKey = options.fieldKey ?? `chat-quote-comment:${id}`;
  const [draft, setDraft] = useState(comment);
  const [contentHeight, setContentHeight] = useState(LINE_HEIGHT);
  const [stacked, setStacked] = useState(false);
  const hasText = editing && Boolean(draft);
  if (!hasText && stacked) setStacked(false);

  const beginEdit = useEffectEvent(() => {
    setDraft(comment);
    return comment;
  });
  const discard = useEffectEvent((key: string) => options.discardFieldDictations?.(key));

  useEffect(() => {
    if (!editing) {
      setContentHeight(LINE_HEIGHT);
      return;
    }
    const start = beginEdit();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const input = inputRef.current;
      input?.focus();
      input?.setSelection(start.length);
    });
    return () => {
      active = false;
      discard(fieldKey);
    };
  }, [editing, fieldKey, inputRef]);

  const onContentSizeChange = ({ size }: { size: Size }) => {
    if (!editing) return;
    setContentHeight(Math.max(LINE_HEIGHT, Math.ceil(size.height)));
    if (hasText && size.height > scaled(LINE_HEIGHT) * 1.5) setStacked(true);
  };

  return {
    draft,
    setDraft,
    fieldKey,
    dictating: options.dictating ?? false,
    stacked: hasText && stacked,
    height: Math.min(contentHeight + scaled(VERTICAL_PADDING), MAX_FIELD_HEIGHT),
    onContentSizeChange,
  };
}
