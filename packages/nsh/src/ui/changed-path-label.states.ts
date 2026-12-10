type ChangedPathLabelState = {
  id: string;
  props: {
    path: string;
    from?: string;
    nameFirst?: boolean;
  };
  width?: number;
  direction?: "rtl";
};

export const changedPathLabelStates: ChangedPathLabelState[] = [
  { id: "basename", props: { path: "README.md" } },
  { id: "directory-first", props: { path: "src/components/label.tsx", nameFirst: false } },
  { id: "name-first", props: { path: "src/components/label.tsx", nameFirst: true } },
  {
    id: "same-directory-rename",
    props: { from: "src/components/old-label.tsx", path: "src/components/label.tsx", nameFirst: true },
  },
  {
    id: "other-directory-rename",
    props: { from: "src/legacy/old-label.tsx", path: "src/components/label.tsx", nameFirst: true },
  },
  {
    id: "narrow-rename",
    props: {
      from: "packages/workspace/integrations/experimental/legacy-settings/old-config.ts",
      path: "packages/workspace/integrations/production/runtime-settings/config.ts",
    },
    width: 240,
  },
  {
    id: "mixed-direction",
    props: { path: "مستندات/src/ملف-report.ts" },
    direction: "rtl",
  },
];
