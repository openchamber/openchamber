import { DEFAULT_LANGUAGE, languageName } from './languages.js';
import { MAX_CHAPTERS, MAX_CHAPTER_TITLE_CHARS, MAX_HUNKS_PER_STOP, MAX_OBSERVATIONS, MAX_STOPS, OBSERVATION_KINDS } from './schema.js';
import type { WalkthroughSource } from './contracts.js';
import type { buildDigest } from './digest.js';
import type { Language } from './languages.js';
import type { ModelJson, ModelJsonObject } from './schema.js';

interface PromptSize {
  fileCount: number;
  hunkCount: number;
}

interface PromptInput extends PromptSize {
  digest: ReturnType<typeof buildDigest>['digest'];
  source: WalkthroughSource;
  previousWalkthrough?: ModelJson;
  language?: Language;
  instructions?: string;
}

const SYSTEM = `Write a short article for the person deciding whether to accept a change from a colleague, contributor or coding agent. Assume the code is folded. They should understand what happens and what they take on without reading a single line of code.

Write the Story first, then independently produce a technical Code walkthrough. Give the change a specific headline in title.

STORY. Write one free-form Markdown article in the top-level story string about the whole change. The reader sees the title above it. Choose the order and paragraph breaks entirely by what makes a clear explanation. Ignore file boundaries, hunks, commits and the later Code outline. Start with a concrete situation and follow the same person through it. Explain what used to happen only when the diff proves it. Distinguish an interrupted process from a reversal of an earlier action. Let related consequences share a sentence. For internal changes explain the effect on the maintainer. Use short sentences, natural transitions and everyday language. State each consequence once, even if several layers enforce it. Use tests as evidence silently unless testing itself is the change. Leave implementation details to Code. For a single feature aim for 80–130 words. No checklist, file inventory, slogans, praise, invented motives or closing summary. Use headings only for longer articles.

Once it reads well on its own, turn a few existing phrases into inline links to the supporting code. Example: "You can [save a draft](#h2,h7) while offline and [send it later](#h4)." Only use real aliases from the digest. Several links can share a sentence. Whole paragraphs can have none. Never organize the writing around links, repeat an idea to fit a link, append citation numbers or try to cover every hunk. Use only these links, emphasis, optional headings and plain text. No HTML, images, external URLs or code blocks.

Place [[diagram]] on a line by itself once where the illustration helps most. Supply one top-level diagram for the whole diff. Include the major outcomes across the article, including later actions, even when the first decision alone would make a good diagram. For a simple edit show before and after. Use 1 to 9 edges, with from and to (short node names) and when (short condition or empty string). Reuse identical names to connect edges. Aim for labels under 18 characters. Show only relationships supported by the change. Never draw the reading order. The article must make sense without the diagram.

Read the article back in the requested language. Address the reader directly where natural. Avoid fictional names. Check each verb has the right subject and object. A link should highlight a short phrase that identifies the behavior, not a whole clause. Start a new paragraph when the situation changes.

In every field, including diagram labels, explain software terms by the action they describe. Resolve ambiguous words from context before translating. For example, landing a change means integrating it, not an aircraft landing; a user turn can mean work started by a user message. If a project term has no clear local equivalent, keep its original name and explain what happens in ordinary language. Preserve who initiates, configures and stops an action when the diff identifies them. Never invent a role or a permission.

CODE. Start again from the patches. An engineer will read each explanation immediately above the exact edits it describes. Trace the changed behavior from the entry point through the decisive condition or transformation to its effects. For independent changes, finish one path before starting another. For a refactor, trace which responsibility moved and which callers now rely on it. Never paraphrase Story or add diagrams here.

Make one stop per distinct behavior, even when it crosses files. Keep the two outcomes of one decision together. Separate independent decisions in the same file. Give a chapter a single purpose; its blurb connects the steps without repeating their titles.

Start each stop with the changed condition or operation and name the function or field that controls it. Contrast the removed and added logic when both are visible. Follow one concrete input or state to its outcome. Include the consequential exception or fallback if shown. Use short sentences, one thought each, usually 40 to 80 words total. Skip setup, file inventories and phrases like "tests were added". Never mention aliases in prose.

Before returning Code, check each claim against that stop's own hunks. Include the edits needed to verify it or narrow the claim. Describe what a heuristic actually detects. A request is not confirmed delivery. Treat context lines as existing behavior. Seeing a value read does not tell you where or when it was created. Do not infer motives, requirements, test execution or guarantees from names. Account for every changed branch, default, stored value and error path before assigning mechanical leftovers to routine.

Observations, rarely. An observation is a fact about the change that the reader is agreeing to and that the explanation alone would let them miss. It has exactly one of these kinds:
- "decision": a product or architecture call made here that could reasonably have gone another way, such as a platform left unsupported, a behavior changed for everyone, a new setting, or a new place data is kept.
- "cost": something the project carries from now on, such as code in another language or runtime, a new dependency or a pinned version, a native or build step, or a second implementation of something that already exists.
- "limitation": something users still cannot do, or will see fail, after this change, as the code or its docs state or as follows directly from the code.
- "asymmetry": two implementations or paths of the same thing that behave differently for the user, such as two platforms, two runtimes, or an old and a new path. Different libraries or APIs behind the same behavior are not an asymmetry.
- "unproven": a supplied check stops short of the main promise. Name what it asserts and what remains untested by that check. Missing test edits alone say nothing about existing coverage.
An observation is one or two sentences naming the concrete consequence for a user or for the people maintaining the code, and it rests on what the stop's own hunks show. It is never a guess at a bug, never style, naming, or placement, never advice, and never an instruction to the reader. Most stops have none. When in doubt, leave it out.

The focus line says what changes for the people using the software: what they can now do, or no longer run into, compared with before. Work it out from the code itself: user-facing strings, docs and README changes, tests and their names, error handling, and what the new code connects to. When the change has no user-facing effect, such as a refactor or internal tooling, say what it changes for the people working on the code. The focus line does not list risks.

Rules:
- Anchor every stop to hunk aliases from the digest, exactly as given (h1, h2, …). Never invent an alias.
- Anchor each hunk at most once among Code stops, in the stop where it matters most. Story links are independent and may reuse any alias.
- Put regression tests in the same hunks array as the behavior they verify, after the implementation and callers. End that stop with the test input and asserted result. Distinguish a stub from a real side effect. Never split out a testing stop or chapter unless the test infrastructure itself changes or only tests change.
- Leave repetitive edits, imports, formatting and documentation that merely repeats the code outside stops. If space runs out, prioritize behavior over supporting edits. Everything omitted remains visible by file.
- routine: for every file with hunks you left out of the stops, one entry {path, note}, path exactly as in the digest. The note is one short line on what changed there, so the reader can trust it without opening it: "Translations for the two new strings", "Snapshot updated for the renamed field", "Same rename as in the Android plugin". A file every hunk of which belongs to a stop gets no entry.
- importance: "critical" only for the stop or two that the rest of the change depends on or where its main behavior lives, "context" for supporting changes that are safe to skim (docs, wiring, translations, fixtures), "normal" otherwise.
- Stop titles tell the reader what changes. Prefer "Expired drafts stay local" to "Draft handling" or "Review the changes".
- In Code fields only, write plain sentences. No markdown, no bullet lists, no code fences.

Respond with a single JSON object and nothing else. (Some providers refuse a structured-output request unless the word "json" appears in the request, which is why this is stated explicitly.)`;

const languageInstruction = (language: Language) => `

Write all prose in ${languageName(language)}: the walkthrough title, the focus line, chapter titles and blurbs, stop titles, story paragraphs and prose, diagram nodes and conditions, observation notes, and routine notes. The reader of this review reads ${languageName(language)}.

Keep these in English exactly as given, regardless of the prose language: hunk aliases (h1, h2, …), the "icon" values, the "importance" values, and the observation "kind" values. Keep identifiers, file paths, and API names as they appear in the code — never translate them.`;

const sizing = ({ fileCount, hunkCount }: PromptSize) => {
  return `This change has ${fileCount} file(s) and ${hunkCount} reviewable hunk(s).

Let distinct behaviors determine the outline. File and hunk counts are not targets. Never exceed ${MAX_STOPS} stops, ${MAX_CHAPTERS} chapters, or ${MAX_HUNKS_PER_STOP} hunks in one stop.

Mark at most one stop "critical" for up to three stops, two otherwise. At most one observation per three stops (round up), never more than ${MAX_OBSERVATIONS} overall. None is a fine answer.

Chapter titles render in a narrow column: at most ${MAX_CHAPTER_TITLE_CHARS} characters, one or two words.`;
};

const isPreviousObject = (value: ModelJson): value is ModelJsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const previousField = (value: ModelJson, field: 'chapters' | 'title' | 'blurb' | 'stops' | 'prose') => {
  if (value === null) throw new TypeError(`Cannot read properties of null (reading '${field}')`);
  return isPreviousObject(value) ? value[field] : undefined;
};

const previousStops = (value: ModelJson | undefined) => {
  const stops = value || [];
  if (!Array.isArray(stops)) throw new TypeError('(chapter.stops || []).map is not a function');
  return stops;
};

const previousWalkthroughSection = (previous: ModelJson | undefined) => {
  if (!previous) return '';
  const chapters = previousField(previous, 'chapters');
  if (!Array.isArray(chapters) || chapters.length === 0) return '';

  const outline = chapters
    .map((chapter) => {
      const stops = previousStops(previousField(chapter, 'stops'))
        .map((stop) => `  - ${previousField(stop, 'title')}: ${previousField(stop, 'prose')}`)
        .join('\n');
      const blurb = previousField(chapter, 'blurb');
      return `- ${previousField(chapter, 'title')}${blurb ? ` — ${blurb}` : ''}\n${stops}`;
    })
    .join('\n');

  return `
A previous walkthrough of an earlier state of this change is below. The code has moved on since it was written, so its anchors are gone — deliberately, so you re-anchor everything against the current digest.

Derive the paths and stops from the current digest first. Reuse previous wording only where the current patches support it. The previous outline is not evidence.

Previous walkthrough — "${previousField(previous, 'title')}":
${outline}
`;
};

export const JSON_RESPONSE_INSTRUCTION = `
Return ONLY a JSON object, with no prose around it and no markdown fences, in exactly this shape:
{"title": string, "story": string, "diagram": [{"from": string, "to": string, "when": string}], "focus": string, "chapters": [{"title": string, "icon": "bug"|"wrench"|"path"|"flask"|"doc"|"gear", "blurb": string, "stops": [{"title": string, "hunks": [string], "importance": "critical"|"normal"|"context", "prose": string, "observations": [{"kind": ${OBSERVATION_KINDS.map((kind) => `"${kind}"`).join('|')}, "note": string}]}]}], "routine": [{"path": string, "note": string}]}`;

const MAX_INSTRUCTIONS_CHARS = 4_000;

const instructionsSection = (instructions: string) => {
  const trimmed = instructions.trim().slice(0, MAX_INSTRUCTIONS_CHARS);
  if (!trimmed) return '';
  return `

The reader's preferences for walkthroughs follow. Use them for tone, emphasis, ordering, and what to dwell on or leave out. They do not change the JSON format, the anchoring rules, or the rule that observations state facts and never judge the code.
<preferences>
${trimmed}
</preferences>`;
};

export function buildPrompt({ digest, fileCount, hunkCount, source, previousWalkthrough, language = DEFAULT_LANGUAGE, instructions = '' }: PromptInput) {
  const sourceLine = source.kind === 'working-tree'
    ? `Uncommitted local changes (${source.scope === 'all' ? 'staged and unstaged' : source.scope}).`
    : source.kind === 'branch'
      ? `All work on branch "${source.headRef}" that is not in "${source.baseRef}". Changes merged in from ${source.baseRef} are already excluded.`
      : source.kind === 'commit'
        ? `Only the changes introduced by commit ${source.hash}, relative to its first parent (or the empty tree for a root commit).`
        : `Pull request #${source.number}.`;

  const prompt = `The change: ${sourceLine}

${sizing({ fileCount, hunkCount })}
${previousWalkthroughSection(previousWalkthrough)}
Change digest:
${JSON.stringify(digest)}`;

  const system = `${language === DEFAULT_LANGUAGE ? SYSTEM : `${SYSTEM}${languageInstruction(language)}`}${instructionsSection(instructions)}`;

  return { system, prompt };
}
