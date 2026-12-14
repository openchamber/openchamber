export type CollapsedBodyFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  collapsed: boolean;
  paragraphs: string[];
};

const LONG = [
  "This pull request ports the reference preview to the native shell.",
  "It keeps the body short in the list: the text is clipped at thirteen lines of space and fades out at the bottom, so a long description does not push the next item away.",
  "A press on Expand shows the whole body and the control turns into Collapse.",
  "The fade only shows while the body is cut; a short body keeps no control at all.",
  "Links below the cut are kept out of the tab order until the body expands.",
  "The last paragraph is here only to make the body long enough to clip at every width the fixture draws.",
  "One more line for the narrow frame.",
];

export const collapsedBodyStates: readonly CollapsedBodyFixtureState[] = [
  { id: "collapsed-body-long", width: 420, direction: "ltr", collapsed: true, paragraphs: LONG },
  { id: "collapsed-body-short", width: 420, direction: "ltr", collapsed: true, paragraphs: ["A short body that fits under the cap."] },
  { id: "collapsed-body-open", width: 420, direction: "ltr", collapsed: false, paragraphs: LONG.slice(0, 3) },
  { id: "collapsed-body-narrow", width: 200, direction: "ltr", collapsed: true, paragraphs: LONG.slice(0, 3) },
  { id: "collapsed-body-rtl", width: 420, direction: "rtl", collapsed: true, paragraphs: LONG },
];
