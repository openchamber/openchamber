import type { SessionRecapNoteProps } from "./session-recap-spacer";

export type SessionRecapNoteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<SessionRecapNoteProps, "testID">;
  withheld?: "busy" | "quiet" | "stale";
};

export const sessionRecapFixtureLocale = "fr";

const directory = "/recap-fixture";
const longRecap = "La refonte du panneau est terminée. Les tests de navigation et de synchronisation sont passés. La prochaine étape est de valider la mise en page sur des écrans plus petits.";

export const sessionRecapSpacerStates: readonly SessionRecapNoteState[] = [
  {
    id: "session-recap-spacer-base",
    width: 320,
    direction: "ltr",
    props: { sessionId: "short", directory, isMobile: false, visibleRecap: "Mise à jour de `chat.ts` et **tests passés**." },
  },
  {
    id: "session-recap-spacer-narrow",
    width: 160,
    direction: "ltr",
    props: { sessionId: "long-desktop", directory, isMobile: false, visibleRecap: longRecap },
  },
  {
    id: "session-recap-spacer-mobile",
    width: 160,
    direction: "ltr",
    props: { sessionId: "long-mobile", directory, isMobile: true, visibleRecap: longRecap },
  },
  {
    id: "session-recap-spacer-rtl",
    width: 320,
    direction: "rtl",
    props: { sessionId: "rtl", isMobile: false, visibleRecap: "اكتملت الاختبارات." },
  },
  {
    id: "session-recap-spacer-busy",
    width: 320,
    direction: "ltr",
    props: { sessionId: "busy", directory, isMobile: false, visibleRecap: null },
    withheld: "busy",
  },
  {
    id: "session-recap-spacer-quiet",
    width: 320,
    direction: "ltr",
    props: { sessionId: "quiet", directory, isMobile: false, visibleRecap: null },
    withheld: "quiet",
  },
  {
    id: "session-recap-spacer-stale",
    width: 320,
    direction: "ltr",
    props: { sessionId: "stale", directory, isMobile: false, visibleRecap: null },
    withheld: "stale",
  },
  {
    id: "session-recap-spacer-empty",
    width: 320,
    direction: "ltr",
    props: { sessionId: "empty", directory, isMobile: false, visibleRecap: "" },
  },
  {
    id: "session-recap-spacer-missing",
    width: 320,
    direction: "ltr",
    props: { sessionId: "missing", directory, isMobile: false },
  },
];
