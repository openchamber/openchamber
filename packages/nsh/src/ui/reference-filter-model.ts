import { labelColor } from "@/components/references/referencePickerItems";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { Label } from "@/lib/source-control/types";

export type ReferenceFilterLabelSection =
  | { kind: "provider"; directory: string | null; applied: readonly string[]; onChange: (labels: string[]) => void }
  | { kind: "labels"; choices: readonly Label[]; applied: readonly string[]; onChange: (labels: string[]) => void };
export type ReferenceFilterLabelChoices =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "unsupported" }
  | { status: "ready"; items: readonly Label[] };

type ShownLabel = { name: string; color: string | null };
export const CLEAR_LABELS_ID = "clear";
export const labelItemID = (name: string) => `choice-${name}`;
export const toggledLabel = (applied: readonly string[], name: string): string[] =>
  applied.includes(name) ? applied.filter((entry) => entry !== name) : [...applied, name];

export const withApplied = (listed: readonly Label[], applied: readonly string[]): ShownLabel[] => {
  const names = new Set(listed.map((label) => label.name));
  return [
    ...applied.filter((name) => !names.has(name)).map((name) => ({ name, color: null })),
    ...listed.map((label) => ({ name: label.name, color: labelColor(label.color) })),
  ];
};

export const shownLabels = (listed: readonly Label[], applied: readonly string[], query: string): ShownLabel[] => {
  const all = withApplied(listed, applied);
  return query ? rankByQuery(all, query, (label) => [label.name]) : all;
};
export type Ids = (part: string) => string | undefined;

export type LabelChoicesProps = {
  ids: Ids;
  choices: ReferenceFilterLabelChoices;
  applied: readonly string[];
  shown: ShownLabel[];
  query: string;
  max: number;
  onQueryChange: (query: string) => void;
  onChange: (labels: string[]) => void;
  onDismiss: () => void;
};
