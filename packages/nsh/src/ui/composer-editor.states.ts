export type ComposerEditorState = {
  id: string;
  width: number;
  height?: number;
  direction: "ltr" | "rtl";
  props: {
    value: string;
    placeholder?: string;
    editable?: boolean;
    fillContainer?: boolean;
    maxLines?: number;
    shell?: boolean;
    returnKeySends?: boolean;
  };
};

export const COMPOSER_EDITOR_AGENTS = ["build", "plan"];
export const COMPOSER_EDITOR_COMMANDS = ["review", "init"];
export const COMPOSER_EDITOR_SNIPPETS = ["todo"];
export const COMPOSER_EDITOR_SKILLS = ["deploy"];

const LINES = Array.from({ length: 12 }, (_, index) => `line ${index + 1} of a long draft`).join("\n");

export const composerEditorStates: readonly ComposerEditorState[] = [
  { id: "composer-editor-empty", width: 420, direction: "ltr", props: { value: "", placeholder: "Plan, build, or ask. @ to mention, $ for skills, / for commands" } },
  { id: "composer-editor-text", width: 420, direction: "ltr", props: { value: "Fix the failing test in the settings page", placeholder: "Ask" } },
  { id: "composer-editor-language", width: 420, direction: "ltr", props: { value: "/review @build run `bun test` on **this** $deploy #todo" } },
  { id: "composer-editor-shell", width: 420, direction: "ltr", props: { value: "ls -la @build `code`", shell: true } },
  { id: "composer-editor-wrap", width: 200, direction: "ltr", props: { value: "A draft long enough to wrap onto several lines in a narrow composer" } },
  { id: "composer-editor-capped", width: 420, direction: "ltr", props: { value: LINES, maxLines: 4 } },
  { id: "composer-editor-fill", width: 420, height: 120, direction: "ltr", props: { value: "Fills its container", fillContainer: true } },
  { id: "composer-editor-readonly", width: 420, direction: "ltr", props: { value: "Read only while a reply streams", editable: false } },
  { id: "composer-editor-send", width: 420, direction: "ltr", props: { value: "", placeholder: "Return sends", returnKeySends: true } },
  { id: "composer-editor-rtl", width: 420, direction: "rtl", props: { value: "أصلح الاختبار الفاشل @build في الصفحة" } },
];
