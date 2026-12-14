# Mini Chat keyboard shortcuts

The Mini Chat window port calls `useMiniChatKeyboardShortcuts(host)` under `useHook`. The hook registers the nine original action IDs and owns routing against the live session and UI stores, including the current-directory override for New chat and the BTW composer guard. It removes bindings on disposal.

`MiniChatShortcutHost.bind` replaces DOM key capture with the window shortcut dispatcher. It applies the user's effective bindings, handles prefixes before ordinary dispatch, clears prefixes when an editable control is pressed or input moves away, and clears on window blur. Returning `false` from an action means unhandled. The NSH owner sets native `captureKeys` for the actions the dispatcher can consume; the key listener itself cannot prevent native handling afterwards. Wire the port of `useComposerAbortEscape` separately at the composer with the current session activity and modal/dropdown guard.

The window supplies its composer focus, prompt history search, native draft Mini Chat command, and dictation toggle. It supplies the model actions through the model owner: favorite cycling must respect available space providers and hidden models, update session and agent selections, and record last/recent models. No direct React test file exists for this integration hook.
