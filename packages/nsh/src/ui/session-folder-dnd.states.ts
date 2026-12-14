export const SESSION_FOLDER_DND_SCOPE = "/work/openchamber";
export const SESSION_FOLDER_DND_OWNER = "project-a";
export const OTHER_FOLDER_OWNER = "project-b";

type Folder = { id: string; scopeKey: string; ownerKey: string | null; disabled?: boolean; archivedScope?: boolean };
type Session = { id: string; title: string; ownerKey: string | null; archivedBucket?: boolean; dragKey?: string };
type State = {
  id: string;
  width: number;
  direction?: "rtl";
  scopeKey: string | null;
  scopeOwner?: string;
  ownerKeys?: readonly string[];
  hasFolders: boolean;
  folders: readonly Folder[];
  sessions: readonly Session[];
};

const folder = { id: "folder-ui", scopeKey: SESSION_FOLDER_DND_SCOPE, ownerKey: SESSION_FOLDER_DND_OWNER };
const session = { id: "ses_a", title: "Session search", ownerKey: SESSION_FOLDER_DND_OWNER };

export const sessionFolderDndStates: readonly State[] = [
  {
    id: "default", width: 320, scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: true,
    scopeOwner: SESSION_FOLDER_DND_OWNER, ownerKeys: [SESSION_FOLDER_DND_OWNER],
    folders: [
      folder,
      { ...folder, id: "folder-disabled", disabled: true },
      { ...folder, id: "folder-archived", scopeKey: "__archived__:/work/openchamber", archivedScope: true },
      { ...folder, id: "folder-foreign", ownerKey: OTHER_FOLDER_OWNER },
    ],
    sessions: [
      session,
      { ...session, id: "ses_b", title: "Sidebar badge", dragKey: "duplicate-row-key" },
      { ...session, id: "ses_c", title: "Archived experiment", archivedBucket: true },
      { ...session, id: "ses_foreign", title: "Another project", ownerKey: OTHER_FOLDER_OWNER },
      { ...session, id: "ses_unowned", title: "Unknown project", ownerKey: null },
    ],
  },
  {
    id: "no-folders", width: 320, scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: false,
    folders: [], sessions: [{ ...session, title: "Session without folders" }],
  },
  {
    id: "empty-owners", width: 320, scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: false,
    ownerKeys: [], folders: [], sessions: [{ ...session, title: "Project without folders" }],
  },
  {
    id: "unscoped", width: 320, scopeKey: null, hasFolders: true,
    folders: [folder], sessions: [{ ...session, title: "Session outside the drag scope" }],
  },
  {
    id: "nested-owner", width: 320, scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: true,
    scopeOwner: OTHER_FOLDER_OWNER, folders: [folder], sessions: [{ ...session, title: "Session outside the scope owner" }],
  },
  {
    id: "narrow", width: 168, scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: true,
    folders: [folder], sessions: [{ ...session, title: "A long session title that does not fit in the sidebar" }],
  },
  {
    id: "rtl", width: 320, direction: "rtl", scopeKey: SESSION_FOLDER_DND_SCOPE, hasFolders: true,
    folders: [folder], sessions: [{ ...session, title: "إصلاح قائمة الجلسات في الشريط الجانبي" }],
  },
];

export const sessionFolderDndFrameId = (state: string) => `session-folder-dnd-${state}`;
export const sessionFolderDndItemId = (state: string, item: string) => `${sessionFolderDndFrameId(state)}-${item}`;
