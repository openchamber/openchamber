# Transcript benchmark on M5

NSH passed the 8% one-core application-process budget in all five accepted pairs for both scroll and stream. The Electron renderer exceeded it in each round. WindowServer is reported separately, and its scroll cost was higher for NSH.

Baseline: `d1726db391`. Isolated benchmark-only probes are in `../harness/isolated-probes.patch`. Both clients rendered the live chat with the same recorded history: 910 records, 1,214 parts, 102 user turns. The Electron client generated one additional `location-switched` record on canonicalizing `/var` to `/private/var`; this role does not produce a transcript row. Every expected record ID was present. NSH retained all 910 records from the benchmark endpoint; Electron used the real history loader and held the pages for the duration. Electron ran the isolated npm desktop shell with the production React bundle and a separate loopback server.

Both apps had 1280 × 800 logical-point content, verified foreground throughout sampled windows, and 15 seconds of in-process offsets at about 2,770 px/s. The biggest paired distance difference was 42 px. The same 465 wire events carried 6,973 characters in 233 deltas over 24.16 seconds, averaging 289 characters/s. Each client received the entire recorded text. Disk never fell below 73.9 GiB. No foreign nsh, Xvfb, cargo, or rustc was present before any accepted run. The one-minute load ceiling was 12.

## CPU and footprint

Entries are median (min to max). CPU is percent of one core. Electron primary CPU is renderer; total includes main, renderer, GPU, and network helper. NSH has one app process in this run. Footprint is physical MB across the app processes; the external stand and WindowServer are separate.

| Process | Scroll CPU | Stream CPU |
|---|---:|---:|
| NSH app | 5.48 (4.97 to 5.63)% | 5.96 (5.73 to 5.97)% |
| Electron renderer | 15.61 (15.49 to 16.05)% | 12.85 (12.78 to 13.26)% |
| Electron all app processes | 22.74 (22.52 to 23.60)% | 18.80 (18.56 to 19.24)% |
| WindowServer with NSH | 24.68 (21.43 to 24.99)% | 3.73 (3.64 to 5.11)% |
| WindowServer with Electron | 19.58 (19.38 to 20.85)% | 9.37 (8.67 to 9.64)% |

| Footprint | Before scroll | After scroll | After stream |
|---|---:|---:|---:|
| NSH | 137 (136 to 137) | 305 (304 to 305) | 121 (120 to 122) |
| Electron | 572 (564 to 600) | 629 (602 to 635) | 637 (625 to 650) |

## Accepted rounds in execution order

| Pair | App | Scroll distance (px) | Scroll CPU | Stream CPU | Physical MB before / after scroll / after stream | Load 1m before / max / after |
|---:|---|---:|---:|---:|---:|---:|
| 1 | NSH | 41,400 | 4.97% | 5.91% | 137 / 304 / 120 | 4.34 / 4.94 / 3.88 |
| 1 | Electron | 41,442 | 16.05% | 12.85% | 572 / 602 / 634 | 3.88 / 3.97 / 3.10 |
| 2 | Electron | 41,447 | 15.49% | 13.26% | 584 / 635 / 649 | 3.25 / 3.52 / 3.05 |
| 2 | NSH | 41,439 | 5.41% | 5.96% | 137 / 305 / 121 | 3.05 / 3.05 / 2.58 |
| 3 | NSH | 41,436 | 5.63% | 5.96% | 136 / 304 / 122 | 2.58 / 2.61 / 2.37 |
| 3 | Electron | 41,440 | 15.61% | 12.78% | 564 / 628 / 625 | 2.37 / 4.90 / 4.55 |
| 5 | NSH | 41,442 | 5.53% | 5.73% | 137 / 305 / 121 | 5.58 / 7.52 / 5.95 |
| 5 | Electron | 41,436 | 15.73% | 12.82% | 566 / 629 / 637 | 5.95 / 6.11 / 5.87 |
| 6 | Electron | 41,444 | 15.61% | 13.09% | 600 / 630 / 650 | 5.87 / 5.87 / 4.08 |
| 6 | NSH | 41,442 | 5.48% | 5.97% | 137 / 305 / 121 | 4.08 / 4.54 / 4.28 |

## Exclusions

- Pair 4 Electron: Universal Control, PID 1060, owned foreground at the post-stream readiness check instead of Electron PID 47551. Peak load 7.30. The matching NSH run passed individually but was excluded with its pair.

Setup runs and pilots are excluded from the series. Their exact rejection strings and identifiers follow.

- `electron-bringup-1796898200505` Electron: 'Browser.getWindowForTarget' wasn't found
- `electron-bringup-1796898225850` Electron: TypeError: Cannot read properties of null (reading 'innerText')     at <anonymous>:7:25     at <anonymous>:8:3
- `electron-bringup-1796898243337` Electron: Timed out: React real transcript
- `electron-pilot-1796899044027` Electron: React history differs: extra [{"id":"msg_25f879037001EPyaWDSybNysAQ","role":"location-switched"}], missing []
- `electron-pilot-1796899195935` Electron: foreground 1060, need 18011
- `pilot-1796898315012` NSH: Timed out: native live history
- `pilot-1796898315012` Electron: Timed out: React real transcript
- `pilot-1796898411688` NSH: client did not show the recorded turn through its live transcript
- `pilot-1796898411688` Electron: React never loaded all 910 messages: {"href":"openchamber-ui://app/index.html?session=ses_da08bc210ffelZpEtZIbkJH3N2","w":1280,"h":800,"focus":true,"visible":"visible","records":82,"selected":"/private/var/folders/qj/111rld857g37n8l57dq2808m0000gn/T/opencode/nsh-transcript-gate/strict-preflight/recording/upstream/project","debug":true,"viewport":[646,756,39259,38502.5],"body":"Pages\nIssues and PRs\nScheduled tasks\nArchive\nStats\nIntegrations catalog\nChats\nIn work\nperf: long agent 100\nProjects\nproject\nhttp://127.0.0.1:54986/\nperf: long agent 100\n1. Чому рядок «важить» удвічі більше — and why it matters\n\nThe renderer receives every delta as a JavaScript string. A string that holds only Latin-1 characters is stored one byte per character; the moment a single “curly quote”, an em dash — like this one — or a Cyrillic letter arrives, the whole string becomes two bytes per cha"}
- `pilot-1796898965797` NSH: paired Electron sample rejected: React history has 911/910 records
- `pilot-1796898965797` Electron: React history has 911/910 records
- `pilot-1796899080282` NSH: paired Electron sample rejected: unmatched scroll: {"startedAt":1796899136361,"endedAt":1796899151365,"elapsed":15004.100000023842,"distance":487494,"ticks":891,"frames":881,"origin":458980,"last":460922,"cpu":{"main":1.7100323466412626,"windowServer":18.72459518894481,"webServer":0.603490042880251,"renderer:9731":27.087807245512483,"GPU:9705":6.178487149465261,"network.mojom.NetworkService:9706":0.13186580908878287}}
- `pilot-1796899080282` Electron: unmatched scroll: {"startedAt":1796899136361,"endedAt":1796899151365,"elapsed":15004.100000023842,"distance":487494,"ticks":891,"frames":881,"origin":458980,"last":460922,"cpu":{"main":1.7100323466412626,"windowServer":18.72459518894481,"webServer":0.603490042880251,"renderer:9731":27.087807245512483,"GPU:9705":6.178487149465261,"network.mojom.NetworkService:9706":0.13186580908878287}}

Raw comparisons: `results.json`; structured totals: `summary.json`. `results.json` includes stage readiness, process counters, physical footprint, and rejections. Transcript selection was not tested in this benchmark. The reported 8% is the app-process budget; the macOS compositor is not part of that verdict.
