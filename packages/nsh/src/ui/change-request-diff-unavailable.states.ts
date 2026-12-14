import type { ChangeRequestDiffUnavailableProps } from "./change-request-diff-unavailable";

export type ChangeRequestDiffUnavailableState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Omit<ChangeRequestDiffUnavailableProps, "testID">;
};

export const changeRequestDiffUnavailableLocale = "fr";
export const changeRequestDiffUnavailableFixtureWidth = 924;

const github = { provider: "github", descriptor: { label: "GitHub", terminology: { changeRequest: "pullRequest" } } } as const;
const gitlab = { provider: "gitlab", descriptor: { label: "GitLab", terminology: { changeRequest: "mergeRequest" } } } as const;

export const changeRequestDiffUnavailableStates: readonly ChangeRequestDiffUnavailableState[] = [
  { id: "change-request-diff-unavailable-base", width: 360, height: 132, direction: "ltr", props: github },
  { id: "change-request-diff-unavailable-merge", width: 360, height: 132, direction: "ltr", props: gitlab },
  {
    id: "change-request-diff-unavailable-provider-long",
    width: 520,
    height: 180,
    direction: "ltr",
    props: {
      provider: "review-host",
      descriptor: {
        label: "North Atlantic Engineering and Infrastructure Review Service",
        terminology: { changeRequest: "change" },
      },
      className: "h-full p-8",
    },
  },
  { id: "change-request-diff-unavailable-provider-null", width: 360, height: 132, direction: "ltr", props: { provider: null } },
  { id: "change-request-diff-unavailable-narrow", width: 224, height: 192, direction: "ltr", props: { provider: "custom-forge" } },
  { id: "change-request-diff-unavailable-rtl", width: 360, height: 132, direction: "rtl", props: gitlab },
];
