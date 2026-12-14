# hook: components/views/files/view/LazyFileArtifacts

Port: `src/ported/components/views/files/view/LazyFileArtifacts.tsx`. Source only, not run.

## Replaced

- `React.lazy(() => import('../previews/X').then(...))` for `TableArtifact`, `DataFileArtifact` and `OfficeArtifact` becomes a plain re-export of the ported component from `src/ported/components/views/files/previews/X`. NSH's hooks layer has no `lazy` or `Suspense`, and the app is one bundle, so there is no chunk to defer. The export names stay.

## Depends on

The three ported previews, which are not in this worktree yet: `src/ported/components/views/files/previews/TableArtifact.tsx`, `DataFileArtifact.tsx`, `OfficeArtifact.tsx`. Until they land this module does not resolve. `OfficeArtifact` renders documents through a worker and an iframe in React (`documentHost`, `officeFrame`); its port decides what NSH shows instead.

## Not ported

The deferred load itself: React keeps the spreadsheet, data-file and Office code out of the first load. In NSH it is in the bundle from the start; if that cost shows up in startup measurements, the place to recover it is NSH's bundler, not this module.

## Tests

React has none for this module, and a re-export has no behaviour of its own to test; the previews' own tests cover them.

## Importers in packages/ui

`components/views/files/view/useArtifactPreview.tsx`. Its port renders the three components without `React.Suspense` and its fallback.
