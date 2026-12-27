# Live isolated spaces

## Rows, dialogs and the Settings page

`src/ui/space-row-host.tsx` is the store-bound space row: every live surface that shows a space (the Isolated spaces page, the spaces page, the phone's project editor) renders `SpaceRowHost`, never the bare `SpaceRow`, whose status, menu and disk size are props. `src/ui/space-live.ts` computes the status props and names the provider in an access failure as React's `SpaceStatus` does.

`src/ui/space-dialog-hosts.tsx` binds the actions sheet and the delete, apply and setup output dialogs to `useSpacesStore`. `SpaceDialogHosts` mounts them in `AppRoot` and the phone shell while isolated spaces are on, as React's `MainLayout` and `MobileApp` do. Without it a row's button sets the store and nothing opens.

`src/app/settings-pages/openchamber/spaces.tsx` gives the page its requests, the journey and the formatters. The host object is constant, so a journey refresh does not read the disk again or clear a half-typed machine name.

`isIsolatedSpacesPageVisible` reads the store without subscribing. `settings-context.tsx` therefore checks page availability again when Settings opens and when `isolatedSpacesEnabled` turns on. It does not when the setting turns off, so the page that turned it off stays open, as in React.

## New space dialog host

`NewSpaceDialogHost` gives the ported dialog its places, the uncommitted files, the providers with their logins and the creation request. The bare `NewSpaceDialog` opens too, but its defaults report a missing Docker and cannot create a space, so live screens render the host.

## Space access dialog host

`SpaceAccessDialogHost` mounts the ported space access dialog (`src/ui/space-access-dialog.tsx`) where React mounts `SpaceAccessDialog`: the desktop test build's `AppRoot` and the phone shell (`src/app/mobile-shell/index.tsx`) both render it, as React's `MainLayout` and `MobileApp` do. `useSpacesStore`'s `accessDialog` is the target, the journey entry is the dialog's entry, and `isMobile` comes from `useUIStore`.

`src/app/composer/model-picker-host.ts` passes the picker's `SpaceModelPicker` through unchanged, so its "Give access" row closes the picker and calls `openAccessDialog` through React's own `useSpaceModelPicker`, as in React.

`connectSpacesJourney` (`src/app/spaces/spaces-journey.ts`) runs in both shells and loads the journey when the native connection is open and isolated spaces are on, and again after a reconnect, as React's sync-context does in `onReconnect`. Without it the picker in an existing space has no access offer until a Settings page or the spaces page reads the journey. The phone shell also runs `useRoutingSync`, as React's `MobileApp` does.

The dialog's hooks (`useSpaceHostLogins`, `useSpaceModelProviders`, `useSpaceJournal`, `useOpenSpaceDomain`) run in one `useHook` per open target, keyed by the space id as React keys its body: a closed dialog mounts nothing, a target whose entry is still being read passes no directory and no running space, so the hooks idle until the entry arrives. The three an access grant needs are React's own: `grantSpaceAccess` then `noteGrantGiven` and `refreshSpacesJourney`. The start action is `runSpaceAction(spaceId, 'start')` with the menu's `canStart`.

Every store and helper the dialog reads is lifted into its props (`units/space-access-dialog/registration.md`); the host supplies them from `lib/spaces/space-access`, `spaces-api`, `space-repair`, `spaces-store` and `components/session/spaces/spaceModelKeys`, none of which `shared-modules.json` admits, as the JSX side of the port.
