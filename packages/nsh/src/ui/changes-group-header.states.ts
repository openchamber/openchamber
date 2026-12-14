import type { ChangesGroupHeaderProps } from "./changes-group-header";

type HeaderProps = Omit<ChangesGroupHeaderProps, "testID" | "treeViewportWidth" | "onActionAll" | "onToggleCollapsed">;
type Labels = Pick<HeaderProps, "title" | "actionAllLabel">;

export type ChangesGroupHeaderState = {
  id: string;
  width: number;
  contentWidth?: number;
  direction: "ltr" | "rtl";
  labels?: Labels;
  props: Omit<HeaderProps, keyof Labels>;
};

const defaults = {
  count: 3,
  actionSymbol: "+",
  collapsed: false,
  isFirst: true,
  alwaysTree: false,
  nestedInRepositories: false,
  headerBackgroundClassName: "bg-sidebar",
  rowPaddingClassName: "ps-0 pe-2",
} as const;

function state(
  name: string,
  props: Partial<ChangesGroupHeaderState["props"]> = {},
  frame: Partial<Omit<ChangesGroupHeaderState, "id" | "props">> = {},
): ChangesGroupHeaderState {
  return { id: `changes-group-header-${name}`, width: 320, direction: "ltr", ...frame, props: { ...defaults, ...props } };
}

export const changesGroupHeaderStates: readonly ChangesGroupHeaderState[] = [
  state("base"),
  state("later", { actionSymbol: "-", isFirst: false, collapsed: true, headerBackgroundClassName: "bg-background" }),
  state("tree", { alwaysTree: true, count: 1240 }),
  state("tree-later", { alwaysTree: true, isFirst: false, actionSymbol: "-", collapsed: true }, { contentWidth: 520 }),
  state("nested", { nestedInRepositories: true, count: 0 }),
  state("nested-collapsed", { nestedInRepositories: true, actionSymbol: "-", collapsed: true }),
  state("nested-tree", { nestedInRepositories: true, alwaysTree: true }),
  state("narrow", { isFirst: false, actionSymbol: "-", count: 18 }, {
    width: 160,
    labels: {
      title: "Änderungen in allen ausgecheckten Repositorys",
      actionAllLabel: "Alle Änderungen nicht mehr bereitstellen",
    },
  }),
  state("rtl", { nestedInRepositories: true, alwaysTree: true, actionSymbol: "-", collapsed: true }, {
    direction: "rtl",
    labels: { title: "مُدرجة", actionAllLabel: "إلغاء إدراج كل التغييرات" },
  }),
];
