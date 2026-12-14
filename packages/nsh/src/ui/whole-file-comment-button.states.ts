export const wholeFileCommentButtonLocale = "de";

export type WholeFileCommentButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    active: boolean;
  };
};

export const wholeFileCommentButtonStates: readonly WholeFileCommentButtonState[] = [
  { id: "whole-file-comment-button-base", width: 240, direction: "ltr", props: { active: false } },
  { id: "whole-file-comment-button-active", width: 240, direction: "ltr", props: { active: true } },
  { id: "whole-file-comment-button-narrow", width: 48, direction: "ltr", props: { active: false } },
  { id: "whole-file-comment-button-rtl", width: 240, direction: "rtl", props: { active: false } },
];
