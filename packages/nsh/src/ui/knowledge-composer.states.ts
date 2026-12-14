export type KnowledgeComposerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  projectPath: string;
  multiline: boolean;
  maxLength: number;
  text: string;
  disabled: boolean;
  dictation: boolean;
};

export const knowledgeComposerStates: readonly KnowledgeComposerState[] = [
  { id: "knowledge-note", width: 360, direction: "ltr", projectPath: "/repo-note", multiline: false, maxLength: 500, text: "", disabled: false, dictation: false },
  { id: "knowledge-plan", width: 360, direction: "ltr", projectPath: "/repo-plan", multiline: true, maxLength: 4000, text: "Move the index to disk, then drop the cache.", disabled: false, dictation: false },
  { id: "knowledge-counter", width: 360, direction: "ltr", projectPath: "/repo-counter", multiline: false, maxLength: 50, text: "Ship the release notes before the build is cut", disabled: false, dictation: false },
  { id: "knowledge-disabled", width: 360, direction: "ltr", projectPath: "/repo-disabled", multiline: false, maxLength: 500, text: "", disabled: true, dictation: false },
  { id: "knowledge-rtl", width: 360, direction: "rtl", projectPath: "/repo-rtl", multiline: false, maxLength: 500, text: "مراجعة الترحيل", disabled: false, dictation: false },
];
