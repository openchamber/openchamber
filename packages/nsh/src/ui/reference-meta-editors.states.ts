import type { RepositoryReferenceReviewer } from "@/lib/api/types";

type Assignees = {
  assignees: readonly RepositoryReferenceReviewer[];
  control?: "null" | "false" | "loading" | "checkbox";
  checked?: boolean;
  disabled?: boolean;
};

type MetaLabel = "references.picker.preview.author" | "references.picker.preview.upvotes";

export type ReferenceMetaEditorsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
} & (
  | { kind: "meta"; props: { label: MetaLabel; children: string | number } }
  | { kind: "assignees"; props: Assignees }
  | { kind: "error"; props: { error: string } }
);

const avatarUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwqr+AFTEMLQkA0pFmQeiQS3sAAAAASUVORK5CYII=";

const people = [
  { id: "ada", login: "ada-lovelace", avatarUrl },
  { id: "grace", login: "grace-hopper", avatarUrl },
] satisfies RepositoryReferenceReviewer[];

const cases: readonly ReferenceMetaEditorsState[] = [
  { id: "base", width: 320, direction: "ltr", kind: "meta", props: { label: "references.picker.preview.author", children: "octocat" } },
  { id: "zero", width: 320, direction: "ltr", kind: "meta", props: { label: "references.picker.preview.upvotes", children: 0 } },
  { id: "assignees", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people } },
  { id: "empty", width: 320, direction: "ltr", kind: "assignees", props: { assignees: [], control: "null" } },
  { id: "false-control", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people, control: "false" } },
  { id: "control", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people, control: "checkbox" } },
  { id: "control-selected", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people, control: "checkbox", checked: true } },
  { id: "control-disabled", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people, control: "checkbox", disabled: true } },
  { id: "control-loading", width: 320, direction: "ltr", kind: "assignees", props: { assignees: people, control: "loading" } },
  { id: "narrow", width: 190, direction: "ltr", kind: "assignees", props: { assignees: people } },
  { id: "rtl", width: 320, direction: "rtl", kind: "assignees", props: { assignees: people } },
  { id: "error", width: 320, direction: "ltr", kind: "error", props: { error: "HTTP 403" } },
  { id: "error-empty", width: 320, direction: "ltr", kind: "error", props: { error: "" } },
  {
    id: "error-long",
    width: 420,
    direction: "ltr",
    kind: "error",
    props: { error: "El repositorio remoto está en modo de mantenimiento." },
  },
];

export const referenceMetaEditorsStates = cases.map((state) => ({
  ...state,
  id: `reference-meta-editors-${state.id}`,
}));
