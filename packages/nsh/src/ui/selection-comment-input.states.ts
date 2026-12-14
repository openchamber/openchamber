export type SelectionCommentInputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    value: string;
    fieldKey: string;
    opening: boolean;
  };
};

export const selectionCommentInputStates: readonly SelectionCommentInputState[] = [
  { id: "selection-comment-input-empty", width: 340, direction: "ltr", props: { value: "", fieldKey: "selection-comment:1", opening: false } },
  { id: "selection-comment-input-base", width: 340, direction: "ltr", props: { value: "Rename this helper", fieldKey: "selection-comment:2", opening: false } },
  {
    id: "selection-comment-input-long",
    width: 340,
    direction: "ltr",
    props: { value: "This comment runs long enough to wrap past one line, so the send button drops under the text", fieldKey: "selection-comment:3", opening: false },
  },
  { id: "selection-comment-input-opening", width: 340, direction: "ltr", props: { value: "Rename this helper", fieldKey: "selection-comment:4", opening: true } },
  { id: "selection-comment-input-rtl", width: 340, direction: "rtl", props: { value: "Rename this helper", fieldKey: "selection-comment:5", opening: false } },
];
