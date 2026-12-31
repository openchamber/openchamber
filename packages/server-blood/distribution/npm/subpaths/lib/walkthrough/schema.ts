import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/walkthrough/schema.js';
export type { ModelJson, ModelJsonObject, Walkthrough, WalkthroughChapter, WalkthroughStop } from '../../../contracts/lib/walkthrough/schema.js';

export const WALKTHROUGH_VERSION = 1;
export const PROMPT_VERSION = 10;
export const MAX_CHAPTERS = 6;
export const MAX_STOPS = 16;
export const MAX_HUNKS_PER_STOP = 14;
export const MAX_CHAPTER_TITLE_CHARS = 24;
export const MAX_OBSERVATIONS = 6;
export const OBSERVATION_KINDS: typeof API.OBSERVATION_KINDS = ['decision', 'cost', 'limitation', 'asymmetry', 'unproven'];

const string = () => ({ type: 'string' });
const list = <Items>(items: Items) => ({ type: 'array', items });
const object = <Properties extends { [name: string]: { type: string } }>(properties: Properties) =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const choice = <Values extends string[]>(values: Values) => ({ type: 'string', enum: values });
export const responseSchema: typeof API.responseSchema = object({
  title: string(),
  story: string(),
  diagram: list(object({ from: string(), to: string(), when: string() })),
  focus: string(),
  chapters: list(object({
    title: string(),
    icon: choice<['bug', 'wrench', 'path', 'flask', 'doc', 'gear']>(['bug', 'wrench', 'path', 'flask', 'doc', 'gear']),
    blurb: string(),
    stops: list(object({
      title: string(),
      hunks: list(string()),
      importance: choice<['critical', 'normal', 'context']>(['critical', 'normal', 'context']),
      prose: string(),
      observations: list(object({ kind: choice(OBSERVATION_KINDS), note: string() })),
    })),
  })),
  routine: list(object({ path: string(), note: string() })),
});

const normalize = binding<(...input: Required<Parameters<typeof API.normalizeWalkthrough>>) => API.Walkthrough>('walkthrough.normalize');
export const normalizeWalkthrough: typeof API.normalizeWalkthrough = (raw, idByAlias, files = []) => normalize(raw, idByAlias, files);
export const parseModelJson = binding<typeof API.parseModelJson>('walkthrough.modelJson');
