type LineDirectionState = {
  id: `plain-text-line-direction-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  nodes: readonly (string | { chip: string })[];
  lineCount: number;
  chipIDs?: readonly string[];
};

export const plainTextLineDirectionStates: readonly LineDirectionState[] = [
  {
    id: "plain-text-line-direction-mixed",
    width: 440,
    direction: "ltr",
    nodes: ["Fix the login screen\nReact هي مكتبة لبناء واجهات المستخدم\n\nשלום"],
    lineCount: 4,
  },
  {
    id: "plain-text-line-direction-chip",
    width: 440,
    direction: "ltr",
    nodes: ["React ", { chip: "review-skill-name" }, " راجع هذا\n42\nok"],
    lineCount: 3,
    chipIDs: ["line-0-chip-2"],
  },
  {
    id: "plain-text-line-direction-empty",
    width: 440,
    direction: "ltr",
    nodes: [],
    lineCount: 0,
  },
  {
    id: "plain-text-line-direction-narrow",
    width: 124,
    direction: "ltr",
    nodes: ["International transcription localization"],
    lineCount: 1,
  },
  {
    id: "plain-text-line-direction-chip-only",
    width: 440,
    direction: "ltr",
    nodes: [{ chip: "review-skill-name" }],
    lineCount: 1,
    chipIDs: ["line-0-chip-0"],
  },
  {
    id: "plain-text-line-direction-neutral-rtl",
    width: 280,
    direction: "rtl",
    nodes: [{ chip: "first-ref" }, " — 42 ", { chip: "second-ref" }, "\nيرجى إعادة المحاولة."],
    lineCount: 2,
    chipIDs: ["line-0-chip-0", "line-0-chip-2"],
  },
  {
    id: "plain-text-line-direction-rtl",
    width: 440,
    direction: "rtl",
    nodes: ["Please review the changes.\nيرجى مراجعة التغييرات قبل إرسال الرسالة."],
    lineCount: 2,
  },
];
