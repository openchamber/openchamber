export type AIHighlightsBoxState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    highlights: string[];
  };
};

export const aiHighlightsBoxStates: readonly AIHighlightsBoxState[] = [
  { id: "ai-highlights-box-base", width: 320, direction: "ltr", props: {
    highlights: ["Fix commit preview", "Update tests", "Update tests"],
  } },
  { id: "ai-highlights-box-highlights-empty", width: 320, direction: "ltr", props: { highlights: [] } },
  { id: "ai-highlights-box-highlights-one", width: 320, direction: "ltr", props: {
    highlights: ["Update tests"],
  } },
  { id: "ai-highlights-box-narrow", width: 160, direction: "ltr", props: {
    highlights: ["Garder l'aperçu du commit visible quand les fichiers changent."],
  } },
  { id: "ai-highlights-box-rtl", width: 320, direction: "rtl", props: {
    highlights: ["إصلاح معاينة الالتزام", "تحديث الاختبارات"],
  } },
];
