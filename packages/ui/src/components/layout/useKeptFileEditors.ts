import React from 'react';

import { getRuntimeKey } from '@/lib/runtime-switch';
import { markLiveEditor, showFolderEditor, type FileEditorSlot } from './keptFileEditors';

export const useKeptFileEditors = (directoryKey: string, panelDirectory: string, contentDirectory: string) => {
  const [stored, setSlots] = React.useState<readonly FileEditorSlot[]>([]);
  const slots = showFolderEditor(stored, { runtimeKey: getRuntimeKey(), directoryKey, place: { panelDirectory, contentDirectory } });
  if (slots !== stored) setSlots(slots);
  const onLiveEditorChange = React.useCallback((id: number, live: boolean) => {
    setSlots((current) => markLiveEditor(current, id, live));
  }, []);
  return { shownSlot: slots[0], keptSlots: slots.slice(1), onLiveEditorChange };
};
