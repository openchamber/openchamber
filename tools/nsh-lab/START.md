# NSH edits

Got a filled [fix brief](BRIEF.md) as your task? Follow it and skip this file.

Read here how to change NSH and land it. [README.md](README.md) lists every command.

## Rules

- Never edit `~/projects/openchamber-nsh`: it is for reading only. Leave `~/projects/openchamber`, `main`, `bohdan/dev`, `~/.ssh` and the `cleanup-20261218` archives on every machine alone.
- Build and test on the build server through `loop`. Never on the Mac.
- Never use `pkill` or `killall`, here or on a server. `~/.openchamber-nsh/loop stop` in your copy ends your own commands and nobody else's.
- Add no dependencies. Publish only through the queue, to `port/nsh`. Ask Bohdan before any PR, issue or message outside.

## 1. Take a copy

```sh
~/.openchamber-nsh/land/land copy my-topic
cd ~/.openchamber-nsh/land/copies/my-topic
```

One copy per task. The queue puts your change on top of what others land, so stay on your base while you work. When you need their work, or a command names files that you both edited, run `loop update`. With `--marks` it puts conflict marks where both sides edited the same lines.

## 2. Edit and look

```sh
loop compare UNIT                      # how a component looks: every difference from React at once
loop probe start                       # how it behaves: both apps stay open and take single steps
loop test tests/ui/button.test.tsx     # one test file; without a name, the tests of what you edited
```

Here `loop` is `~/.openchamber-nsh/loop`, run from the copy. Fix every difference before you play a pair. Details: [compare](loop/README.md#compare-a-unit), [probe](loop/README.md#take-single-steps), [test reports](loop/tests/README.md).

After each edit under `packages/nsh/src`, `loop try` with the same words as `loop pair` plays that step in about 20 s without a line, against React's kept answer. It is no proof for a landing: play the pair once, at the end. Play a new or edited scenario with `loop try` too until it reaches its end, and only then the pair: most pairs that gave no verdict stopped on the scenario itself.

The proof of behavior is a pair: one scenario played in React and in NSH, with pictures and values side by side.

```sh
loop pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

Take the closest scenario in `loop/scenarios` or save your `probe` steps as [a new one](loop/README.md#scenarios). Look at the pictures too: both apps can be wrong in the same way.

## 3. Land

```sh
~/.openchamber-nsh/land/land finish -m "fix(nsh): describe the visible change" --test tests/ui/button.test.tsx --pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

It runs lint, types, the tests and the pair once, at the same time, and submits. Don't run them yourself before it. It picks the NSH tests of your edit by itself, but never those of `packages/ui`: name them with `--test`. If something fails, it submits nothing and says what failed.

Run it as a background command of your harness, never with `&` or `nohup`, and start the next task in another copy. You are woken when it ends. The last line is `LANDED` with the commit, or `REFUSED` with the reason. `land status my-topic` says where it is.

How much proof it needs:

| Change | Proof |
|---|---|
| Small: looks, spacing, wording, one component, without shared state, sync, security or engine code | One play of its own scenario and the tests of its files, both in one `land finish`. No second round, no `--wide`, no reviewer. |
| Shared state, sync, security, engine patches or the landing tools | `loop test --wide`, one review of the finished diff and one pair on the change's own scenarios |

- **A defect that comes only sometimes**, such as a lost press or a race: force the order in the scenario or the test with a delay, a held response or a paused timer, so that it fails every time without the fix. Then `loop pair FILE --before HEAD` once is the proof. Only if you cannot force it: `loop pair FILE --chance "LINE"`. LINE is the line of the output that shows the defect. It measures how often that comes without your edit and works out how many plays the fix needs.
- **Speed is not proof for a landing.** It is timed after it.
- **After a move to a newer base** `land finish` repeats your own tests and one pair, and only if something that landed meets your edit. A series or a review counts on, unless a landed commit touched the same files. `loop update` says which.
- **One review.** The reviewer runs `~/.openchamber-nsh/land/land review` in the copy, which names the diff to read. After the fixes the same command names only the lines changed since, once. What is still in dispute the author decides, with the reason in the landing note (`-m`). Only a security finding that the author declines goes to the lead.

Put several small fixes into one landing. If a landing is refused for a reason that is not your change, run nothing again: send the reason and the name of the copy to the session that the refusal names.

- Leave `--pair` out if you only changed tests, docs or whole comment lines since your last pair.
- `--same-drawing "reason"` keeps the last pair after another edit that draws the same, such as a rename.
- `--accept-diff "reason"` is only for a difference you checked and want.
- For docs, or a change of the lab, the `recall` pair above is enough. A change of the lab also [refreshes the inventory](DOCUMENTATION.md#update-the-inventory), and `land finish` runs `tools/nsh-lab/self-test` for it.

The pair plays once more on the branch after the landing. If it differs there again and again, your commit is taken back and `land status` says why.

Drop a clean copy with `land drop my-topic` from outside it. A copy whose change landed goes by itself an hour later.
