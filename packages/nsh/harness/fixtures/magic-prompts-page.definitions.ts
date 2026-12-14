import type { MagicPromptApi } from "../../src/ui/magic-prompts-page";

export const definitions: readonly ReturnType<MagicPromptApi["getMagicPromptDefinition"]>[] = [
  {
    id: 'git.commit.generate.visible',
    title: 'Commit Generation Visible Prompt',
    group: 'Git',
    description: 'Visible user message for commit message generation.',
    template: 'You are generating a Conventional Commits subject line from the diffs of the selected files.',
  },
  {
    id: 'git.commit.generate.instructions',
    title: 'Commit Generation Instructions',
    group: 'Git',
    description: 'Hidden instructions for commit message generation.',
    placeholders: [
      { key: 'selected_files', description: 'Bullet list of currently selected file paths.' },
      { key: 'recent_commits', description: 'Subjects of the most recent commits on the current branch.' },
    ],
    template: `Return exactly one JSON object and nothing else. Do not include prose, markdown, explanations, or code fences.

The JSON object must have exactly this shape:
{"subject": string, "highlights": string[]}

Rules:
- match the style of the recent commits below: their language, capitalization, use or absence of a type prefix or scope, and typical length
- if the recent commits are written in a language other than English, write the subject and highlights in that language
- when the recent commits show no consistent style, use the format <type>: <summary> with one of: feat, fix, refactor, perf, docs, test, build, ci, chore, style, revert, and no scope
- keep subject concise and user-facing
- highlights: 0-3 concise user-facing points
- use double quotes for all JSON strings
- do not include trailing commas or comments

Recent commits on this branch (newest first):
{{recent_commits}}

Selected files:
{{selected_files}}`,
  },
  {
    id: 'walkthrough.instructions',
    title: 'Walkthrough Instructions',
    group: 'Git',
    description: 'Your preferences for Changes walkthroughs: tone, emphasis, what to dwell on or leave out. The server adds them to its own prompt, so they cannot change the walkthrough format. Empty means none.',
    template: '',
  },
  {
    id: 'session.fusion.visible',
    title: 'Fusion Visible Prompt',
    group: 'Session',
    description: 'Visible user message for multi-run fusion sessions.',
    template: 'Create the best combined answer from the multi-run results.',
  },
  {
    id: 'session.fusion.instructions',
    title: 'Fusion Instructions',
    group: 'Session',
    description: 'Hidden instructions used before multi-run source outputs in fusion sessions.',
    template: `You are performing fusion over multiple model outputs from the same original task.

Goal: produce the strongest possible final answer by combining complementary information, resolving conflicts, removing duplicates, and preserving useful nuance.

Use the results below as source material. Do not mention that the inputs were hidden parts. If sources disagree, prefer the most specific, well-supported, and internally consistent answer.

--- FUSION INPUTS START ---`,
  },
  {
    id: 'session.fusion.codeInstructions',
    title: 'Code Fusion Instructions',
    group: 'Session',
    description: 'Hidden instructions for fusing parallel runs that changed code. The fusion works in its own worktree and reads each attempt from git.',
    placeholders: [
      { key: 'baseCommit', description: 'Commit every attempt started from; the fusion worktree starts here too' },
      { key: 'attemptCount', description: 'Number of attempts being fused' },
    ],
    template: `You are fusing {{attemptCount}} parallel attempts at the same coding task into one result.

You are working in a fresh git worktree created at {{baseCommit}}, the commit every attempt started from. Each attempt's complete result, including uncommitted and new files, is saved as a snapshot commit listed below. Read the attempts with git instead of guessing:

- \`git diff {{baseCommit}} <snapshot> --stat\` gives an overview of an attempt.
- \`git diff {{baseCommit}} <snapshot> -- <path>\` shows one file's changes.
- \`git show <snapshot>:<path>\` prints a file as that attempt left it.

How to work:
1. Read each attempt's final answer and change summary below, then pick the strongest attempt as your base.
2. Bring the base in with \`git checkout <snapshot> -- .\` (or per path).
3. Where attempts differ, compare the relevant files and port what is better from the others: fixes, tests, edge cases, clearer code.
4. Keep the result consistent and run the project's checks when they are available.
5. Do not commit. Finish with a short summary: which attempt you used as the base and what you took from each of the others.

Read diffs selectively, file by file; do not print every attempt in full.

--- FUSION INPUTS START ---`,
  },
];
