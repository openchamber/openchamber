export type CommitInputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    value: string;
    placeholder?: string;
    disabled?: boolean;
    hasTouchInput?: boolean;
    isMobile?: boolean;
  };
};

export const commitInputStates: readonly CommitInputState[] = [
  { id: "commit-input-base", width: 320, direction: "ltr", props: { value: "" } },
  { id: "commit-input-disabled", width: 320, direction: "ltr", props: { value: "Keep staged changes", disabled: true } },
  { id: "commit-input-filled", width: 320, direction: "ltr", props: { value: "Update the Git panel" } },
  {
    id: "commit-input-multiline",
    width: 320,
    direction: "ltr",
    props: { value: "Preserve the commit draft\n\nRestore it when the panel reopens." },
  },
  {
    id: "commit-input-overflow",
    width: 320,
    direction: "ltr",
    props: {
      value: [
        "Describe each change",
        "",
        "Preserve the draft.",
        "Keep staged files selected.",
        "Refresh repository status.",
        "Handle an empty repository.",
        "Show pending operations.",
        "Keep the panel scroll position.",
        "Update the commit history.",
        "Restore focus after committing.",
      ].join("\n"),
    },
  },
  {
    id: "commit-input-narrow",
    width: 152,
    direction: "ltr",
    props: { value: "Update the commit message" },
  },
  {
    id: "commit-input-touch",
    width: 320,
    direction: "ltr",
    props: { value: "", placeholder: "Describe the staged changes", hasTouchInput: true, isMobile: true },
  },
  {
    id: "commit-input-rtl",
    width: 320,
    direction: "rtl",
    props: { value: "", placeholder: "رسالة الإيداع" },
  },
];
