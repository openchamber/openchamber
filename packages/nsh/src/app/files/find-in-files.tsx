import { useChatSessionSelection } from "@/components/chat/chatColumnSession";
import { openFileContentSearchMatch } from "@/components/views/files/openFileContentSearchMatch";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useDeviceInfo } from "@/lib/device";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { FileContentSearchPalette } from "../../ui/file-content-search/file-content-search";
import type { FileContentSearchPaletteProps } from "../../ui/file-content-search/file-content-search";

const search: NonNullable<FileContentSearchPaletteProps["search"]> = async (query, options) => {
  const searchContents = getRegisteredRuntimeAPIs()?.files.searchContents;
  return searchContents ? searchContents({ query, ...options }) : { status: "unavailable" };
};

const openMatch: FileContentSearchPaletteProps["open"] = async (match, { directory, signal }) => {
  const files = getRegisteredRuntimeAPIs()?.files;
  if (!files) return false;
  return openFileContentSearchMatch({
    files,
    directory,
    match,
    preview: true,
    openContextFileAtLine: snapshot(useUIStore).openContextFileAtLine,
    isStillInScope: () => !signal.aborted,
  });
};

export function FindInFilesHost() {
  const open = select(useUIStore, (state) => state.isFileContentSearchOpen);
  const scope = useHook(() => {
    const { sessionId } = useChatSessionSelection();
    const hasActiveProject = useProjectsStore((state) => Boolean(state.getActiveProject()));
    const effectiveDirectory = useEffectiveDirectory() ?? "";
    return { directory: sessionId || hasActiveProject ? effectiveDirectory : "", mobile: useDeviceInfo().isMobile };
  });
  return (
    <FileContentSearchPalette
      visible={open()}
      onOpenChange={(next) => snapshot(useUIStore).setFileContentSearchOpen(next)}
      directory={scope().directory}
      search={getRegisteredRuntimeAPIs()?.files.searchContents ? search : undefined}
      open={openMatch}
      mobile={scope().mobile}
    />
  );
}
