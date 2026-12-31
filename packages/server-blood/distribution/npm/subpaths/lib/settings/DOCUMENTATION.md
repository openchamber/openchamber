# Settings and appearance

`native/settings_*.blood` and `native/appearance_*.blood` decide what a value, a migration, an icon or a manifest becomes. The modules here keep files, locks, requests and callbacks in Node, because the embedding program supplies `fsPromises`, `path`, `crypto` and the Express app.

## Invariants

- The order of rules in `settings_rules.blood` is the order of keys in a saved file. A 2.12.1 server and this package can share one profile, so both must write the same text.
- `settings.json` is replaced before `preferences.json`. A server killed between them leaves the new value in `settings.json` as an outside edit, which the next save takes in.
- An outside edit is announced even when the save that found it fails, since the edit is already on disk. After a write conflict the handlers compare with an empty document: the failed attempt may have saved part of the change, which would then look unchanged.
- An orphaned project file is matched to a project before any file moves. A recovered file must not change where the next one belongs.
- Two servers can move the same project folder at once, so a folder that disappears during the move counts as moved.
- Discovering a project icon reads the settings again after the file search. The search can outlast removing the project or choosing another icon.
- PWA shortcuts carry session titles. Only an authorized request gets them.

## Decisions

### Why `nodeAgentSlots` is removed from the registry when it is read

2.12.1 saved this limit. The package still ships its registry unchanged as a public resource, while no rule accepts the key any more. Checking a stored value would then refuse the whole file and pause every save. The value stays on disk for a downgrade.

### Why text values stay in Node

Reading a string into Blood replaces lone surrogates. Rules look at the text and return the original value or a slice made by Node.

## Checks

`check-settings.mjs`, `check-settings-process.mjs` and `check-appearance.mjs` take this package's `build/server` and the one built from cc3aa12a9. They compare returned values, saved files, warnings and HTTP answers, run both versions as concurrent writers and kill them during a save.
