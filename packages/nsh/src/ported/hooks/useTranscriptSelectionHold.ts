import type { TextSelectionEndpoint } from "nsh";
import React from "react";

export type TranscriptSelectionHoldEngine = {
  hold(keys: readonly string[]): () => void;
  indexOfKey(key: string): number;
  readonly rows: readonly { readonly key: string }[];
};

export type TranscriptSelectionChange = {
  readonly text: string;
  readonly anchor?: TextSelectionEndpoint;
  readonly focus?: TextSelectionEndpoint;
};

const sameKeys = (a: readonly string[], b: readonly string[]) => a.join("\n") === b.join("\n");

export const useTranscriptSelectionHold = (
  engineRef: React.RefObject<TranscriptSelectionHoldEngine | null>,
  selection: TranscriptSelectionChange | null,
): void => {
  const held = React.useRef<readonly string[]>([]);
  const releaseHeld = React.useRef<(() => void) | undefined>(undefined);

  React.useEffect(() => () => {
    releaseHeld.current?.();
    releaseHeld.current = undefined;
    held.current = [];
  }, [engineRef]);

  React.useEffect(() => {
    const engine = engineRef.current;
    const hold = (keys: readonly string[]) => {
      if (sameKeys(held.current, keys)) return;
      held.current = keys;
      const previous = releaseHeld.current;
      releaseHeld.current = keys.length > 0 ? engine?.hold(keys) : undefined;
      previous?.();
    };
    if (!engine || !selection || selection.text.length === 0) {
      hold([]);
      return;
    }
    const anchorKey = selection.anchor?.key ?? null;
    const focusKey = selection.focus?.key ?? null;
    if (anchorKey === null && focusKey === null) return;
    const indexes = [...held.current, anchorKey, focusKey]
      .filter((key): key is string => key !== null)
      .map((key) => engine.indexOfKey(key))
      .filter((index) => index >= 0);
    if (indexes.length === 0) return;
    hold(engine.rows.slice(Math.min(...indexes), Math.max(...indexes) + 1).map((row) => row.key));
  }, [engineRef, selection]);
};
