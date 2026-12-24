import React from 'react';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { useUIStore } from '@/stores/useUIStore';

const loadCommandPalette = () => import('../ui/CommandPalette').then((m) => m.CommandPalette);
const loadFileContentSearchPalette = () => import('../ui/FileContentSearchPalette').then((m) => m.FileContentSearchPalette);

export const LayoutPalettes: React.FC = () => {
  const isCommandPaletteOpen = useUIStore((state) => state.isCommandPaletteOpen);
  const isFileContentSearchOpen = useUIStore((state) => state.isFileContentSearchOpen);
  const CommandPalette = useOnDemandComponent(isCommandPaletteOpen, loadCommandPalette, () => useUIStore.getState().setCommandPaletteOpen(false));
  const FileContentSearchPalette = useOnDemandComponent(isFileContentSearchOpen, loadFileContentSearchPalette, () => useUIStore.getState().setFileContentSearchOpen(false));
  return (
    <>
      {CommandPalette ? <CommandPalette /> : null}
      {FileContentSearchPalette ? <FileContentSearchPalette /> : null}
    </>
  );
};
