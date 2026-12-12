import type { ContributorDestinationCandidate } from "@/components/views/git/contributorDestination";

type State = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  props: { candidates: ContributorDestinationCandidate[] | null };
};

function candidate(name: string, classification: ContributorDestinationCandidate["classification"]): ContributorDestinationCandidate {
  return {
    remote: {
      name,
      endpoint: { displayUrl: `https://example.test/${name}/project.git`, fingerprint: name },
    },
    transportMode: "managed",
    classification,
  };
}

const candidates = [
  candidate("origin", "contributor-fork"),
  candidate("personal", "own-fork"),
  candidate("upstream", "bound-repository"),
  candidate("mirror", "other"),
];

const longCandidates = [
  candidate("a-very-long-remote-name-for-the-contributor-fork-that-does-not-fit-on-one-line", "contributor-fork"),
  ...candidates.slice(1),
];
const noCandidates: ContributorDestinationCandidate[] = [];

export const contributorDestinationDialogStates = [
  { id: "contributor-destination-dialog", width: 1280, height: 800, locale: "en", props: { candidates } },
  { id: "contributor-destination-dialog-closed", width: 1280, height: 800, locale: "en", props: { candidates: null } },
  { id: "contributor-destination-dialog-empty", width: 1280, height: 800, locale: "en", props: { candidates: noCandidates } },
  { id: "contributor-destination-dialog-narrow", width: 390, height: 800, locale: "en", props: { candidates: longCandidates } },
  { id: "contributor-destination-dialog-rtl", width: 1280, height: 800, locale: "ar", props: { candidates: longCandidates } },
  { id: "contributor-destination-dialog-overflow", width: 1280, height: 240, locale: "en", props: { candidates } },
] as const satisfies readonly State[];
