import { computed } from "nsh";

import { REPOSITORY_PEOPLE, REPOSITORY_PEOPLE_LABEL_KEYS } from "@/components/references/referencePickerItems";
import type { PullRequestFilter, PullRequestStatusFilter, pullRequestFilterChoices } from "@/components/views/git/pullRequestFilter";
import type { PullRequestComparison } from "@/components/views/git/pullRequestSelection";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { ReferenceFilterPanel } from "./reference-filter-panel";
import type { ReferenceFilterGroup } from "./reference-filter-panel";

export type PullRequestFilterButtonProps = {
  comparison: PullRequestComparison;
  mobile?: boolean;
  positionerClassName?: string;
  filterChoices?: ReturnType<typeof pullRequestFilterChoices>;
  defaultOpen?: boolean;
  testID?: string;
};

export const DEFAULT_PULL_REQUEST_FILTER: PullRequestFilter = {
  status: "open",
  people: "any",
  repository: "",
  author: "",
  labels: [],
};

const STATUS_OPTIONS = [
  ["all", "references.picker.filter.state.all"],
  ["open", "references.picker.filter.open"],
  ["draft", "references.picker.state.draft"],
  ["merged", "references.picker.filter.state.merged"],
  ["closed", "references.picker.filter.state.closed"],
] as const satisfies readonly (readonly [PullRequestStatusFilter, I18nKey])[];

const anyOf = (values: readonly string[]) => [
  { value: "", label: t("references.picker.filter.state.all") },
  ...values.map((value) => ({ value, label: value })),
];

export function PullRequestFilterButton(props: PullRequestFilterButtonProps) {
  const panel = computed(() => {
    const { filter, stateQualifier, peopleQualifier } = props.comparison;
    const { repositories, authors, labels } = props.filterChoices ?? {
      repositories: filter.repository ? [filter.repository] : [],
      authors: filter.author ? [filter.author] : [],
      labels: [],
    };
    const update = (patch: Partial<PullRequestFilter>) => {
      const { filter, setFilter } = props.comparison;
      setFilter({ ...filter, ...patch });
    };
    const groups: ReferenceFilterGroup[] = [{
      label: [t("references.picker.filter.group.status"), stateQualifier].filter(Boolean).join(" · "),
      value: stateQualifier ? "" : filter.status,
      options: STATUS_OPTIONS.map(([value, key]) => ({ value, label: t(key) })),
      onSelect: (next: string) => {
        const status = STATUS_OPTIONS.find(([value]) => value === next)?.[0];
        if (status) update({ status });
      },
      taken: stateQualifier !== null,
    }, {
      label: [t("references.picker.filter.group.people"), peopleQualifier].filter(Boolean).join(" · "),
      value: peopleQualifier ? "" : filter.people,
      options: REPOSITORY_PEOPLE.pull.map((value) => ({ value, label: t(REPOSITORY_PEOPLE_LABEL_KEYS[value]) })),
      onSelect: (next: string) => {
        const people = REPOSITORY_PEOPLE.pull.find((value) => value === next);
        if (people) update({ people });
      },
      taken: peopleQualifier !== null,
    }];
    if (repositories.length > 1 || filter.repository) groups.push({
      label: t("session.githubPrPicker.filter.group.repository"),
      value: filter.repository,
      options: anyOf(repositories),
      onSelect: (repository: string) => update({ repository }),
      taken: false,
    });
    if (authors.length > 1 || filter.author) groups.push({
      label: t("session.githubPrPicker.filter.group.author"),
      value: filter.author,
      options: anyOf(authors),
      onSelect: (author: string) => update({ author }),
      taken: false,
    });
    const statusKey = STATUS_OPTIONS.find(([value]) => value === filter.status)?.[1];
    const status = filter.status !== DEFAULT_PULL_REQUEST_FILTER.status && statusKey ? t(statusKey) : "";
    const people = filter.people === DEFAULT_PULL_REQUEST_FILTER.people ? "" : t(REPOSITORY_PEOPLE_LABEL_KEYS[filter.people]);
    const narrowing = [filter.repository, filter.author, filter.labels.join(", ")];
    const summary = [stateQualifier ?? status, peopleQualifier ?? people, ...narrowing].filter(Boolean).join(" · ");
    const labelSection = labels.length > 0 || filter.labels.length > 0
      ? { kind: "labels" as const, choices: labels, applied: filter.labels, onChange: (labels: string[]) => update({ labels }) }
      : null;
    return { groups, summary, labelSection, canClear: [status, people, ...narrowing].some(Boolean) };
  });

  return (
    <ReferenceFilterPanel
      testID={props.testID}
      defaultOpen={props.defaultOpen}
      title={t("references.picker.filter.label")}
      summary={panel().summary}
      groups={panel().groups}
      labelSection={panel().labelSection}
      appearance="icon"
      mobile={props.mobile ?? false}
      onClearAll={panel().canClear ? () => props.comparison.setFilter(DEFAULT_PULL_REQUEST_FILTER) : undefined}
      positionerClassName={props.positionerClassName}
    />
  );
}
