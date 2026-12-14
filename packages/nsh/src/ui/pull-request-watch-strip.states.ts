import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { PrWatch } from "@/sync/pr-watch";

type WatchInput = Pick<PrWatch, "number" | "status"> & {
  term?: ChangeRequestTerm;
  title?: string;
};

const PREFIX = "pull-request-watch-strip";
const providers = {
  pullRequest: "https://github.com/acme/app/pull/",
  mergeRequest: "https://gitlab.com/acme/app/-/merge_requests/",
  change: "https://forge.example.com/c/acme/app/+/",
} satisfies Record<ChangeRequestTerm, string>;

function state(
  name: string,
  entries: readonly WatchInput[],
  options: { width?: number; direction?: "ltr" | "rtl"; defaultExpanded?: boolean; noSession?: boolean; stopFails?: boolean } = {},
) {
  const id = `${PREFIX}-${name}`;
  const watches: PrWatch[] = entries.map(({ number, status, title = "", term = "pullRequest" }, index) => ({
    sessionID: id,
    directory: "/repo",
    url: `${providers[term]}${number}`,
    number,
    title,
    status,
    startedAt: index + 1,
  }));
  return {
    id,
    width: options.width ?? 420,
    direction: options.direction ?? "ltr",
    props: { sessionId: options.noSession ? null : id, defaultExpanded: options.defaultExpanded },
    watches,
    stopFails: options.stopFails ?? false,
  };
}

const pull = { number: 42, status: "pending" } satisfies WatchInput;
const merge = { number: 17, status: "waking", term: "mergeRequest" } satisfies WatchInput;
const change = { number: 83, status: "failed", term: "change" } satisfies WatchInput;

export const pullRequestWatchStripStates = [
  state("collapsed", [pull, { ...pull, number: 43, status: "passed" }]),
  state("expanded", [pull, merge, change], { defaultExpanded: true }),
  state("single", [{ ...pull, title: "Keep pull request watches in sync when status changes arrive while the composer is open" }]),
  state("passed", [{ ...pull, status: "passed" }]),
  state("failed", [change], { stopFails: true }),
  state("waking", [merge]),
  state("open", [{ ...merge, status: "open" }]),
  state("unknown", [{ ...pull, status: "unknown" }]),
  state("merge-count", [merge, { ...merge, number: 18 }]),
  state("change-count", [change, { ...change, number: 84 }]),
  state("narrow", [{ ...pull, number: 123456789, status: "passed" }], { width: 235 }),
  state("rtl", [merge, { ...merge, number: 18, status: "pending" }], { direction: "rtl", defaultExpanded: true }),
  state("empty", []),
  state("no-session", [pull], { noSession: true }),
];

export const watchFixtureLocale = "fr";
export const watchFixtureToastId = `${PREFIX}-stop-error`;

export const watchFixtureSessions = () =>
  new Map(pullRequestWatchStripStates.map(({ id, watches }) => [id, watches]));

export const watchFixtureTerm = (url: string): ChangeRequestTerm => {
  if (url.startsWith(providers.mergeRequest)) return "mergeRequest";
  if (url.startsWith(providers.change)) return "change";
  return "pullRequest";
};
