# Fix brief

The lead fills the first block and pastes the whole file as the task. It replaces reading the `nsh-dev` skill and the READMEs.

- **Wrong now / right:** what NSH shows and what React shows, in one sentence each
- **NSH:** `path:line` of the code to change, 3 files at most
- **React:** `path:line` of the behavior to match, in `packages/ui/src`
- **Reproduce:** a scenario file and `--only` name, or the `loop compare` unit
- **Done when:** the lines of that pair that must say `same`
- **Copy:** NAME

## Work

1. `~/.openchamber-nsh/land/land copy NAME`, then `cd ~/.openchamber-nsh/land/copies/NAME`. Edit only there. Nothing runs on this Mac.
2. Looks: `~/.openchamber-nsh/loop compare UNIT` lists every difference with its source line. Behavior: `~/.openchamber-nsh/loop pair FILE --only NAME` plays React and NSH. If the brief reproduced it, skip this step.
3. Edit. Add or extend one test that fails without the fix. Where only the pair can see it, keep the scenario in `tools/nsh-lab/loop/scenarios` and say so in the report. Text checks of the source don't count.
4. Prove and land with one command, in the background:
   `~/.openchamber-nsh/land/land finish -m "fix(nsh): what a person sees" --pair FILE --only NAME --test TESTFILE`
   It runs the tests, types, lint, pair and submit. Don't run them separately before it. Several scenarios go in one `--only a,b`: a repeated flag keeps only the last.
   One pair is the proof. For a race or a press that is sometimes lost, force the order (a delay, a held response, a paused timer) so that it always fails without the fix, then play `loop pair FILE --before HEAD` once. Only if you cannot: `loop pair FILE --chance "LINE"`, which works out how many plays it needs. Speed is timed after the landing. Repeat nothing after a rebase unless `loop update` says that your files changed on the branch.
5. Report the commit, or the step that failed with its last lines.

A new scenario: `export const scenarios = [{ name, run: async (side, { note, shot, wait }) => { ... } }]`. `side` has `click`, `hover`, `type`, `press`, `waitText`, `find`, `texts`; targets are `{ text }`, `{ label }`, `{ role }` or `{ sel }`. Start from the closest file in `tools/nsh-lab/loop/scenarios`.

## Token budget: 1 million, about 15 requests

Every request sends the whole conversation again, so output read early is paid for in each later request.

- Search with `git grep -n PATTERN -- DIR | cut -c1-200 | head -40`, then read the 80 lines around the hit with `sed -n`. Never `cat` a source file over 200 lines, a log or a test report: `tail -40` or `grep` it.
- Put independent reads in one request, and all edits of one attempt in one request.
- Look at a picture only when the printed values cannot decide it, one picture at a time.
- Anything over a minute: one shell call with `background: true`, chained with `&&`, ending in `| tail -40`. Then report `waiting` and end the turn. Its end wakes you once. No status checks, timers or sleeps.
- After a refusal or failure, fix the cause named in the output. The same command a second time without an edit is not allowed. After two failed attempts at one cause, report `failed` with what you know.
- At 15 requests without a passing pair, stop and report `needs-decision`: what is found, what is left, which files. A fresh session costs less than a long one.
- Findings outside the task: one line in the report. Put in `knowledge` only a rule, path or measured number another task needs, after a `squad.knowledge` query shows nobody wrote it. What landed, was not checked or is still broken goes in the report.

## Review

Ask for one `review-changes` review only if the diff changes stored data, sync or other shared state, permissions or security, the engine (Rust), the lab tools, code shared by three or more screens, or more than 150 lines outside tests. Then use `--no-submit` instead of `-m` and say `needs review` in the report. The reviewer reads what `~/.openchamber-nsh/land/land review` names in the copy, after fixes only the lines changed since, and never a third time: what is still in dispute the author decides, with the reason in the landing note. Only a security finding that the author declines goes to the lead. Then the reviewer lands the change, without playing the pair again if nothing was edited. Looks, texts, sizes and one-screen behavior land without it: the pair and the test are the proof.
