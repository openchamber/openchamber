import { openSpaceApply, pickSpaceAction, useSpaceMenuActions } from "@/components/session/spaces/spaceActionsState";
import { formatDiskSize, useSpaceDiskBytes } from "@/lib/spaces/space-disk";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { formatPathForDisplay } from "@/lib/utils";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import { memo, select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { liveSpaceStatus } from "./space-live";
import type { DescribeSpaceFailure } from "./space-live";
import { SpaceRow } from "./space-row";
import type { SpaceRowProps } from "./space-row";

const openAccess = (spaceId: string) => useSpacesStore.getState().openAccessDialog(spaceId);
const openSheet = (spaceId: string) => useSpacesStore.getState().openActionsSheet(spaceId);

export function SpaceRowHost(props: Pick<SpaceRowProps, "entry" | "actions" | "showFolder" | "testID"> & {
  describe?: DescribeSpaceFailure;
  statusTestID?: string;
}) {
  const entry = memo((): SpaceEntry => props.entry, (left, right) => left === right || JSON.stringify(left) === JSON.stringify(right));
  const home = select(useDirectoryStore, (state) => state.homeDirectory);
  const menu = useHook(() => useSpaceMenuActions(entry().id));
  const bytes = useHook(() => useSpaceDiskBytes(entry().placeId, entry().id));
  const status = liveSpaceStatus({ entry, describe: () => props.describe, testID: () => props.statusTestID });
  const size = () => {
    const value = bytes();
    return value === null ? null : formatDiskSize(value);
  };
  return (
    <SpaceRow
      testID={props.testID}
      entry={entry()}
      actions={props.actions}
      showFolder={props.showFolder}
      diskSize={size()}
      spaceActions={menu()}
      spaceStatus={status()}
      openSpaceApply={openSpaceApply}
      openSpaceAccess={openAccess}
      pickSpaceAction={pickSpaceAction}
      openActionsSheet={openSheet}
      formatPathForDisplay={(path) => formatPathForDisplay(path, home())}
    />
  );
}
