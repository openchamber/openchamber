# Command map

`loop` is `~/.openchamber-nsh/loop`, `land` is `~/.openchamber-nsh/land/land`. Run both from your landing copy. `loop --help` and `land COMMAND --help` never do anything else.

| Task | Command |
| --- | --- |
| Take a copy, see the queue | `land copy NAME`, `land status [NAME]` |
| Compare a component's looks | `loop compare UNIT`, on page DOM against the app's window `loop compare --native UNIT` |
| Take single steps in both apps | `loop probe start`, `loop probe 'STEP'`, `loop probe again`, `loop probe save FILE` |
| Look after an edit | `loop try SCENARIO [--only STEP]` |
| Compare behavior | `loop pair SCENARIO [--only PART] [--sides react,nsh,tip]` |
| The same without your edit | `loop pair SCENARIO --before HEAD` |
| A defect that comes only sometimes | `loop pair SCENARIO --chance "LINE"` |
| A movement that a busy server spoils | `loop pair SCENARIO --held`, no proof for a landing |
| Run tests | `loop test [FILE...]`, `--wide`, `--all`, `--sure FILE` for timing |
| Run an engine crate's Rust tests | `loop engine-test CRATE [CARGO TEST ARGUMENTS]` |
| Check types, lint and sizes | `loop types`, `loop lint`, `loop gate` for all of it |
| Open the page | `loop show`, `loop view` |
| Compare versions | `loop pin NAME`, `loop pair SCENARIO --before NAME`, `loop bisect GOOD BAD SCENARIO` |
| Find what is slow | `loop pair SCENARIO --only NAME --profile` |
| Refresh a React reference | `loop recapture [--check] UNIT...` |
| Run a command on the server | `loop sh 'COMMAND'`, `loop inspect 'COMMAND'` to read without sending edits |
| Move to the newest base | `loop update`, `--marks` after an overlap, old folders in `loop saved` |
| Land | `land finish -m "..."`, `land submit -m "..."` |
| Which proofs still count | `land kept`. No output: it knows of none, so `land finish` runs them all |
| What a reviewer reads | `land review` |
| Find forgotten work | `land stale` |
| Differences found after a landing | `land news` |
| Stop your commands, close the server folder | `loop stop`, `loop close` |
| Remove a copy, from outside it | `land drop NAME`, `--discard` loses edits that did not land |
| Test the lab itself | `tools/nsh-lab/self-test [FILE...]` |

## Change the lab

`loop --own-kit COMMAND` runs the loop of your copy instead of the installed one. [What it can and cannot try](../../../../tools/nsh-lab/loop/README.md#change-the-loop-itself). Every landing replaces the installed kit for everybody at once, so put lab changes together and run `tools/nsh-lab/self-test`.

After an edit of any file in `tools/nsh-lab` refresh its inventory:

```sh
python3 -B tools/nsh-lab/deploy.py inventory > tools/nsh-lab/sources.json
python3 -B tools/nsh-lab/deploy.py verify --source
```

## References

[Loop](../../../../tools/nsh-lab/loop/README.md), [test reports](../../../../tools/nsh-lab/loop/tests/README.md), [queue](../../../../tools/nsh-lab/land/README.md), [how the lab works](../../../../tools/nsh-lab/DOCUMENTATION.md), [legacy offline lab](../../../../tools/nsh-lab/adapters.md).
