export const returnToParentButtonUnit = "return-to-parent-button";
export const returnToParentButtonDirectory = "/workspace/child";
export const returnToParentButtonFrameHeight = 88;

type Frame = {
  name: string;
  width?: number;
  direction?: "ltr" | "rtl";
  hidden?: boolean;
  noSelection?: boolean;
  title?: string;
};

const frames: readonly Frame[] = [
  { name: "base", title: "Plan de migration" },
  { name: "unnamed", title: "   " },
  { name: "hidden", hidden: true, title: "Plan de migration" },
  { name: "no-parent" },
  { name: "no-selection", noSelection: true },
  { name: "narrow", width: 128, title: "Révision de la navigation et des raccourcis clavier" },
  { name: "rtl", direction: "rtl", title: "Plan de migration" },
];

export const returnToParentButtonStates = frames.map((frame) => {
  const id = `${returnToParentButtonUnit}-${frame.name}`;
  return {
    id,
    width: frame.width ?? 420,
    direction: frame.direction ?? "ltr",
    props: {
      sessionId: frame.noSelection ? null : `${id}-child`,
      directory: returnToParentButtonDirectory,
      hidden: frame.hidden ?? false,
      parentSession: frame.title === undefined ? undefined : {
        id: `${id}-parent`,
        directory: "/workspace/parent",
        title: frame.title,
      },
    },
  };
});
