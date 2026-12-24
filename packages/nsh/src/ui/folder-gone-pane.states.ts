import type { FolderGonePaneProps } from "./folder-gone-pane";

type FolderGonePaneState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<FolderGonePaneProps, "testID">;
};

export const folderGonePaneFrameHeight = 260;

export const folderGonePaneRows: readonly (readonly FolderGonePaneState[])[] = [
  [
    { id: "folder-gone-pane-base", width: 496, direction: "ltr", props: { directory: "/workspace/archive", directoryName: "archive" } },
    {
      id: "folder-gone-pane-machine",
      width: 496,
      direction: "ltr",
      props: { directory: "/nodes/123456789abc/workspace/reports", directoryName: "reports", nodeId: "123456789abc", machineName: "Build Mac" },
    },
  ],
  [
    {
      id: "folder-gone-pane-missing-machine",
      width: 496,
      direction: "ltr",
      props: { directory: "/nodes/123456789abd/workspace/backups", directoryName: "backups", nodeId: "123456789abd" },
    },
    {
      id: "folder-gone-pane-empty-machine-name",
      width: 496,
      direction: "ltr",
      props: { directory: "/nodes/123456789abe/workspace/notes", directoryName: "notes", nodeId: "123456789abe", machineName: "" },
    },
  ],
  [
    { id: "folder-gone-pane-empty-directory", width: 496, direction: "ltr", props: { directory: "" } },
    { id: "folder-gone-pane-root", width: 496, direction: "ltr", props: { directory: "/" } },
  ],
  [
    {
      id: "folder-gone-pane-narrow-long",
      width: 240,
      direction: "ltr",
      props: {
        directory: "/workspace/Матеріали для підготовки щорічного звіту про роботу команди",
        directoryName: "Матеріали для підготовки щорічного звіту про роботу команди",
      },
    },
    {
      id: "folder-gone-pane-rtl",
      width: 496,
      direction: "rtl",
      props: { directory: "/workspace/أرشيف", directoryName: "أرشيف" },
    },
  ],
];

export const folderGonePaneStates = folderGonePaneRows.flat();
