# NSH lab command map

Start with [START.md](START.md) for the edit and landing workflow. On the Mac,
`land` below means `~/.openchamber-nsh/land/land` and `loop` means
`~/.openchamber-nsh/loop`. Run loop commands from the folder printed by `land copy`.

| Task | Command | Reference |
| --- | --- | --- |
| Start a task or check the branch and worker disk | `land copy NAME`, `land status` | [Landing copies](START.md#make-one-landing-copy-per-task) |
| Move to the newest base, or recover worker files from before | `loop inspect 'COMMAND'`, `loop update`, `loop saved`, `loop inspect ID 'COMMAND'` | [What survives](DOCUMENTATION.md#copy-and-worker-lifetime) |
| Run affected NSH tests, the full suite or named files | `loop test`, `loop test --all`, `loop test FILE...` | [Reports and known failures](loop/tests/README.md). Name `packages/ui` tests explicitly. |
| Run the Rust tests of an engine crate | `loop engine-test nsh-base --test base menu` | [Edit loop](loop/README.md) |
| Check types or run a command on BB | `loop types`, `loop sh 'COMMAND'` | [Native builds](DOCUMENTATION.md#incremental-native-builds) |
| Refresh assets, start pages or open them locally | `loop bundle`, `loop show`, `loop view` | [Edit loop](loop/README.md) |
| Find the steps of a behavior in both apps, or try an edit at once | `loop probe start`, `loop probe 'STEP'`, `loop probe again`, `loop probe save FILE` | [Single steps](loop/README.md#take-single-steps) |
| Compare React, the edit and the sealed tip | `loop pair SCENARIO --sides react,nsh,tip` | [Scenarios, faults and disposable projects](loop/README.md#scenarios), [motion](loop/README.md#motion-and-hover) |
| Save a version or find a regression | `loop pin NAME`, `loop pair SCENARIO --before NAME`, `loop bisect GOOD BAD SCENARIO` | [Version comparisons](loop/README.md) |
| Read a React reference again after a fixture fix | `loop recapture [--check] UNIT...` | [Refresh a React reference](loop/README.md#refresh-a-react-reference) |
| Submit when authorized, including docs | `land submit -m "docs(nsh): describe the edit loop"` | [Final React + NSH pair required](START.md#land-a-finished-change) |
| Save the worker folder before deleting it | `loop update --archive`, then `loop close` | [Cleanup](START.md#land-a-finished-change). Run `land drop NAME` outside the clean copy. It deletes the worker folder and its archives too, and so does landing for the archives, so copy anything you need to the Mac first. |

## Maintenance

| Question | Where to look |
| --- | --- |
| Why did affected tests run everything or select no files? | [Selection and publication](DOCUMENTATION.md#affected-tests-and-baselines), [runner setup](loop/tests/README.md#worker-setup) |
| Which failures have a measured React difference? | [Build the visual backlog and separate missing measurements](loop/tests/README.md#backlogs) |
| Why is a new base or its baseline missing? | [Seal and record diagnostics](DOCUMENTATION.md#trace-a-missing-baseline) |
| Why did submission stop or replay a scenario? | [Landing checks](DOCUMENTATION.md#landing-and-paired-evidence) |
| Is cleanup running on BB? | [Disk sweep](DOCUMENTATION.md#disk-and-idle-cleanup) |
| Which hashes need refreshing after lab edits? | [Source inventory](DOCUMENTATION.md#update-the-inventory) |
| Maintain a separate offline adapter installation | [Machine map](DOCUMENTATION.md#prepare-the-machine-map), [worker inputs](DOCUMENTATION.md#prepare-worker-inputs), [adapter guide](adapters.md) |
