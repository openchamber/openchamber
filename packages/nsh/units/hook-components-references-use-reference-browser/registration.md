# useReferenceBrowser for NSH

`packages/ui/src/components/references/useReferenceBrowser.ts` is not ported yet. Its DOM reads are small: `searchRef: RefObject<HTMLInputElement>` (focused when a desktop row is shown) and `handleNavigationKey(React.KeyboardEvent<HTMLInputElement>)` (IME check, `handleDropdownNavigationKey`, `preventDefault`). The rest is React state and the reference data hooks, which the hooks layer runs as React does. What blocks it is that most of its imports are not admitted, so an NSH module may not import them, and the porting rules forbid copying them.

## What it needs

| Import | Admitted |
|---|---|
| `components/references/referencePickerItems`, `components/references/acrossRepositories` | yes |
| `components/references/referenceSources` (all list, detail, status and provider hooks) | no |
| `components/references/useRepositoryFilterMemory`, `components/references/labelWrites`, `components/references/referenceCache` (type) | no |
| `hooks/useDebouncedValue`, `hooks/useDurationTicker`, `hooks/useTrackerReferenceFilter` | no |
| `lib/trackedItems/interest`, `lib/trackers/registry`, `lib/trackers/sources`, `lib/source-control/providers/registry` | no |
| `components/ui/dropdown-navigation`, `lib/ime` | yes |

## The port once they are admitted

The file stays as it is except for three things:

| React | NSH |
|---|---|
| `searchRef = useRef<HTMLInputElement>(null)`, `searchRef.current?.focus()` | `useRef<InputRef \| null>(null)`; the search input binds it with `ref={(input) => (searchRef.current = input)}`; `focus()` is the same call |
| `handleNavigationKey(event: React.KeyboardEvent<HTMLInputElement>)` | the search input's `keymap.bind` for `down`, `up` and the dropdown navigation keys (`forFocus: true`) calling `moveHighlight(±1)`; NSH inputs report no keys while an input method composes, so the IME check has no counterpart |
| `handleDropdownNavigationKey` (Home, End, Page keys) | the same keys in that `keymap.bind` |

## Lifted props

None; nothing is ported.

## Tests

The five `ReferenceBrowser.*.test.tsx` files exercise this hook through the React browser (listing, labels, label requests, filter memory, tracker filters). They map to the `reference-browser` unit's behavior tests once the hook runs there.

## Importers

- `reference-picker-dialog` (`components/references/ReferencePickerDialog.tsx`)
- `reference-browser` (`components/references/ReferenceBrowser.tsx`)
- `tracker-item-view` (`components/views/TrackerItemView.tsx`)
- `branch-pull-request-preview` (`components/views/git/BranchPullRequestPreview.tsx`)
- `source-board-view` (`components/sourceBoard/SourceBoardView.tsx`)
