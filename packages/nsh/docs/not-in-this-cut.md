# Not in this cut

What a person who knows OpenChamber will miss in the NSH app, as of 28 December 2026. Update it in the landing that adds one of these.

| Missing | State | What it waits for |
|---|---|---|
| The changes of main after 19 December 2026, versions 2.11.0 to 2.12.1 | The merge is prepared, the screens are not ported | [Parked: main-into-port](parked-work.md#main-into-port) |
| Sharing a page from its card in the chat: recipients, sending, their status | The card is drawn, nothing is connected | [Parked: shared-page-card](parked-work.md#shared-page-card) |
| Resend, Cancel, Dismiss and "Use a link" in the list of pages that wait for an answer | The same | [Parked: waiting-recipient-actions](parked-work.md#waiting-recipient-actions) |
| Browser panel on Windows | Failed its one trial, 16 of 30 steps passed. The button is hidden | [Parked: Windows browser panel](parked-work.md#windows-browser-panel) |
| Linux desktop app | Never built or run. New Window and Mini Chat are switched off there | A machine |
| Installers, release signing, notarization | None. Packages are signed ad hoc | The release stage |
| Updater | The code is there, the test build has it off. Settings > About always says "Up to date" | A release key and a feed |
| Site icons on browser panel tabs | Written, not cleared | A security review |
| Phones: iOS, Android and phone layouts beyond what landed | Parked by the maintainer's order of work | The desktop cut |
| Page elements in place of the canvas on the web (`?page-dom`) | Landed and off. Files, Board and the first opening of a chat are slower with it than in React | Speed, then Safari, Firefox and phones |

## Missing in the lab

`loop` has had no command that times speed since 27 December 2026: `loop pair --timing` was removed. `--profile` shows where the time goes, not how long it takes. Agree with the lead on what measures a speed change.

## Never shown by a script

Each needs a person once per system: dictation into the message, a note, a todo and a comment with a real microphone; dead keys and input methods; copying and dragging a file from Finder; the caret on a screen that is not Retina; typing outside a field with the real Ukrainian layout.

## Questions for the first notarized build

macOS checked a new ad hoc package for about 0.75 s before its first start. How long is the check on a notarized build, and does it come back after each update?
