export type SnippetAliasesFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    aliases: string[];
    className?: string;
  };
};

export const snippetAliasesFieldStates: readonly SnippetAliasesFieldState[] = [
  { id: "snippet-aliases-field-empty", width: 320, direction: "ltr", props: { aliases: [] } },
  { id: "snippet-aliases-field-base", width: 320, direction: "ltr", props: { aliases: ["build", "review", "release"] } },
  { id: "snippet-aliases-field-single", width: 384, direction: "ltr", props: { aliases: ["review"], className: "max-w-[320px]" } },
  { id: "snippet-aliases-field-narrow", width: 160, direction: "ltr", props: { aliases: ["review-assisted-release-notes-for-all-supported-platforms"] } },
  { id: "snippet-aliases-field-rtl", width: 320, direction: "rtl", props: { aliases: ["review", "release-notes"] } },
  { id: "snippet-aliases-field-rtl-empty", width: 320, direction: "rtl", props: { aliases: [] } },
];
