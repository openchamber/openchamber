# TextView code copy confirmation label

The built-in copy action showed a check while its accessible name still
described the action at rest. Apps can supply a localized `confirmedLabel`
on the `copy` action. The check and confirmation label start when the
clipboard accepts the write, or when a platform that cannot report the
outcome receives it. The ordinary label returns two seconds after the
latest copy, when the check starts its exit animation.

OpenChamber supplies `markdownRenderer.code.actions.copyTitle` and
`markdownRenderer.code.actions.copiedTitle`, the same keys React uses.
An action without a confirmation label keeps its ordinary label.

The headless test uses French labels and a manual clock to check the
clipboard, the name change and the full confirmation window after a second press.
