export type CollapsibleState = {
  id: string;
  trigger: string;
  content: string;
  open: boolean;
  disabled?: boolean;
};

export const collapsibleStates: CollapsibleState[] = [
  { id: "closed", trigger: "Advanced options", content: "Hidden until the trigger opens it.", open: false },
  { id: "open", trigger: "Model details", content: "Context 200K tokens, output 64K tokens.", open: true },
  { id: "disabled", trigger: "Locked section", content: "Never shown.", open: false, disabled: true },
];
