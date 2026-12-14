# Multirun screen

`MultirunScreen({ modules, testID })` mounts the `RunOverview` unit, React's `components/multirun/RunOverview.tsx`: the parallel run `useUIStore`'s `runOverviewKey` names, drawn over the center column. The unit shows only while that key is set. The test build's `AppRoot` mounts the screen in the shell's center slot over the chat, as `MainLayout` mounts `RunOverview` in its `<main>`, and closes it (`useUIStore.closeMainSurfaces`) when a session is picked or the draft opens, as `MainLayout`'s session subscription does.

The screen also runs `RunAutoFusion` (`lib/multirun/autoFusion`) for as long as it is mounted, as `MainLayout` does: a run launched with auto-fusion starts its fusion once its lanes finish, the overview open or not, and a failure shows React's toast.

`useRunOverviewData` (`run-overview-data.ts`) is what `RunOverviewContent` reads before it renders, as one React hook the screen runs under `useHook`, and its result is the unit's `data`:

- From admitted stores: the current model (`useConfigStore`), the project roots (`useProjectsStore`), the sessions for unread marks (`useGlobalSessionsStore`), the space catalog's providers (`selectProvidersForDirectory`), a member's archive (`useSessionUIStore.archiveSessions`).
- `useVariantPrompts` is RunOverview.tsx's own local hook, repeated here: the first prompt of each variant's first lane, read once per lane set.
- React seeds the fusion judge in an effect; the unit has that effect, so the hook gives the seed as `defaultJudge` (the run's auto-fusion model, else the current model, replaced by the space offer's model when the space does not allow it).
- An action that runs after the run is gone rejects, and the unit shows its failure toast.

Every other source of the overview is a packages/ui module. `modules.ts` (`MultirunModules`) names each export with its module, typed from it, and `real-modules.ts` (`realMultirunModules`) imports them through `@/` as RunOverview.tsx does; the screen calls them exactly as RunOverview.tsx does. The `modules` prop replaces them with stand-ins (`tests/app/multirun-app.tsx`); without it the screen runs on packages/ui's own.

## Unadmitted modules used

`shared-modules.json` does not admit these yet; on the test-build line `check-imports` reports them without stopping the build. The admission sweep picks them up from here.
Every other source of the overview is a packages/ui module `shared-modules.json` does not admit yet. `modules.ts` (`MultirunModules`) names each export with its module, typed from it, and the screen calls them exactly as RunOverview.tsx does. `keepRunMember` and `addLaneToRun` are optional: a `modules` without them gives the unit no `keep` or `addLane`, so it offers no Keep and no Add model. Without `modules` the unit gets no `data` and draws nothing; once those modules are admitted, the shell passes their exports (or this screen imports them and the prop goes).

| Export | Module | Blocked by |
|---|---|---|
| `useMultiRun` | `lib/multirun/useMultiRuns` | its graph (`sync/sync-context`) |
| `multiRunVariantLabel` | `lib/multirun/runs` | calls `localeCompare` |
| `useLaneSummaries` | `lib/multirun/useLaneSummaries` | its graph |
| `loadLaneFirstPrompt` | `lib/multirun/laneData` | its graph |
| `keepRunMember` | `lib/multirun/keep` | its graph |
| `fusionModeFor`, `startRunFusion`, `NoFusionOutputsError` | `lib/multirun/fusion` | its graph |
| `resolveFusionJudge`, `RunAutoFusion` | `lib/multirun/autoFusion` | its graph |
| `RUN_LAUNCHER_ID` | `lib/multirun/launcher` | no runnable test |
| `addLaneToRun`, `renameRun`, `detachFromRun`, `archiveRun` | `lib/multirun/runActions` | its graph |
| `traitsOf` | `lib/locations/traits` | no test, needs cases |
| `useRemoteCatalogDirectory` | `lib/locations/useRemoteCatalogDirectory` | its graph |
| `useSpaceModelOffer`, `spaceOfferAllows`, `modelForSpaceOffer` | `lib/spaces/space-model-offer` | its graph |
| `refuseSpaceModel` | `components/chat/composer/input/refuseSpaceModel` | its graph |
| `useGlobalSessionStatusStore` | `sync/global-session-status` | its graph |
| `useGlobalBlockingRequestsStore` | `sync/global-blocking-requests` | its graph |
| `isSessionUnread` | `sync/session-unread` | its graph |

"Its graph" is the sweep's verdict in `units/shared-ts/report.md`: the module's imports reach Capacitor, Base UI, sonner or the OpenCode client.

The model pickers the overview opens (`ModelMultiSelect`) read their own unadmitted sources; `units/model-multi-select/registration.md` lists them.

The other multirun units are not mounted here: `RunLaneCard`, `AgentSelector` and `ModelMultiSelect` are mounted by `RunOverview` itself, `RunSidebarRow` belongs to the sidebar's session list, `AskOtherModelsDialog` to the live chat's answer branch menu, and the multi-run `BranchSelector` to the parallel composer.
