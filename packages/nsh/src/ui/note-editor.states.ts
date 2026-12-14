export type NoteEditorState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  plain?: boolean;
  props: {
    value: string;
    maxLength: number;
  };
};

export const NOTE_EDITOR_LABEL_KEY = "rightSidebar.contextNotesTodo.notes.editorLabel";
export const NOTE_EDITOR_MAX_LENGTH = 3000;
export const NOTE_EDITOR_BODY = "## Release\n- push the **tag**\n- check `changelog`";
export const NOTE_EDITOR_LIVE_ID = "note-editor-live";
export const NOTE_EDITOR_LIMITED_ID = "note-editor-limited";
export const NOTE_EDITOR_TYPED = "\n- announce";

const EVERYTHING = [
  "# Plan for the sidebar",
  "Some *emphasis*, ~~struck~~ text and a [link](https://openchamber.dev \"Home\").",
  "### Steps",
  "#### Checks",
  "##### Done",
  "###### Follow-up",
  "1. Read the notes",
  "+ another bullet",
  "",
  "A reference [link][docs] and <https://openchamber.dev>.",
  "",
  "[docs]: https://openchamber.dev",
  "",
  "> A quoted line that runs long enough to wrap inside the editor's width",
  "",
  "```ts",
  "const answer = '**literal**';",
  "```",
].join("\n");

const LONG = "Нотатка до релізу: перевірити переклади бічної панелі, пошук сесій і вкладки контексту перед тим, як зібрати новий тег, бо минулого разу щось таки загубилося.";

export const noteEditorColumns: readonly (readonly NoteEditorState[])[] = [
  [
    { id: NOTE_EDITOR_LIVE_ID, width: 320, height: 144, direction: "ltr", props: { value: NOTE_EDITOR_BODY, maxLength: NOTE_EDITOR_MAX_LENGTH } },
    { id: NOTE_EDITOR_LIMITED_ID, width: 320, height: 120, direction: "ltr", props: { value: NOTE_EDITOR_BODY, maxLength: NOTE_EDITOR_BODY.length } },
    { id: "note-editor-empty", width: 320, height: 96, direction: "ltr", props: { value: "", maxLength: NOTE_EDITOR_MAX_LENGTH } },
    { id: "note-editor-overflow", width: 320, height: 72, direction: "ltr", props: { value: EVERYTHING, maxLength: NOTE_EDITOR_MAX_LENGTH } },
    { id: "note-editor-long", width: 320, height: 160, direction: "ltr", plain: true, props: { value: LONG, maxLength: NOTE_EDITOR_MAX_LENGTH } },
  ],
  [
    { id: "note-editor-blocks", width: 320, height: 580, direction: "ltr", props: { value: EVERYTHING, maxLength: NOTE_EDITOR_MAX_LENGTH } },
  ],
  [
    { id: "note-editor-body", width: 320, height: 120, direction: "ltr", props: { value: NOTE_EDITOR_BODY, maxLength: NOTE_EDITOR_MAX_LENGTH } },
    { id: "note-editor-narrow", width: 160, height: 200, direction: "ltr", props: { value: NOTE_EDITOR_BODY, maxLength: NOTE_EDITOR_MAX_LENGTH } },
    { id: "note-editor-rtl", width: 320, height: 120, direction: "rtl", props: { value: "## ملاحظة\n- ادفع **الوسم**\n- راجع `changelog`", maxLength: NOTE_EDITOR_MAX_LENGTH } },
  ],
];

export const noteEditorStates = noteEditorColumns.flat();
