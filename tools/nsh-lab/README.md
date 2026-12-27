# NSH lab commands

Start with [START.md](START.md). `land` is `~/.openchamber-nsh/land/land`, `loop` is `~/.openchamber-nsh/loop`, run from your landing copy.

After each edit under `packages/nsh/src` or of a scenario, about 20 s, no line:

```sh
~/.openchamber-nsh/loop try tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

Once, when the edit is finished, as the proof for landing:

```sh
~/.openchamber-nsh/loop pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

| Task | Command |
| --- | --- |
| Take a copy, see the queue | `land copy NAME`, `land status [NAME]` |
| Compare a component's looks | `loop compare UNIT` |
| Take single steps in both apps | `loop probe start`, `loop probe 'STEP'`, `loop probe again`, `loop probe save FILE` |
| Compare behavior | `loop pair SCENARIO [--only PART] [--sides react,nsh,tip]` |
| Run tests | `loop test [FILE...]`, `--wide`, `--all`, `loop engine-test CRATE --test FILE` |
| Check types, lint and sizes | `loop gate`, `loop types`, `loop lint` |
| Open the page | `loop show`, `loop view` |
| Compare versions | `loop pin NAME`, `loop pair SCENARIO --before NAME`, `loop bisect GOOD BAD SCENARIO` |
| Find what is slow | `loop pair SCENARIO --profile` |
| Refresh a React reference | `loop recapture [--check] UNIT...` |
| Run a command on the server | `loop sh 'COMMAND'`, `loop inspect 'COMMAND'` |
| Move to the newest base | `loop update [--marks]`, old folders: `loop saved` |
| Land | `land finish -m "..."`, `land submit -m "..."` |
| Stop your commands, close the worker folder | `loop stop`, `loop close`, `land drop NAME` |
| Test the lab itself | `tools/nsh-lab/self-test [FILE...]` |

More: [loop](loop/README.md), [test reports](loop/tests/README.md), [queue](land/README.md), [how the lab works](DOCUMENTATION.md), [offline adapter](adapters.md).
