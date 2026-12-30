---
name: update-changelog
description: Draft or revise requested release notes in `changelog/unreleased.md` for the app and VS Code extension, including title, illustration and credit.
license: MIT
compatibility: opencode
---

## Gate

Requested release notes live in `changelog/unreleased.md`. Routine fixes ship without an entry. Release creation needs separate authorization: `oc-dev create-release` changes release state and overwrites generated files. See `changelog/README.md` for the format.

`unreleased.md` opens with a `title:` front matter line (see The title) and holds two sections:

- `## App` — Web, Desktop, Mobile/PWA, shared UI.
- `## VS Code` — the extension only, written separately (see below).

## The shape of a release

Each section (`## App`, `## VS Code`) is grouped; list only non-empty groups:

```markdown
### New
- **VS Code: comments on code.** Select lines, click the `+` in the gutter ... (thanks to @felipegenef)
- Project actions in worktrees: a session in a worktree can use the parent project's saved actions (thanks to @mattv8).

### Improvements
- Chat: Markdown tables are readable again, columns take the width their content needs (thanks to @ChangeHow).

### Fixes
- Chat: huge patches in tool cards open without freezing the page (thanks to @karimodm).

### SDK
- Actions: use `mode: "background"` to handle a message action without opening a panel.

### Misc
- Bundled OpenCode updated to 2.1.
```

Where a change goes:

- **New** — something the user could not do before: a feature, a surface, a language.
- **Improvements** — something they could do works better or reads clearer now.
- **Fixes** — something was broken and showed a wrong result; the bullet names the symptom.
- **SDK**: capabilities and API changes for extension authors, under `## App`. Name the API in backticks and what an author can build with it. Keep the same short bullet format; implementation internals belong in the PR. User-visible extension features and fixes stay in the regular groups.
- **Misc** — bundled tool versions, packaging, platform support, retirements. Rarely more than a few lines.

The maintainer's calls on the borderline cases:

- A rework of something that already existed (multi-run moved into the composer) is an **Improvement**, however large.
- Something that made the app hang or stutter (tooltips or menus jolting the whole window) is a **Fix**, named by that symptom.
- A higher limit, another option on an existing screen or a shortcut to something that already worked is an **Improvement**.
- Our own minor polish (a dialog laid out in two columns, quieter metadata text) gets no bullet at all. A contributor's visible change gets one even when it is small, because its author looks for it in the notes.

The generator orders the groups and drops empty ones; version and date are its concern.

## The title

Every release carries a one-line `title:` in its front matter. The website lists it beside the version and uses it as the heading of the release page, so it is the one line most people read. It answers "what would a user remember this release for":

- Aim for two to six words naming the change most users will notice. For a fix-only patch, name what works again: `Terminal works again on Windows`, `Faster session switching`.
- **Plain words, sentence case**; product names keep their casing. No area prefix with a colon, no trailing period, no version number, no credit.
- **Never a category alone** (`Fixes`, `Stability`, `Improvements`, `Polish`) and **never a bare area** (`Git`, `Chat`): the title has to teach the reader something.
- Two headliners at most, joined with `and`, and only when the release really has two.
- **A small joke that still names the change** is the tradition: `Warm sessions, cold diffs`, `Tea time for git`, `Our monthly sidebar redesign`. Self-irony about our own habits lands best. When offering options, recommend one.

In `unreleased.md` it sits at the top:

```markdown
---
title: Comments on code in VS Code
---

## App
```

## The bullet

Write for someone who uses the app and will never open the PR.

- Keep regular bullets around 200 characters, usually one or two sentences. A bold highlight can take three.
- **Name what they see or do.** The screen, the button, the gesture, the outcome. When a fix removed a symptom, name the symptom in plain words ("froze the page", "sent the comment by accident", "stopped at the first page").
- **Plain words.** Use the names readers see in the app or the SDK. Explain technical terms when they matter to the action.
- **Area prefix, then the fact.** `Chat:`, `Settings/Providers:`, `Git:`, `Mobile:`, `Server:`, `CLI:`, `VS Code:` in the main file. A highlight bolds its prefix: `- **Project actions:** ...`.
- **Details stay in the PR.** No commit hashes, file paths, numbers that do not change what the user does, or mechanism. One concrete number is fine when it is the whole point ("more than 200 sessions").

Example: *Project actions: every device shows an action as running only while its command runs. The sidebar marks active projects.*

Use `communication-style` for the prose.

## Gather

Cover the changes through `HEAD`. For an update to an existing draft, reuse verified entries and check what changed:

```bash
BASE=$(git describe --tags --match 'v*' --abbrev=0 2>/dev/null || git rev-list --max-parents=0 HEAD)
git log --oneline "$BASE"..HEAD
git diff --stat "$BASE"..HEAD
```

A hotfix ships from a `release/X.Y` branch, so its tag is not in `main`'s history and `BASE` stays at the release before it. Its changes already reached users: leave out every commit a hotfix since `BASE` cherry-picked. The hotfix tags are the `v*` tags newer than `BASE` that are not ancestors of `HEAD`, and each picked commit carries a `(cherry picked from commit <sha>)` line:

```bash
for tag in $(git tag --list 'v*' --no-merged HEAD); do
  git log --format=%B "$BASE".."$tag" | grep -oE 'cherry picked from commit [0-9a-f]+' | awk '{print $NF}'
done
```

On a release branch, writing a hotfix's own notes, the range is `BASE..HEAD` of that branch: only the picked changes.

When a merge hides intent or credit, check the diff and `gh pr view <number> --json number,title,body,author,mergedAt`. Flag unresolved uncertainty.

**Follow-ups fold in.** A maintainer commit that completes or reworks a merged PR (a "complete ... follow-ups" commit, a reshaping merge) has no bullet of its own; its user-visible effect goes into the bullet of the PR it finished, written as one behaviour. Changes that affect neither app users nor extension authors (tooling, CI, tests, docs, dead-code removal, internal guards) get no bullet.

Gathering is complete when every user-visible or SDK change has evidence, a known platform reach, and a contributor identity where one exists.

## Order and highlights

- Inside each group, sort by user impact: breaking changes, then what most users meet daily, then the rest, visual polish last.
- Bold the prefix of the strongest one to three bullets in the whole release and put each at the top of its group. A highlight introduces a capability, changes a common workflow, or fixes something severe. Size of the diff and effort spent are not reasons to bold.
- A change that is both a feature and a fix (a reworked area) gets one bullet in the group that describes what the user gains most; a second bullet only when the two halves are things a user would look for separately.
- Rank each changelog on its own; a main-app highlight is not automatically a VS Code highlight.

## App illustration and icons

Use the [approved drawings](references/examples.mjs) for size and detail. The draft preview includes all four.

Choose one subject from the headline. In a transparent 220 × 112 viewBox, centre one warm shape around (112, 50), about 50 to 65 units tall, with a few quiet supporting strokes. The app supplies the fading isometric grid. Keep the edges quiet for the title and close button. Use the cube only when it carries meaning, as the lead among agents in Squads. Voice gets a microphone. Check the silhouette at actual size.

Add a single `presentation:` line after `title:` inside the front matter. Its value is compact JSON. For example, a search release with two highlights:

```text
presentation: {"icons":["search","history"],"paths":[{"d":"M124 60l19 19","width":3},{"d":"M87 46a21 21 0 1 0 42 0a21 21 0 1 0-42 0","fill":"tint","width":1.6},{"d":"M98 42h20m-20 8h12","stroke":"muted","width":1.2}]}
```

- Assign a specific icon to each bold App bullet in New, Improvements, Fixes, SDK, Misc order. Choose by action, so two Chat changes can have different icons. See the exact palette and icon list in [the validator](../../../packages/ui/src/components/update/presentation.ts). Keep the first sentence of each highlight short. The dialog shows it with the rest of that bullet, including credit. Give the intro its own point.
- Use only path data and the fields in the examples. The default is an accent stroke of 1.4 and no fill. Use `paper` to knock out the grid behind an object and `tint` for a translucent-looking accent fill. Leave the canvas transparent. Keep the drawing under 64 paths and the JSON under 12,000 characters. To author with loops, use a scratch script and paste `JSON.stringify({ icons, paths })` into the one line.
- To check contrast, `bun .agents/skills/update-changelog/references/preview.tsx changelog/unreleased.md` from the repo root renders the preview. Inspecting the HTML at 220 × 112 in both themes reveals strokes lost against one background. A draft can go out for feedback with contrast still unverified. Keep scratch files outside the release change.

## VS Code section

Include changes the extension actually exposes. Check uncertain cases against the map in `packages/vscode/src/DOCUMENTATION.md` and the extension entrypoint. The extension runs no OpenChamber server. Write its entries separately and drop the `VS Code:` prefix. Omit unverified claims; a false entry becomes a bug report.

## Credit

End the bullet with `(thanks to @username)` using the GitHub login from the PR or commit. `yulia-ivashko` is credited like any contributor; her commits carry the author name `𝖎𝖚𝖑𝖎𝖎𝖆` or `Iuliia Ivashko` with the email `yulia.ivashko@gmail.com`, and both are her. The maintainer `btriapitsyn` gets no credit line: his work is the project's own and goes in like any other OpenChamber change. In a shared credit, drop only his login.

## Done when

Readers can find each change on the named platform or identify the SDK API to use. Confirm credit and App icon order after regrouping. `bun run changelog:check` checks the release format without writing files.
