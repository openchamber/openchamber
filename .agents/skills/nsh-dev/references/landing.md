# The landing queue

`land finish` checks your copy and submits it. The queue merges everything that waits onto the branch, checks and builds it together, pushes, then updates the preview. The pair plays again on the branch afterwards. [How a round works](../../../../tools/nsh-lab/land/README.md).

- Never edit a copy while it lands. The proof is for exact files.
- Put several small fixes into one landing. Each landing makes a new base for everybody.
- Two authors in the same lines: `loop update --marks` leaves conflict marks only where a person has to put both edits together. `git add` says that they are done.
- `land hold COPY` lets a wide change go first and makes others wait for its files. Only when the lead asks.

## It was refused

| What it says | What to do |
|---|---|
| A test, a type, lint, or a pair that differs | Yours. Fix the cause and run `land finish` again. What passed for unchanged files is kept |
| Conflict with the branch | `loop update`, with `--marks` if it stops |
| `NO TEST RAN` | Name the test files with `--test` |
| The change starts the web app and names no proof | Give `--pair` or `--test` for the start |
| A reason outside your change | Run nothing again. Send the reason and the name of your copy to the session it names, or to the lead |
| `KILLED FOR MEMORY`, `IT STARTS AGAIN BY ITSELF` | The machine. Leave it running. Repeat only after exit code 3 |

If the pair differs on the branch three times after the landing, the queue takes your commit back with a `revert:` commit. `land status` and `land news` say why. `NOT REPLAYED` means that nobody has a result, not that something broke. Never wait for a replay.

## A cut

While one version is tested by hand the branch can stand still. If `~/.openchamber-nsh/land/cut` exists, only the copies named in it land. Its first word is the commit the cut stands at, then one copy name per line. Other submits wait in the queue in their order until the file is gone, and `land status` shows it.

The lead owns the cut. If the lead let your copy through and its name is missing, add it before `land finish`:

```sh
grep -qx my-topic ~/.openchamber-nsh/land/cut || echo my-topic >> ~/.openchamber-nsh/land/cut
```

Otherwise finish with `land finish --no-submit`, keep the copy and send the lead its name and evidence.

## Flaky tests

`tools/nsh-lab/loop/tests/quarantine.json` maps a test file to test names and their owners. A failure listed there counts only for whoever edits that test file.

- Make no repeats by hand. `loop test --sure FILE` and `land finish` repeat new failures and compare them with the clean base.
- `KNOWN` and `RACES` are not yours. `UNSTABLE` counts as yours: the clean base did not fail this way in up to eight runs.
- Add an entry only with an owner who repairs the test, and remove it with the repair. An entry without an owner hides a defect for good.
- `Flaky:` lines of `land status` are pairs that differed once and then agreed. Several of one scenario in a week need an owner.

## Before you leave

`land stale` lists copies with work that is not on the branch. It leaves out copies used in the last two hours, so name your own yourself. The work exists only in the copy, so `land drop --discard` loses it. Name each such copy, what is proven and what is left in your report.
