import React from "react";

export const MESSAGE_SELECT_UNIT_ATTRIBUTE = "data-message-select-unit";

export type MessageSelectionPress = { unitKey: string | null; shift: boolean };

export type MessageSelectionClickSource = {
  isSelecting: (sessionId: string) => boolean;
  toggle: (sessionId: string, unitKey: string) => void;
  selectRange: (sessionId: string, unitKey: string, orderedKeys: readonly string[]) => void;
  readLoadedUnitKeys: (directory: string, sessionId: string) => readonly string[] | null;
};

export const useMessageSelectionClicks = (
  sessionId: string | null | undefined,
  directory: string | null | undefined,
  source?: MessageSelectionClickSource,
) => {
  const selecting = Boolean(sessionId && source?.isSelecting(sessionId));
  const onClickCapture = React.useCallback(({ unitKey, shift }: MessageSelectionPress): boolean => {
    if (!sessionId || !unitKey || !source?.isSelecting(sessionId)) return false;
    if (!shift) source.toggle(sessionId, unitKey);
    else source.selectRange(sessionId, unitKey, directory ? source.readLoadedUnitKeys(directory, sessionId) ?? [] : []);
    return true;
  }, [directory, sessionId, source]);
  return { selecting, onClickCapture: selecting ? onClickCapture : undefined };
};
