import type { ChangeIdPreflight } from "@/components/views/git/changeIdPreflight";

type ReviewPushFieldsState = {
  id: string;
  width: number;
  direction?: "rtl";
  addChangeId?: boolean;
  props: {
    preflight: ChangeIdPreflight | null;
    topic: string;
    hashtags: string;
    wip: boolean;
    privateChange: boolean;
    disabled: boolean;
  };
};

export const REVIEW_PUSH_FIELDS_LOCALE = "fr";

const blank = {
  preflight: null,
  topic: "",
  hashtags: "",
  wip: false,
  privateChange: false,
  disabled: false,
};

const ready = {
  status: "ready",
  commits: 1,
  subject: "Document the release workflow",
  tip: "4cdf873",
  missing: "none",
  missingCount: 0,
} satisfies ChangeIdPreflight;
const missingTip = { ...ready, missing: "tip", missingCount: 1 } satisfies ChangeIdPreflight;

export const reviewPushFieldsRows: readonly (readonly ReviewPushFieldsState[])[] = [
  [
    { id: "review-push-fields-tip", width: 290, addChangeId: true, props: { ...blank, preflight: missingTip } },
    {
      id: "review-push-fields-disabled",
      width: 290,
      addChangeId: true,
      props: { ...blank, preflight: missingTip, topic: "release", hashtags: "docs, release", wip: true, disabled: true },
    },
    { id: "review-push-fields-base", width: 220, props: blank },
    {
      id: "review-push-fields-ready",
      width: 220,
      props: { ...blank, preflight: ready, topic: "release", hashtags: "docs, release", privateChange: true },
    },
    { id: "review-push-fields-narrow", width: 132, props: { ...blank, preflight: missingTip } },
  ],
  [
    { id: "review-push-fields-loading", width: 235, props: { ...blank, preflight: { status: "loading" } } },
    {
      id: "review-push-fields-empty",
      width: 235,
      props: { ...blank, preflight: { ...ready, commits: 0, subject: null, tip: null } },
    },
    { id: "review-push-fields-error", width: 235, props: { ...blank, preflight: { status: "error" } } },
    {
      id: "review-push-fields-rtl",
      width: 300,
      direction: "rtl",
      props: {
        ...blank,
        preflight: {
          ...ready,
          commits: 3,
          subject: "Documenter le processus de publication et décrire la mise à jour des notes de version",
          missing: "many",
          missingCount: 2,
        },
        topic: "publication-mise-à-jour-de-la-documentation-de-l-équipe",
        hashtags: "documentation, publication, notes-de-version, revue",
        wip: true,
        privateChange: true,
      },
    },
  ],
];

export const reviewPushFieldsStates = reviewPushFieldsRows.flat();
