type Citation = {
  start: number;
  end: number;
  filename: string;
  openable?: boolean;
};

type AttachmentCitationChipsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: string;
  filenames: readonly string[];
  citations: readonly Citation[];
  glue?: boolean;
};

export const attachmentCitationChipsUnit = "attachment-citation-chips";

const longFilename = "compte-rendu-des-vérifications-avant-la-mise-en-production.pdf";
const wide = { width: 380, direction: "ltr" } as const;

export const attachmentCitationChipsStates: readonly AttachmentCitationChipsState[] = [
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-mixed`,
    text: "[shot.png] [spec.pdf] [note.txt]",
    filenames: ["shot.png", "spec.pdf", "note.txt"],
    citations: [
      { start: 0, end: 10, filename: "shot.png", openable: true },
      { start: 11, end: 21, filename: "spec.pdf" },
      { start: 22, end: 32, filename: "note.txt", openable: true },
    ],
  },
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-label`,
    text: "see [shot.png] and [notes]",
    filenames: ["shot.png"],
    citations: [{ start: 4, end: 14, filename: "shot.png" }],
  },
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-no-attachments`,
    text: "see [shot.png]",
    filenames: [],
    citations: [],
  },
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-no-match`,
    text: "[shot.png](/tmp/shot.png) [notes]",
    filenames: ["shot.png"],
    citations: [],
  },
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-empty`,
    text: "",
    filenames: ["shot.png"],
    citations: [],
  },
  {
    ...wide,
    id: `${attachmentCitationChipsUnit}-punctuation`,
    text: "[ SHOT.png ][spec.pdf]?! Next [note.txt].",
    filenames: ["shot.png", "spec.pdf", "note.txt"],
    citations: [
      { start: 0, end: 12, filename: "SHOT.png" },
      { start: 12, end: 22, filename: "spec.pdf" },
      { start: 30, end: 40, filename: "note.txt" },
    ],
    glue: true,
  },
  {
    id: `${attachmentCitationChipsUnit}-narrow`,
    width: 150,
    direction: "ltr",
    text: `À consulter : [${longFilename}]`,
    filenames: [longFilename],
    citations: [{ start: 14, end: 16 + longFilename.length, filename: longFilename }],
  },
  {
    id: `${attachmentCitationChipsUnit}-rtl`,
    width: 380,
    direction: "rtl",
    text: "راجع [ملخص.pdf] ثم [shot.png]",
    filenames: ["ملخص.pdf", "shot.png"],
    citations: [
      { start: 5, end: 15, filename: "ملخص.pdf" },
      { start: 19, end: 29, filename: "shot.png", openable: true },
    ],
  },
];
