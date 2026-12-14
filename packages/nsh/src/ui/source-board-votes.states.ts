import type { ChangeRequestVoteLabel } from "@/lib/source-control/types";

export const VOTES_UNIT = "source-board-votes";
export const VOTES_LOCALE = "ar";

const review: ChangeRequestVoteLabel = {
  name: "Code-Review",
  permitted: [2, 0, -2],
  values: [{ value: 2, description: "Ready to submit" }, { value: 0, description: "" }],
  defaultValue: 0,
  blocking: true,
  status: "neutral",
  votes: [],
};
const verified: ChangeRequestVoteLabel = {
  ...review,
  name: "Verified",
  permitted: [1],
  values: [{ value: 1, description: "Verification passed" }],
  votes: [
    { user: { id: "a", username: "alex", provider: "gerrit", instance: "review.example" }, value: 1 },
    { user: { id: "b", username: "sam", provider: "gerrit", instance: "review.example" }, value: -1 },
    { user: { id: "c", username: "casey", provider: "gerrit", instance: "review.example" }, value: 0 },
  ],
};
const hidden: ChangeRequestVoteLabel = { ...verified, name: "Restricted", permitted: [] };

type SourceBoardVotesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { labels: ChangeRequestVoteLabel[]; votes: Record<string, number>; disabled: boolean };
};

export const sourceBoardVotesStates: readonly SourceBoardVotesState[] = [
  {
    id: `${VOTES_UNIT}-base`, width: 480, direction: "ltr",
    props: { labels: [review, hidden, verified], votes: { Verified: 1 }, disabled: false },
  },
  {
    id: `${VOTES_UNIT}-disabled`, width: 480, direction: "ltr",
    props: { labels: [review], votes: { "Code-Review": 2 }, disabled: true },
  },
  {
    id: `${VOTES_UNIT}-empty`, width: 480, direction: "ltr",
    props: { labels: [], votes: {}, disabled: false },
  },
  {
    id: `${VOTES_UNIT}-restricted`, width: 480, direction: "ltr",
    props: { labels: [hidden], votes: {}, disabled: false },
  },
  {
    id: `${VOTES_UNIT}-narrow`, width: 152, direction: "ltr",
    props: {
      labels: [{
        ...review,
        name: "Enterprise Accessibility and Release Verification",
        permitted: [2, 1, 0, -1, -2, -3],
        votes: verified.votes,
      }],
      votes: {},
      disabled: false,
    },
  },
  {
    id: `${VOTES_UNIT}-rtl`, width: 480, direction: "rtl",
    props: {
      labels: [{
        ...review,
        name: "مراجعة التغييرات المقترحة قبل إدراجها في الإصدار",
        votes: [{ user: { id: "d", username: "ليلى", provider: "gerrit", instance: "review.example" }, value: 2 }],
      }],
      votes: { "مراجعة التغييرات المقترحة قبل إدراجها في الإصدار": 2 },
      disabled: false,
    },
  },
];
