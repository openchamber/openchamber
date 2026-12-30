# Settings sections

One directory per Settings page. `shared/` holds the page chrome and controls
every page is built from; see [Settings controls and layout](../../../../../.agents/skills/openchamber-ui-guidance/references/settings-ui-patterns.md) for
which primitive to reach for. `SettingsInfoHint` opens on a click, a tap or
keyboard focus, and its text is also its button's description, a hidden copy the
button names with `aria-describedby`: the tooltip opens in a portal, which a
screen reader on the button never reaches.

## Saved machine windows

On desktop, a saved window keeps its usual switch action. Its row can also
reconnect through the account: the account grant replaces the saved window
credential and switches the current window to the machine. Retrying the hub
connection renews a separate credential. An address connection's edit dialog
can remove that connection alone; other connections to the same machine keep
their settings and credentials. Removing the last one also removes the hub's
link to the machine, so the confirmation says so. Another window may change the
saved list while the question is open, so the list is read again on
confirmation: if this connection has become the last one, the question is asked
again with that warning, and what opens at start comes from the same saved list.

### A window on another computer's server

The machines then come from that server's list and the saved windows from this
computer's, so rows are joined by server id. A `nodeId` means something only in
the list that assigned it and decides only when a server id is missing. A
joined row spans two lists and each action changes one of them. "Remove from
<server>" takes the machine off the server's list, "Remove connection" drops
this computer's saved window. The saved window's status says nothing about how
the server reaches the machine, so the row shows the machine's own.

The server the window is on keeps its row, marked Current, so its connection
can still be edited, removed or opened at start. When the account knows a
computer that server hasn't connected, its saved window's row carries Connect.

None of the saved windows is in that server's list by node id, so each poll of
the machines reads the saved windows again. A new one keeps its own row until
it learns its server that way. The re-read leaves an error on screen, and an
unchanged list starts no new probes.

Whether a row spans two lists comes from the server the window is on. Differing
node ids don't tell: copying one computer's data to another leaves the same ids
in both lists. For the same reason only a window on its own server keys a saved
window's row by `nodeId`, which keeps the row when its machine arrives. The
runtime key names that server, because its address can also
fit another saved one, such as a server at the root of the same site.

### Why the connection dialogs start with a choice

The Settings actions name the direction of the connection. The outgoing
dialog keeps the three methods visible as a segmented choice above the
selected form, with one line under it saying what that method needs. The
incoming dialog does the same for the computer's pairing link and the phone's
QR code; the empty-state phone action opens that same dialog with Phone
selected. Every method's form stays mounted in one grid cell
(`SettingsStackedPanels`), the others invisible, inert and disabled, so
switching methods (and a phone's transport) never changes the dialog's height
and a disabled form adds nothing to the submitted data. Explanations that would push the
form around (what a port or start command is, what installing does) sit behind
info hints; the SSH start command is always visible and disabled while
"Install OpenChamber there" is on.

The concurrent session limit is separate from the opt-in for auto machine
selection because workflows can send agents to a specific machine. A linked
machine without live slot data shows the limit action as unavailable.

### Why the Machines page is three sections by direction

The page reads as "machines I use from here" (Other machines, with Add
machine in its header), "this computer's own limits" (This computer, plain
setting rows), and "who can come in" (Who can use this computer, with Connect
a device in its header). Each machine is one tile: name and reach dot, how it
is reached and its version, a busy-share meter with "N of M slots free",
project chips. A machine outside the account shows that one fact and its
Set up action at the tile's foot; a machine in the account keeps the account
facts and Remove from your account in its menu, so a settled fact takes no
space at rest. Connected devices are rows in one tile, set apart by space.

When enrollment refuses a self-link, the current saved window uses its own
probe for reach. The refusal describes the pairing attempt.

## Autosave on the OpenCode configuration pages

`agents/`, `commands/`, `skills/`, `mcp/`, `plugins/` and `behavior/` edit files
that OpenCode v2 watches: it picks up a change and applies it within a second or
two, and the server answers every config mutation with a plain
`{ success, message }`. There is no restart to wait for and no restart state to
show, so these pages carry no Save, Apply or Discard button.

The contract, implemented by `shared/SettingsAutosave.tsx`:

- Toggles, chips, selects, pickers and row removals write immediately. They call
  `requestSave()` right after setting state; the hook runs the save after the
  render commits, so the routine reads the value the control just set.
- Text fields write when they lose focus. `SettingsPageLayout` takes the hook's
  `onBlurCapture`, which fires for any input, textarea or editor inside the
  page, so individual fields need no handler. Long editors (the skill document,
  a plugin file) also write on Cmd/Ctrl+Enter.
- A page's save routine compares the form against what it last wrote and returns
  `AUTOSAVE_UNCHANGED`, `AUTOSAVE_SAVED` or `autosaveFailed(reason)`. Success is
  silent and there is no inline "Saving…"/"Saved" indicator: a write is not
  something the user waits for. A failure is an error toast,
  "Couldn't save: <reason>", raised by the hook itself.
- **One page, one save routine.** A section that writes its own request still
  reports through the page: `agents/AgentPermissionsEditor.tsx` hands its save
  routine to `AgentsPage` via `registerSave`, and the page's save runs it, so a
  failure is reported once.
- Saves run serially. A save request received during a write queues one follow-up,
  which runs the save routine of the latest render that asked, so it writes the
  values the user had when they asked. Unmounting prevents that follow-up.
  A page that switches between entities passes the selection as the hook's
  `scope`: follow-ups are then queued one per scope, so an edit made on an
  entity the user has since left still lands in that entity's file (#8163).
  Agents passes it.

Do not route these pages through `reportSettingsSaveState` / `showSaveStatus`.
That indicator belongs to settings persisted by `updateDesktopSettings`, and it
is deliberately silent on success.

### Reconciliation

OpenCode re-reads files after writes. Store refreshes can arrive before the
save promise settles, while the user is already editing the next version.
Commands compare incoming values with both the saved baseline and the normalized
submitted snapshot. Successful saves keep that normalized baseline for late
echoes. Agents and MCP preserve dirty drafts and their baseline during refreshes
of the same entity; successful saves advance that baseline. Skills and plugins
preserve dirty drafts while updating their server baseline. A failed write leaves
the form dirty for retry. Superseded skill detail reads are ignored.
Behavior only normalizes the submitted prompt if the user has not changed it.

Scope reconciliation to the selected entity and Settings directory. Selecting
another entity hydrates its form, and an older save completion must not replace
its baseline. Agents keeps one baseline (the form as last read or written, and
the stored entity) per selection, so a save of the agent the user left compares
and writes against that agent's file, never the newly read one. The permission
editor is keyed by the selection and registers one save handle per instance,
which carries the instance's unsaved change. An instance that unmounts with an
unsaved change is kept for its agent; an instance that mounts again
(StrictMode) takes its handle back. A new instance for that agent takes the
kept change over when it has read the file, so the change and any later one
are written together and the change shows at once. A save that runs before
that writes the kept change itself; when the instance on screen then had
nothing to write, the editor remounts so it reads the file again. When the agent is on screen, a
save the server confirmed advances its baseline even when the catalog refresh
after it fails, so switching a field back still writes. A read that lands while
the write is in flight leaves the form alone. Coming back to an agent while its
write is held reads the file before the write lands; that form keeps the baseline
of its own read and the file is read again after the write, where an advanced
baseline would mark the stale form dirty and write it back on the next blur. A
queued save also compares with the fields in flight when it was requested, so
returning to the pre-save value is written while an untouched form is not. Until the newly selected agent's config has been read, its
form stays disabled: the fields still show the previous agent, a save has no
baseline to compare against, and the read would overwrite whatever was typed, so
an edit made then was lost or written next to stale values (the
`agents.edit.autosave` and `agents.model.override-clear` failures under load). The model picker is disabled with it, a save checks the same
readiness, and opening a new-agent draft clears it, so coming back to an agent
waits for that agent to be read again. A read that fails says so with Retry and
keeps the form disabled: saving fields that were never read would overwrite the
agent's file with whatever the form still showed. Runtime endpoint changes remount Settings through the keyed
`SyncProvider` in `App.tsx`.

### Creating an entity

A new agent, command, skill or MCP server is a draft in its store, not a file.
Nothing is written while the draft is being filled in: the page shows Create and
Cancel, Create validates (name, and whatever else the entity needs) and writes
once, and Cancel drops the draft. Abandoning a half-typed entity leaves nothing
on disk. Once the entity exists, the page selects it under the name it was created with and switches to the autosave rules above. Agents and commands move the selection only while it is still on the draft, so a row picked while Create runs stays selected. Commands also take the created values as their saved baseline, since OpenCode can list the new command after the user has started editing it, and that late list is an echo of the create.

`skills/` follows the same split for supporting files: editing an existing file
writes when the dialog closes, while a new file is only created on confirm.
`skills/useSupportingFileDialog.ts` owns that dialog's state.
Every way of closing that dialog writes only if the text differs from what was
loaded, so looking at a file never rewrites it. The editor holds LF, so the
comparison ignores line endings. An edited file whose every line break was CRLF
is written back as CRLF; a file with mixed endings is written with LF. A file
that fails to load, or whose response carries no string `content`, closes the
dialog with an error: `readSupportingFile` throws, and an empty editor never
stands in for the file. An empty file opens normally.

The skill page fills its create form from the draft once per draft and editor
(`skills/useDraftFill.ts`). Its details effect also runs on every skill list
refresh, so filling on each run reset a typed name, location and pending files
back to the draft's `new-skill` in User when a list read landed mid-form.

## Providers

New custom providers default to Automatic on OpenCode 2.6 and later. The
selected machine supplies the version. Existing entries without `discovery`
stay Manual, including the one-shot Find models flow. Automatic reads only
stored model overrides into the editor: copying the live list into config
would keep removed gateway models forever. The built-in Bifrost, Kong,
LiteLLM and Portkey IDs have their own discovery plugins.

Source-control cards whose descriptor carries `auth.login` show its service-owned sign-in hint when that instance has no account. With no PAT method, the instance renders its signed-in user without token, add-account or CLI-switch controls. The service owns sign-in outside the app. Opening that card rechecks status; a failed read keeps the auth store's prior account metadata and reports an error, while only a successful empty result removes the displayed login. The same card is used by the web, desktop and mobile Integrations pages.

`providers/` is not an autosave page. Connecting a provider is an action, not a
setting: an API key is submitted, an OAuth flow is completed, a credential is
removed. OpenCode owns the credential store and announces every change
(`credential.*`, `provider.updated`, `model.updated`), and it watches the config file a custom
provider is written to, so the page never asks for a reload or a restart: it
refetches its own provider sources and integrations and lets the catalog
events refresh the stores. (The old "nudge" went through `/api/config/reload`,
which restarts a managed OpenCode and showed the reload overlay.)

Every credential write (`integration.connect.*`, `integration.oauth.*`) goes
to the location the integration list is read from, through
`getIntegrationClient()` in `lib/opencode/integration-catalog.ts`. OpenCode
registers integrations per location once that location's plugins activate,
and only `integration.list` waits for it. An unscoped write landed in the home
location, which nobody had read yet: it booted there and answered
"Integration not found", so every first connect failed and the retry worked.
`credential.*` routes are not location-bound, but the Providers page sends
them through the same client, so a paired machine's accounts change on that
machine and not on the hub.

On the Providers page that location is the project selected in Settings
(`useSettingsDirectory`), the same one `PUT /api/provider` writes a custom
provider's config for; elsewhere it is the chat's project. A provider kept in a
project's own config exists only in that project, so a key sent to the chat's
project answered "Integration not found" on every retry, and a list read there
showed the provider as not connected. The API key form, the OAuth and external
sign-ins and the custom provider form all take that project.

The Settings project may be one OpenCode has not opened yet. Since 2.4 such a
location answers `integration.list` with an empty list until its plugins load,
which showed "Connect provider" with only the custom provider card; the read
first waits for the location's plugins (`requireLocationPlugins`, up to 5 s)
and fails rather than returning an empty catalog.

### Why the block notice reads each config document

A `provider.use` deny removes the provider from OpenCode's model and provider
lists. The grid takes names from configured providers and connected provider
integrations, since the integration list also includes unconnected entries.
The selected project's config documents give the deciding rule and its file.
Policy and integration reads belong to the selected project and runtime.
The reads are independent so configured providers can still show when the
integrations read fails.

The names come from connected model sources, plus OpenCode Zen signed out,
which still activates its free models without a connection. Zen and Claude Agent
also register a web search provider under their integration ID, and a
`provider.use` deny leaves that search provider in place, so the search list
alone does not mark an integration as search-only. OpenCode's built-in search
integrations (Exa, Tavily and the like) carry no search metadata and leave the
search list under a `websearch.use` deny or in a cold location, so they are
named and stay out.

OpenCode translates the app's Disable action to an exact `provider.use` deny.
An exact deny waits for the Disabled providers list to identify its owner.
Entries in that list keep their Enable action. Disable is offered only after
that list was read; a runtime without the route (VS Code, which has no disable
route, or a server answering 404) offers no Disable and treats every exact deny
as a config rule, while a pending or failed read hides both. A failed refresh
keeps the entries already listed, so their Enable action stays reachable.
After Enable, OpenCode keeps the old exact deny until it reloads the config, so
that provider's exact deny stays unattributed until the next list read.

After saving a custom provider, OpenCode accepts its key only once that location
has loaded the new provider, and a location nobody opened yet first waits for
its plugins to start: 5.6 s with a plugin that takes 5 s, past the old 3.75 s of
retries. `storeKeyAfterConfigWrite` in `providers/provider-key-writes.ts`
retries "Integration not found" for up to 30 s.

### Why retry the key and not wait for an event

The reload announces itself with `config.updated`, `integration.updated` and
`provider.updated`, but for every location at once and without naming the
provider, so a retry after each event is the same as retrying on a timer.

An integration method can declare a `form` (an Azure resource name, a
Cloudflare account id). OAuth, external and API key methods render it through
the same `ProviderFormFields`, check required fields with the helpers in
`provider-oauth.ts`, and send the answers with the connect call. OpenCode
rejects a key whose required fields are missing. A `custom` field with options
(AWS profiles, Azure resources OpenCode found on the server) offers "Other…"
for a value it did not find.

A provider's sign-in buttons come from its integration's `oauth` and
`external` methods in declared order (`getSignInMethods`), both rendered by
`providers/ProviderOAuthMethods.tsx`. An `external` method (2.0.25+: Azure CLI
login, AWS profile for Bedrock) asks only its form and calls
`integration.connect.external`, which stores a reference to credentials managed
outside OpenCode; the account then lists as "External credentials".

A provider's credentials show as one collapsible card per kind: API key,
browser sign-in, credentials on the server machine
(`providers/ProviderAuthMethodCards.tsx`, built on the Integrations page's
`IntegrationCatalogCard`). The same cards serve the connect page and a
connected provider's page, where they are always on screen. A card names its
kind, says in one line how it works, and carries a pill: In use, Not in use,
Sign in again or Not connected. Opened, it lists the stored accounts of its
kind with their Use, Rename and Remove actions, then the field or button that
adds another. An OAuth account also offers Check / renew (`POST /api/provider/accounts/:credentialId/renew`,
sent to the machine the page shows) when the integration lists a method the
server can renew: OpenAI's ChatGPT and Codex methods, `canRenewSignIn` in
`providerAuth.ts`, kept in step with `exchangeRequestOf` in the server's
`login-exchange.ts`. Other sign-ins, such as an OpenCode account, are renewed by
OpenCode, so their row offers Sign in again only once OpenCode reports the login
refused. The renewal exchanges the stored refresh token and reports the outcome
in the row's status line; when the refresh credential is gone or the method cannot be renewed here,
the action switches to Sign in again, which runs the OAuth flow with the
account's existing label and removes the old credential on completion (restoring
the previously active account if an inactive one was replaced) so re-signing in
never adds a duplicate account. Under a stored account that field or button waits behind "Add
account": an empty key field under a key reads as "replace this key" and a bare
Connect as "reconnect", while both add another account that becomes active. A
provider with one kind starts with its card
open. Keys from environment variables are listed above the cards. A key
OpenCode takes from the environment or the config, or credentials on the
server machine, mark their own card In use, or the key card when the provider
has no card of that kind. In enterprise mode the cards keep the stored accounts and
offer nothing new.

OpenCode Go keeps keys under its own `opencode-go` integration, and reads only
the Console's `opencode` integration once a Console account serves it. So
while that holds, the key card saves into the Console integration
(`getKeyIntegrationId`), where the key lists beside the sign-ins with its own
Use. A key stranded under `opencode-go` from before keeps its Use too: the
server moves it among the Console accounts when picked
(`packages/web/server/lib/guests/provider-accounts.ts`). VS Code has no such
server and the native mobile app can meet an older one, so there a stranded
key reads "not in use" (`serverMovesStrandedKeys`). Other providers the
Console routes keep their key under their own integration: that key belongs to
another service than the Console's gateway.

The usage-limit checkbox reads "Use the next account…" for a provider the
Console serves, where failover borrows the next account and the active one
stays, and "Switch accounts…" elsewhere, where the next account becomes
active (`borrowsAccountsOnLimit`,
`packages/web/server/lib/limit-failover/DOCUMENTATION.md`).

Accounts in one card that share a name show the day each was added under the
name ("Signed in · added Oct 22, 2026"); two sign-ins to one Console workspace
both carry the workspace's name. OpenCode does not report when a credential
was made, so the day is read from its id (`ascendingIdCreatedAt`), which keeps
the low bits of the creation clock and is right for 2.2 years.

The cards replaced a separate account list over an "Add account" panel that
stacked the key form and the sign-in buttons. That panel read as steps to
complete in order: people saved a key and then signed in as well, and only
learned from "not in use" that one replaces the other, while the account list
repeated what the pills now say. A stored credential records its kind (`key`,
`oauth`, `external`) but not the sign-in method that made it, so the sign-in
methods of one kind (OpenAI's ChatGPT and legacy Codex flows) share one card.
Closing a card unmounts its body, which cancels a sign-in still waiting there,
the same as its Cancel button.

Vertex can sign in through Google Application Default Credentials on the server
machine, which OpenCode neither stores nor reports as a connection. When
OpenCode resolved a project for Vertex (`settings.project` on the provider it
serves), `usesMachineCredentials` counts that as credentials: the card shows
"From environment" and the models section stays open. A provider listed in the
OpenCode config is switched on (`activation: "enabled"`) even without a key, so
activation alone is not a sign-in signal.

A provider page offers Remove when a config layer defines the provider (any
of user, project, `OPENCODE_CONFIG`) and enterprise mode is off. After a
confirmation that names the files, it reads the integration list again (a key
saved while the dialog was open goes too, and a failed read stops before
anything changes), deletes the provider's stored credentials, then sends `DELETE /api/provider/:id/auth?scope=all`, which takes
the entry out of every layer, and clears the custom icon and logo so a provider
added again under that ID starts clean. Disable stays the way to keep a
catalog provider but hide it; Disconnect removes credentials and keeps the
entry. Only the provider's own integration loses credentials: a custom provider
that borrows another integration's key through `canonical` leaves that account
alone.

### Why credentials go before the config entry

When the config write fails after the credentials are gone, the provider is
still listed and Remove runs again; the page refreshes its sources and
integrations after every attempt for that reason. In the other order a failed credential
delete leaves OpenCode holding a key for a provider no page shows, with no
control left to delete it.

The custom-provider form can discover models before save through
`POST /api/provider/discover-models`. Discovery is a one-time prefill the user
starts with "Find models": they pick which returned models to add, the review
panel closes, and nothing stays in sync with the provider afterwards (a
maintainer decision; never add a recurring refresh). Provider metadata wins
field by field and models.dev fills the gaps. Discovery failure never removes
rows or blocks saving.

The custom-provider form recognizes the bundled OpenCode adapters for its three protocols, including `anthropic-compatible`. An edit keeps the stored bundled provider package while its protocol stays the same. A stored package the form has no protocol for, such as a hand-written `@opencode/ai/providers/google`, is kept the same way (the protocol field shows Chat Completions), and a reasoning level typed for it is saved as a bare id, since the form knows no settings spelled for that adapter; the server accepts such a package only as the value already stored. While the stored entry is unread, the form keeps such a package from the live provider too: OpenCode reports a built-in implementation for an `aisdk:` package, so a built-in live package says nothing about the stored one, but a package outside the form's list is the stored one. A bundled package spelled with `aisdk:` is a broken earlier save and is replaced by the protocol's adapter. Picking a protocol selects that protocol's default AI SDK package and drops a kept package the form has no protocol for, Chat Completions included, since the picker shows Chat Completions for it (`custom-provider-package.ts`). The live catalog fills missing display fields but never supplies a package to persist; retained model packages belong to the server's merge.

The custom-provider form has a "Client certificate" section (certificate,
private key, passphrase) for gateways that require mutual TLS; "Find models"
presents the same certificate. It is on the custom form only: public APIs
never ask for a client certificate, so on built-in providers the fields would
be noise. Paths are saved as `{file:path}` references and only full paths are
accepted, because OpenCode resolves a relative path beside its config file
while discovery runs elsewhere, so the same path would read two different
files. The server keeps a certificate the form never read
(`packages/web/server/lib/opencode/DOCUMENTATION.md`, `providers.js`).

"Model defaults from" sets the provider's `canonical`: OpenCode then gives each
model whose ID that catalog provider also lists its limits, capabilities, costs
and reasoning levels, under whatever the model row sets itself. The choices are
every provider in the running OpenCode's integration list, connected or not,
without MCP sign-ins, web search and well-known logins, which are keyed by their
origin URL rather than a provider ID (`listCanonicalProviders`), passed in by the
Providers page, which has already read that list. OpenCode copies the source
provider's settings, headers and body into this one, so the server refuses a
source whose config entry sets any of them: a gateway's TLS certificate or
headers would otherwise go to this provider's endpoint. OpenCode copies from its own
provider registry, and the models.dev feed OpenChamber fetches is older and
misses providers OpenCode has, so that feed is not the source. The list has
a few hundred entries, so `CanonicalProviderPicker` is searchable and mounts rows
in steps as its end scrolls into view, with a sheet on the phone; None leads the
unfiltered list. A saved value the list lacks stays as an option, and a list that
fails to load shows a note and keeps the saved value. None sends null to clear
it; a stored entry the page could not read sends nothing, so the server keeps it.
OpenCode cannot unset `canonical` from a higher config layer, so None only removes
the edited layer's value: when a lower layer sets one (`inheritedCanonical` from
the source route, carried on the edit form's initial state), the field says which
provider still applies and in which file, ahead of the note about a list that failed.

Model rows render collapsed (name, id, limits, non-text inputs) so a provider
with dozens of models stays scannable; a row added by hand opens, and a row
with a validation error opens on submit. Capabilities are written to the
OpenCode config field by field, only those that are known (saved config,
discovery, or the user's edit, `capabilitiesKnown`); the rest are left out so a
save never replaces what OpenCode knows or inherits from the canonical provider
with a text-only default. Turning tools off writes `tools` alone. Discovery
fills each field from the provider first, then the matched catalog model. A field
neither reports stays unset. When editing a stored model, the form shows the
editable categories OpenCode resolved for each missing list. Unchecking one
inherited category keeps the other editable categories, and the list stays out
of the config until changed. Unknown entries survive in lists the model already
stores.

Each model row has four optional prices in USD per million tokens (input,
output, cache read, cache write), written as the model's `cost` in OpenCode's
shape (`input`, `output`, `cache.read`, `cache.write`); OpenCode bills sessions
and the model picker shows the price from it. OpenCode requires input and output
in a `cost`, so once any price is filled those two are required; a comma
works as the decimal separator, as a phone's decimal keypad types it. The row
shows only the price the stored config entry holds, never the one OpenCode
resolved: that may come from the "Model defaults from" provider, and writing it
back would pin a catalog price into the config. A row sends its prices only when
the user changed them (or the model ID): an untouched stored price is neither
checked nor sent, so a value the form would refuse never blocks saving other
fields, and a form left open in another window cannot restore a price cleared
since. Clearing all four sends `cost: null`, and only for a row that showed a
stored price; a row whose entry the form could not read sends nothing, so the
server keeps what is there. A model added from "Find models" arrives with the
price its gateway declares, filling the same four fields once, and saves through
that same path like a typed price. Discovery and saved config are read by
different parsers: a discovered price (`providers/discovered-model.ts`) is used only when it is a complete
non-negative base price (input and output, with optional cache amounts), and
anything else leaves that row's price fields empty while the model stays
selectable; a gateway's tiered price is not imported. A stored list with context-size tiers shows its base
entry (the one without `tier`); a new base price keeps the tiers, a lone tier
included, and clearing removes only the base price: tiers the form does not show
are never deleted, and with no tiers the whole `cost` goes. A cleared price is
gone from config only: when the model ID exactly matches a models.dev model,
OpenCode still resolves that catalog price, and the model picker shows it. Tiers
left behind replace that catalog price in OpenCode, which bills a request below
the smallest tier at zero; the picker then shows no price rather than a tier's. There
is no tier editor (a maintainer decision). The row's number fields, limits and prices,
are parsed, checked and turned into config in `providers/model-numbers.ts`.

Custom-provider icons are OpenChamber profile preferences, keyed by provider
ID. They are not written into OpenCode config because OpenCode has no provider
icon field. "Default" stores nothing, so the provider's own logo (or the
generic fallback) still shows; `ProviderLogo` reads a chosen icon before trying
provider logos, so Settings, every model picker, the agent status chip, and
the message footer agree. The status chip and footer used to draw the logo
URL themselves, which skipped a chosen icon.

Any provider can also carry an uploaded logo image (`lib/customProviderLogos.ts`,
routes in `packages/web/server/lib/appearance/provider-logo-routes.js`).
`ProviderLogo` draws it first, then a chosen icon, an active extension's logo
(`contributes.providerLogos`, `lib/guests/provider-logos.ts`), the bundled logo,
the models.dev logo and the generic fallback. An upload or an extension's logo
keeps its colours, so it gets no `dark:invert`. While one loads the slot stays
empty at its size, except that a bundled logo stays on screen until an
extension's replaces it, and a failed load or draw falls through to the next
mark. VS Code keeps the guest catalog empty, so extension logos do not reach
it; the phone loads the catalog and draws them like the desktop. A custom provider sets the image in its edit form, beside the icon
picker, and Save applies what the user did there after the provider itself is
saved: a picked file is uploaded, Remove deletes the stored image, and an
untouched field keeps whatever is stored (a logo kept from when the provider
was last configured, or one another client just uploaded). A failed image write
is its own toast and does not reopen the form, whose next Save would store the
key again. Every other provider, and a custom one while
enterprise mode hides its form, sets it in a Logo section on its page, applied
at once. The chosen icon stays the fallback. VS Code runs no OpenChamber server,
so it neither offers the upload nor draws an uploaded logo; it shows the icon.

The "Connect provider" page lists `GET /api/integration` minus the
integrations that already have a connection, MCP OAuth registrations
(`mcp_*`), web search providers (the ones `websearch` lists, and integrations
a plugin marks with `metadata.websearch`, which it lists for search only once
connected), and providers OpenCode already lists (those
connect from their own page); v2's `GET /api/provider` lists only what is
configured or connected right now, so it cannot offer anything new
(`providers/connectableProviders.ts`). Popular providers come first as cards,
in the fixed order of `POPULAR_PROVIDERS`, with a one-line note and a
Recommended pill on the ones the maintainer recommends; every other provider
is a compact row behind "Show all", and the search covers all of them.

A provider OpenCode lists with no model at all keeps a card on the grid while
its integration holds a stored login (Copilot Free or Student): the login keeps
it off the connect page, so this card is the only way to sign out or switch
accounts. Its page is the usual provider page. Building such a provider from the
integration list was rejected, because OpenCode reports the provider itself and
the page then acts on OpenCode's record. A provider with no model and no stored
login, such as a config entry with an empty model list, has no account to
manage and stays off the grid.

The integration list is kept for the app session by
`lib/opencode/integration-catalog.ts`, so the page opens on it without a
loading state. The desktop/web/VS Code app reads it once at startup when the
browser is idle (`hooks/useIntegrationCatalogPrefetch.ts`); the phone layout
and relay connections skip that read, because relay bytes are paid, and read
it when Settings opens. The snapshot is only a starting point: the page reads
the list again on every visit and after every credential write, a read
started earlier never replaces a later one, and a snapshot from another
runtime is ignored.

### Why the model row keeps two IDs

The picker uses the `models` map key. Several keys can route to the same
provider `modelID`, so only the key must be unique. The row shows the key as
Model ID and keeps a different `modelID` in form state without a field for it
(a maintainer decision), so renaming the key leaves the mapping alone. An entry
whose two IDs match has no separate mapping: editing its Model ID changes both,
which is how a user corrects the ID sent to the provider. A save names the old
key in `renamedFrom`, so the server moves the stored fields the form does not
show. The config is written before the API key, so once that write succeeds the
open form takes the written keys as the saved ones: repeating the old
`renamedFrom` after a failed key write could read a new model that took the
freed key.

### Why an edit keeps the stored provider adapter

Two adapters can implement the same API protocol and still load through different OpenCode paths. Replacing a bundled adapter with the form's AI SDK default during an unrelated edit changes the provider the user configured.

### Why a discovered price has no stored baseline

A model added from "Find models" fills the row's price fields from the cost its
gateway declares, but leaves the row's saved baseline empty, so a save writes
that price. Reusing the stored-price path would mark it unchanged and send
nothing, because "unchanged" there means the config already holds it. The
baseline also stays the only source for showing a price: what OpenCode resolved
from the canonical provider is never copied into a discovered row either.

### Why runtime-only MCP rows wait for the config read

The MCP grid adds runtime-reported servers only after the directory's first
successful config read, matching configured servers by name so they never appear
twice. Showing runtime rows earlier would make configured servers flash as
read-only while their config loads; a failed initial read therefore keeps
runtime-only rows hidden until a read succeeds. These rows expose neither open
nor delete because no config entry backs them.

### MCP OAuth

A remote MCP server with OAuth enabled is registered by OpenCode as an
integration (`mcp_<hash>`, `metadata.source: "mcp"`, named after the server)
with `oauth` methods, so signing in is the same connect / status /
complete flow the Providers page runs. `mcp/McpOAuthSignIn.tsx` looks the
integration up by server name in the server's directory (the registration is
per Location) and mounts the shared `providers/ProviderOAuthMethods.tsx`
with that directory. It renders nothing until the integration shows up; a
caller with nothing else on screen passes `onUnavailable` to hear when the
lookup gives up. While the server reports `needs_auth`, the status card
shows its sign-in row, whose button reads "Sign in" so it is not confused with
the header's Connect, which only retries the connection. Once the credential
is stored, the page connects the server again, which is what moves it out of
`needs_auth` or `failed`. The Work status panel's MCP rows start the same
sign-in from their Sign in pill (`chat/work-status/DOCUMENTATION.md`).

A started sign-in keeps its row until it completes or fails, whatever the
status says (`onActiveChange`). A failed one stays only while the status
itself offers a sign-in, so its error never lingers on a connected server.
A sign-in from another machine writes the server's redirect first
(`packages/web/server/lib/opencode/mcp-oauth.js`), OpenCode reconnects the
server and reports `pending` for about a second, and
unmounting the row then cancelled the attempt: the first Connect did nothing
visible and only the second one opened the consent page. The Integrations
catalog keeps its sign-in row the same way.

The detail page looks up the integration for a failed server or a configured
remote server with `oauth !== false`. An absent `oauth` field is included:
OpenCode can discover OAuth without an explicit config entry. The lookup is
scoped to the selected server's directory and stops after 9 reads spaced
750 ms apart, including when a header/token-auth remote server has no OAuth
integration. Leaving the selection discards the result.

### Why only paste attempts retry a lost status read

Only paste attempts back off and retry a lost status read because the user needs
to return from the browser with the redirect address while the server is still
waiting for it. A server reply that says the attempt failed, expired, or is
missing ends the wait immediately because it settles the attempt, as does Cancel.

### Why opening an OAuth server can retry the connection

A separate OpenCode process can save an OAuth credential without updating
the running app's MCP status. The detail page retries once per selection
when an enabled remote reports `failed` or `needs_auth` and its matching
integration has a saved OAuth credential. It waits for the directory's
policy and checks live status again before reconnecting, so a cached
failure cannot restart a disconnected server. Switching the server off, or
any other change that makes it ineligible, while that status read is
pending cancels the attempt. Sign-in and manual retry
remain available if the connection still fails. The grid and other
directories do not retry.

### Why a failed OAuth server's header says "Sign in again"

When the service rejects the stored token (a refresh answered with 403
`access_denied`), OpenCode reports the server `failed`, not `needs_auth`, and
keeps the rejected credential. Connect only sends it again. A fresh sign-in
starts with no tokens (it reuses only the earlier client registration) and
its new credential is the one the next connect uses, so signing in is the
whole recovery; no sign-out call is needed.

So for a `failed` server whose OAuth integration exists
(`useMcpOAuthIntegration`), the header's primary button is "Sign in again" in
place of Connect, and the card shows no second sign-in row: each press mounts
a fresh `McpOAuthSignIn` with `autoStart`. A single method starts immediately
with its start button hidden; multiple methods keep their start controls so
the user can choose one. Test connection stays on the status line for
the other cause of `failed`, a server that was down; it retries with the
stored credential. A `failed` server without OAuth keeps Connect.

The Integrations catalog keeps its sign-in row and labels its button "Sign in
again" for `failed`, gated on the entry's `auth: 'oauth'` so a failed
token-based entry gets no sign-in block. It starts the sign-in by itself after
an install only for `needs_auth`: a first connect that failed for another
reason waits for a click.

### Why a connected OAuth server offers Authorize

A connected transport can expose tools that still require user consent. When
an OAuth integration exists, the detail header offers Authorize unless the
server is `needs_auth`, `blocked`, or already offers Sign in again. Authorize
mounts the status card and the same sign-in flow, even while connected;
completion reconnects the server. Only one sign-in panel is mounted if the
runtime changes to `needs_auth` during that flow.

The Integrations catalog also offers sign-in for connected entries with
`auth: 'oauth'`, labeled Authorize. Its view is mounted by `MainLayout` on web
and desktop, not by mobile or VS Code; those use the shared MCP Settings page.

### Claude sign-in on Usage

Claude usage reads Claude Code's own login on the server machine, which the
Providers page cannot add. When Claude reports not configured and a Claude
provider (`anthropic`, `claude`, `claude-agent`, `claude-code`) has a
connection in OpenCode, the Usage page shows `usage/ClaudeCodeSignIn.tsx` in
its warning instead of the "go to Providers" text. With no such connection the
server never reads the Claude Code login, so the page keeps the "go to
Providers" text: signing in to Claude Code would change nothing. With the
opencode-claude plugin installed it mounts the plugin's `claude-code`
integration sign-in through the shared
`providers/ProviderOAuthMethods.tsx` and re-reads Claude usage once it
finishes. Without the plugin, or when the integration list cannot be read, it
shows the `claude auth login` command, which works in both cases.

### Claude Agent sign-in in Providers

The Claude Agent login is Claude Code's own, on the machine OpenCode runs on.
OpenCode marks its external credential `needs_auth` only in a location where
its login check ran, so the Settings read (another location) can list it as
fine while Anthropic refuses the login. `providers/claudeAgentLogin.ts` adds the
local Claude usage verdict: when that read says `loginExpired: 'claude-code'`
and OpenCode gave the row no status, the row reads "Not signed in to Claude
Code", names the command to run, and the card shows its "Sign in again"
status. The hook also reads OpenCode's own status from the open chat's folder,
where the check does run. A refused OpenCode
Anthropic login (`'opencode'`) says nothing about this row, and neither does
the verdict on the default Claude home when the provider sets its own
`settings.configDir`; OpenCode's status there names the command for that home.
The verdict is the Claude reading the app already holds (Work Status Usage
keeps it fresh); when it holds none, opening the page reads Claude usage once
(`hooks/useQuotaReading.ts`).

A signed-out row has a "Sign in again" button
(`providers/ClaudeTerminalSignInButton.tsx`) that runs the command in a terminal
in the open chat's folder. `GET /api/environment/claude-sign-in` writes the
command, because only the server knows which Claude home the failed login used:

- A home OpenCode names in its message (`settings.configDir`) is passed to the
  server. Without one the server uses the `CLAUDE_CONFIG_DIR` it starts OpenCode
  with.
- The command sets or unsets `CLAUDE_CONFIG_DIR` itself, so user and project
  variables of the terminal cannot send the sign-in to another home.
- The server answers no command when OpenCode runs on another machine, when the
  default home belongs to an OpenCode it did not start, or when the path cannot
  be quoted. VS Code, paired machines and isolated spaces get no button either.
  The row then keeps the written command.

`claude auth login` needs no browser on the server. It prints a link and waits
for a pasted code, so the browser can be on another device.

When the command exits with 0, `recheckClaudeLogin` re-reads Claude usage. If
OpenCode reported the status, it also connects the account anew and removes the
old credential: OpenCode checks the login only then or when a chat fails, and
the row would stay signed out. Connecting makes an account the active one, so
the account that was in use is activated again afterwards.

### Policy-blocked MCP servers and skills

OpenCode drops an MCP server or skill an `mcp.use` or `skill.use` deny names
(the server name or skill id, wildcards allowed) from its own lists, while the
MCP and Skills pages list what the config files and the disk hold.
`shared/useIntegrationPolicyBlock.ts` reads the statements from
`/api/config` (`readIntegrationPolicies`, decided like OpenCode: documents
reversed, last match wins) as `mcp:<name>` and `skill:<id>` resources. It also
takes the legacy `integration.use` statement with that prefix, which OpenCode
decodes into the new actions (since 2.2.3 `/api/config` serves only those), and
no other `integration.use`, which decides providers and accounts. The MCP page marks such a row "Blocked by
policy" and disables Connect and Test. Statements from a connected OpenCode
Console workspace are not in `/api/config`, so a server blocked only there is
not marked.

The Skills page reads the same statements from the skills store. One choice,
"Agents use it" (`skills/SkillUseField.tsx`), answers when agents get a skill:
Automatically, When called (the skill file's `disable-model-invocation` flag)
or Off. A skill's id is its `SKILL.md` folder name, not its display name. Off
writes an exact `skill.use` deny for the id where the skill lives (project config for a
project skill, global config otherwise) and leaves the file's flag alone;
leaving Off removes the exact deny, in either spelling (`skill.use` `<id>` or
the legacy `integration.use` `skill:<id>` an older OpenChamber wrote), from
every config file OpenCode reads for the directory, hand-written ones included. A skill an exact deny turns off
reads "Off" in the sidebar. A wildcard deny is someone else's rule: the choice
is locked, the row reads "Blocked", and the page names the rule and its file.
An allow that decides the skill is named the same way.

### Why one choice and not a switch beside the checkbox

"Run only when called" and "off" answer the same question, when an agent may
take the skill, so two controls let a user set a combination that reads as
nonsense (off, but only when called). One three-way choice keeps them apart
in storage and together on screen.

### Why Off writes where the skill lives and not into a chosen scope

A scope picker would make every user learn how OpenCode orders global and
project policies (global wins) before turning a skill off. Writing where the
skill lives covers the common case with one control, and turning it back on
clears the skill's exact deny wherever it is, so no file keeps a stale rule.

### Switching a plugin off

The Plugins list is the only place a plugin is switched on or off; the detail
page carries no control. The switch records the entry's `plugin:` resource in
OpenChamber's own store, and the config layer of the OpenCode OpenChamber starts
denies it there. The user's OpenCode config is not written, so the TUI and any
external server keep loading the plugin. A switched-off plugin reports what
OpenCode reports for any plugin that does not load: `Not loaded` on the card's
status pill. The pill keeps that wording, and the card never adds a "Disabled"
pill, because the switch beside it already says who turned it off.

The switch belongs to OpenChamber and covers every project of the OpenCode it
starts, while web and VS Code each keep their own. The page description says
that plainly, because a project-scope card suggests otherwise.

When a deny the user wrote themselves blocks the entry, the switch is disabled
and the detail page says under the status banner that a rule in the config
blocks it. The switch also stays disabled until the policy read succeeds, and
while it is failing, because a denied plugin and an enabled one look the same
before the config is read. A runtime OpenChamber did not start, or a store it
cannot read, reports `unavailable`: the switch stays disabled and says the switch
applies only to the OpenCode OpenChamber starts. VS Code renders the same switch
through its bridge; an external OpenCode server (`openchamber.apiUrl`) reports
every row as unavailable because the extension applies a switch only to the
OpenCode it starts.

An allow that OpenCode ranks above the denial makes the denial do nothing, so the
row shows the plugin as on, with the switch disabled and the reason beside it.
The server reports this as `overridden` from the config files it reads and
refuses the change. The grid also treats a stored off as overridden when a real
allow statement decides the plugin in `/api/config`, which is the only view of
system and Console policies. The absence of a deny proves nothing there: OpenCode
applies a rewritten managed file a moment after the write, and the
`OPENCODE_CONFIG_CONTENT` path only at the next launch.

The same delay keeps OpenChamber's own deny in `/api/config` after a plugin is
switched back on. A row switched on ignores an exact deny from that layer
(`opencode.managed.json`, or the pathless `OPENCODE_CONFIG_CONTENT` document),
so the page never tells the user to remove a rule that is ours. `config.updated`
and `plugin.updated` re-read the policies with the plugin list, which also
carries a switch flipped in another client.

Every disabled reason sits in a `SettingsInfoHint` beside the switch. A disabled
switch takes no tap and a native title never shows on touch.

### Why the switch layer is told apart by its document

The page could remember which plugins it just switched on, but that memory is
gone after a reload, and the `OPENCODE_CONFIG_CONTENT` deny lasts until the next
launch. The document a statement came from is in every read. The cost is that a
user's exact deny written into `OPENCODE_CONFIG_CONTENT` by hand reads as ours.

## Skills catalog list

The catalog page lists one source, or every source's search matches, in
`skills/catalog/SkillsCatalogRows.tsx`. From 100 rows on it mounts only the
rows near the viewport, measured inside the settings page's own scroller; a
shorter list renders every row.

### Why a threshold and not a virtualized list for every source

A source can hold thousands of skills: `sickn33/agentic-awesome-skills` has
8,451, and mounting them all froze the page for about 28 seconds on a source
click and up to 47 seconds per search keystroke (#5455). Most built-in
catalogs hold fewer than 60 rows, and a fully mounted short list keeps the
browser's find-in-page and Tab order over every row.

### Why the list waits for the page's scroller

A virtualizer attached before it knows the scroller starts at offset 0 and
scrolls there, so clicking Cursor or a large source on a scrolled page jumped
to the top. The list finds the scroller first, starts from its `scrollTop`,
and holds its estimated height meanwhile, because a list of height 0 for one
render shortens the page and the browser clamps the scroll position.

### Why a row measured at 0 keeps the estimate

A page hidden while the list is mounted measures every row at 0 height. The
virtualizer would then fit the whole list into the viewport, mount all of it,
and re-render without end, so a zero measurement keeps the estimated height.

## Integrations: provider cards

`integrations/IntegrationsPage.tsx` draws one card per source-control provider
and one per tracker the connected server serves, in the registries' order
(`lib/source-control/providers/registry.ts`, `lib/trackers/registry.ts`). No
card names a provider: a provider the server adds (Gitea) appears with no code
here. Source-control cards are left out in VS Code, which uses the editor's own
Git integration; tracker cards exist where the runtime has `RuntimeAPIs.trackers`.

`integrations/SourceControlProviderCard.tsx` takes its name, mark and wording
term from the descriptor. Its body is one `openchamber/ProviderInstanceAccounts`
block per instance of that provider (the default instance stands in until one
is listed), and "Add instance" where the descriptor's settings take an address
(an `instance-url` field) and `instances.multiple` allows another or none is
set up yet. A block offers the sign-in methods the descriptor names *and* the
instance reports available (`capabilities.authenticationMethods`): device
code, personal access token, and the provider's CLI login. When both the
device code and a token are offered, a chip switch (`SettingsChipGroup`)
picks one and only its form shows; it starts on the method an existing
account came from (`oauth` is the device code, `pat` the token), else the
first one the descriptor names. The CLI login keeps its own row. The token
form shows the scopes the descriptor names, literally, under "Create token";
the info hint stays.
Where the descriptor's settings have a `username` field, the token form asks
for a username above the token and sends both (`authSetToken(…, { username })`);
an `http-password` field names the secret an HTTP password instead of a token
(`sourceControlProviderSettings.ts`). Gerrit signs in this way. A settings field
with the id `sshUrl` adds an instance-level SSH address row, saved through
`authSetSshUrl`; Gitea and Forgejo use it when `SSH_DOMAIN` differs from the
web address, and GitLab when `gitlab_ssh_host` does. Its published kind stays `instance-url` so older clients, which
ignore field ids they do not know, still draw the card.
`normalizeInstanceInput` reads what the user typed the way the descriptor
says: an origin or a bare host, HTTPS only (HTTP on loopback where allowed), a
port only where allowed, reserved instances refused.

Invariants:

- A token field is a password input that starts empty, is cleared once the
  server accepts the token, and is never logged; a rejected token
  (`INVALID_TOKEN`) stays in the field with the rejection under the address.
  An instance the server says belongs on another provider's card
  (`SourceControlInstanceOtherProviderError`) keeps the token too, and the
  line under the address names that provider by its descriptor's label.
- An instance's async work is dropped when the runtime switches mid-flight
  (`captureRuntime`), so a late answer never writes into the next server's state.
- A status read that got no answer (`unreachable`, `temporarily-unavailable`)
  shows the error with Retry in the open block and never reads as "Not
  connected" in the card header. Such an answer names no accounts, so the last
  known ones stay listed for display; `connected` is false until a read succeeds.
  Opening the block re-reads such a status once; while it stays open only Retry
  reads again.
  After an activation the server has already saved the selection, so `setStatus`
  takes the activated account id and moves the `current` mark to it.
- The github.com device flow (`openchamber/GitHubComAccountSection.tsx`) shows
  only for a descriptor whose `instances.legacyFlow.kind` is
  `github-com-device`; the instance list under it, titled "Other instances",
  leaves that instance out.
- A descriptor that names a settings field kind this version cannot draw shows
  an "update OpenChamber" line instead of the instance setup.
- Settings search anchors: the card is `integrations.source-control.<id>`, its
  body `.connect`; tracker cards keep `integrations.<id>` and its
  `.add-workspace`, `.mapping` and `.session-comments` anchors, the ids
  Linear's entries always had.

`integrations/TrackerSettings.tsx` is the tracker card: browser sign-in with a
poll that stops when a new or re-authorized account appears, disconnect, and the
account switch where `multipleAccounts` is set. `TrackerProjectMapping` and
`TrackerSessionComments` show where `projectMapping` and `sessionComments` are
set. A tracker that offers no browser sign-in asks for an update instead of a
dead Connect button.

A tracker an extension serves (`ext-<guest id>`, `lib/trackers/extension.ts`)
gets the same card, drawn by `integrations/GuestIntegrationsSection.tsx` under
"Extension accounts" beside the extension's notification channel, and
`IntegrationsPage.tsx` leaves it out of the built-in list. The card takes the
installed extension and its public tracker contribution (`extension` prop) and
reads the connect form from the auth status's `connect` block, never from the
manifest alone: a `user` instance asks for the server address until an account
lives on one (the first connect fixes it, a saved client alone does not, so a
mistyped address is corrected by typing again; `INSTANCE_MISMATCH` says a
second account must be on the same server); `token` auth shows the token form
with the scopes and "Create token" link the contribution names, and a username
where its scheme is `basic`; `oauth` auth shows the client id and secret form
with the redirect URL to copy until the server holds a client (`hasClient`),
then the browser sign-in. A tracker that takes both shows one form at a time
behind a "Browser sign-in / API token" chip group, with one Connect button.
While an account is connected the forms stay closed: Add account (where
`multipleAccounts` is set) opens them with a Cancel beside, or starts the
browser sign-in at once when that is the only step left. An extension's
account name is the person, so the card names it once. Each failure code the connect routes answer
(`TOKEN_REQUIRED`, `TOKEN_REFUSED`, `USERNAME_REQUIRED`, `USERNAME_INVALID`,
`INSTANCE_REQUIRED`, `INSTANCE_MISMATCH`, `UNSUPPORTED_INSTANCE`,
`CLIENT_MISSING`, `TRACKER_UNAVAILABLE`, `CONNECT_SUPERSEDED`, `ACCOUNT_MISMATCH`) has its own
toast (`settings.integrations.tracker.toast.*`), so a refused token is said in
the tracker's name and never as "something went wrong"; a code the card does
not know (`ACCOUNTS_FULL`, `ACCOUNT_NOT_FOUND`, a route's `INVALID`) shows the server's own
sentence. Reconnect on a warned account opens the sign-in for that account
without activating it and sends its id with the token or the browser start, so
the server refuses a credential that signs in anyone else; the browser wait ends
when any account's sign-in time moves, since a reconnected account need not be
the current one. Cancel during a browser sign-in also cancels it on the server
with the start's `attempt`, so a callback that lands later connects nothing. `trackerSettings.i18n.test.ts` holds every key these files name to
the English dictionary. A written-off account
arrives as `connected: false` with the account in `accounts` (`status:
'invalid'`): the card shows the attention line, the server it was on, the
connect form again and Disconnect, which removes it and frees the server. A
tracker whose extension signs in itself (`tracker.login` on the catalog row)
reads its status again each time the card mounts, because the sign-in happens
in the extension and nothing tells the app. It shows the manifest's hint once
an answer reports no account and no card account is listed (a card account
pins the server, so signing in to the extension would not help), the status
read's error instead of the hint when the read failed, both above any connect
forms it also declares, and the service's account (`method: 'service'`)
without Disconnect: that sign-in ends in the extension, so Disconnect appears
only for accounts the card connected. The
card's description names the extension; its title is the tracker's label. The
same card is used by the web, desktop, hosted mobile and Capacitor Integrations
pages (`GuestIntegrationsSection`); only VS Code, which has no tracker runtime,
leaves it out.

### Why the extension tracker card sits under Extension accounts

The maintainer placed it beside the extension's notification channel rather
than among the built-in integrations: everything one extension owns is in one
place, and "Built-in integrations" stays what ships with OpenChamber. The card
itself is `TrackerSettings`, so mapping and session comments read the same.

### Why `{provider}` keys and not keys per provider

The sentences these cards show name the provider through `{provider}` and the
CLI through `{cli}` (`settings.sourceControl.*`, `settings.integrations.tracker.*`),
so a provider the server adds reads correct sentences with no keys of its own.
`openchamber/sourceControlProviderSettings.ts` selects only what really differs:
the description by change-request term and the instance hint by
`allowLoopbackHttp`. `integrations/trackerSettingsCopy.ts` keeps whole sentences
per tracker only where they carry the tracker's own nouns (Linear's workspace
and team), because interpolating a noun breaks case and gender in de, pl, uk
and fr; any other tracker reads the generic account and group sentences.

### Why a method switch and not stacked rows

The sign-in methods used to stack, the device code's Connect above the token
field, so a first visit read as two competing forms. The maintainer chose a
chip switch: the card opens on one Connect choice and the other method is one
click away. A chip group rather than radios because the labels are short and
[Settings controls and layout](../../../../../.agents/skills/openchamber-ui-guidance/references/settings-ui-patterns.md) puts short exclusive choices in chips.

## Magic Prompts

`magic-prompts/` is not an autosave page: each prompt block has its own Save
and reset button. Storage and resolution belong to
`packages/web/server/lib/magic-prompts/DOCUMENTATION.md`.

The page opens on the Global scope. The Project scope edits the project the
Settings project selector names, matched by exact path, so a worktree
registered as its own project keeps its own id. Choosing it never moves the
chat. Saving the built-in text in Global removes the global override; in
Project the same text stays an override, because it still wins over a
different global one.

A failed read or an `invalid` scope shows the error with Retry and no editor,
never editable built-in text. Drafts and writes are kept per runtime, scope,
project and prompt. A context runs one write at a time, because every write
answers with the whole scope and overlapping answers could land out of order,
and a read older than the latest write is dropped. File paths render as their
own `dir="ltr"` element so an RTL sentence never reorders them.

The page is hidden in VS Code (`metadata.ts`).

## Hooks

`hooks/` edits OpenChamber-owned hook definitions, not OpenCode files that
watch themselves. Approved hooks run through the server callback route on the
next OpenCode event, so the page writes toggles and approvals immediately and
edits one hook in a dialog with explicit validation (including the matcher
regex and timeout range). Unapproved hooks stay visible with a warning pill.
Single and bulk approvals show the scope and every command in full. A hook
changed outside Settings loses approval until the user approves it again.

`HooksPage` keeps the User or Project choice above `SettingsMachineTarget`.
Switching projects on the same machine keeps that choice while the checkout
change clears the list and dialogs. Switching machines or leaving the project
resets the choice to User. Each write sends the revision of the displayed
scope. The editor locks its fields during the save. A failed save reloads the
list because the server may have saved definitions before approval failed.
A changed revision leaves the draft available to copy but blocks resubmission.
The user must review the new list before approving again. The page is hidden
in VS Code. Storage, approval, event mappings and limits belong to
`packages/web/server/lib/hooks/DOCUMENTATION.md`.

## Plugin duplicate sources

`plugins/PluginsGrid.tsx` keeps every configuration entry and its editing target.
A discovered package card is hidden when a declaration reaches the same
normalized target through the same switch resource (`policyResource`). A link
to that directory under another discovery path keeps its card even when the
real directory is declared, because its status and switch are its own. Two
discovery records that resolve to the same
directory (a link in `plugin/` to a package in `plugins/`) keep separate cards,
because OpenCode reports status and applies switches by discovery path, so one
card could not show or switch the other. Distinct declarations
and their options remain separate, including declarations of the same target.
Editable local files always keep their own cards and file edit/delete actions,
including files declared in config.

### Why paths determine discovery duplicates

Names can match for unrelated plugins, and OpenCode's runtime list can omit
disabled or not-yet-loaded plugins. Only exact target paths filter discovery;
runtime status never controls card membership. Web, Electron and mobile use the
server's path metadata; VS Code's file-only discovery stays visible.

Discovery records keep their original `absolutePath` for runtime matching and
their canonical `resolvedPath` for duplicate filtering. Resolving symlinks in
the runtime path would lose statuses reported through the original alias.

## Entity shapes: OpenCode 2 only

Every OpenCode entity these pages read and write speaks the v2 shape defined in
`packages/web/server/lib/opencode/DOCUMENTATION.md`, section "Entity routes (v2
shapes)". The server reads v1 files too and rewrites them in place as v2; the UI
only ever sends v2.

| Entity | What the page reads and writes |
|---|---|
| Agent | `system` (the markdown body), `description`, `model` as `provider/model#variant`, `mode`, `steps`, `hidden`, `color`, `request.body.temperature` / `request.body.top_p`, and an ordered `permissions` rule list |
| Command | `template` (the markdown body), `description`, `agent`, `model` with `#variant`, `subagent` |
| MCP server | `type` (required), `command` / `url`, `environment`, `headers`, `disabled`, `codemode`, `timeout: { startup, catalog, execution }`, snake_case `oauth` |
| Provider | `package` with `aisdk:` for AI SDK adapters or a bare bundled OpenCode package, `settings.baseURL`, `headers`, `body`, models keyed by id with `modelID`, `capabilities`, `variants`, `cost.cache.read/write`, `disabled` |
| Plugin | `{ package, options }`, serialized as a bare string when there are no options |

Two consequences worth knowing:

- **Edit the stored entry, never the resolved one.** `AgentInfo` and the model
  catalog are what OpenCode resolved: built-in defaults, global config and live
  session grants are already merged in. Writing that back would bake them into
  the file. `agents/AgentsPage.tsx` and `AgentPermissionsEditor.tsx` therefore
  read `GET /api/config/agents/:name/config` and `…/permissions`, and the
  commands store reads `GET /api/config/commands/:name/config` because the v2
  `CommandInfo` carries only a name and a description.
- **`request` is replaced wholesale.** A PATCH that sends `request` overwrites
  the whole block, so `AgentsPage` merges the fields it owns into the stored
  `request` instead of sending only what changed.

`disabled: true` is not a soft toggle: OpenCode 2 drops the entity entirely, so
no page exposes it as an on/off switch for agents. For MCP servers `disabled` is
the documented way to keep a server configured but inactive, and the page's
"Enable" checkbox writes it.

### Agent permissions

Settings lists hidden custom agents so their files remain editable, renameable, and deletable. Hidden built-in agents stay out of Settings, and all hidden agents stay out of the composer pickers. Duplicate and rename read the stored entry and preserve its `hidden` flag.

OpenCode 2 replaced the v1 `permission` map (`bash`/`task`/`list`/`lsp` keys with
allow/deny/ask per pattern) with an ORDERED list of `{ action, resource, effect }`
rules where the LAST match wins. The user does not think in ordered rules, so
the editor keeps the v1 mental model: one row per tool with inherit / allow /
ask / deny, an arrow showing what OpenCode will actually do for that tool right
now, and resource patterns under an expanded row. `agents/agentPermissionModel.ts`
translates this view to and from the rule list. Because order is part of the
policy, a save edits the stored list in place: changed effects replace their
rule where it stands, removed rows drop theirs, rules the view cannot show (an
`*` action with a resource pattern) pass through untouched, and only new rules
are inserted (agent wildcard first, a tool's wildcard before its patterns, a
pattern last), so decisions for tools the user did not touch never change. The
arrow starts from OpenCode's built-in default, allow, then applies the global
`opencode.json` rules and the agent's
own wildcard, in that order. v1-only keys (`LEGACY_ACTIONS`) are neither shown
nor written back.

Below the built-in tools the editor lists one row per MCP server from the
Settings directory's config (`useMcpConfigStore`), keyed `<server>_*`, which
OpenCode matches against every tool the server exposes. Every configured server
is listed, not only the connected ones, so a rule can be set while a server is
disabled or failing; the live status from `useMcpStore` is shown beside the
name as a hint. A single MCP tool (`<server>_<tool>`) is still reachable
through the custom key input.

### The legacy-format note

Config reads report `legacy: true` when the entity's file still uses v1
spellings, and mutations answer with the `path` they wrote.
`shared/SettingsLegacyFormatNote.tsx` turns that into one quiet line at the top
of the page; the file is never moved, so the note has no action.

## The project page

`projects/ProjectSettingsPanel.tsx` is one project's page, shown by Settings →
Projects (`frame="page"`) and by the sidebar's project edit dialog
(`frame="dialog"`). The header holds the icon, colour and name: the icon opens a
popover with the colour (`shared/SettingsColorField.tsx`, the same field the
Agents page uses) and the symbol or image, and the name is edited in place. Below
it a tab strip splits the rest: General (new-chat defaults, the team file, trust,
plans folder), Actions (a card grid with an editor dialog), Worktrees (setup
commands and a link to the worktrees page) and Environment (not in VS Code).
Identity fields autosave through `useProjectIdentityAutoSave` after 450 ms.
Unmounting flushes the pending valid name. Writes run serially and retain the
latest committed edit during a write, including after unmount, with the captured
project and save callback. Pending snapshots are retained per project when the
mounted panel switches projects, and switching to an unchanged project saves them
at once. A trailing edit reuses a completed icon operation.
Queues for the same project drain in order across editor remounts; other projects
do not wait for them. Queue tails are released after success or failure.
Empty names are never saved. Failed saves show an error toast.

### Why identity saves finish after unmount

Closing the editor accepts its edits, so canceling the debounce or a queued
follow-up would lose the last name typed. The mobile session sheet's separate
editor keeps its explicit Save action. VS Code rejects project metadata writes.

### Why identity queues share a project tail

An upload may finish after its editor closes. A reopened editor waits for that
editor's writes and trailing edit before saving, so an old snapshot cannot
overwrite the newer name. A per-mount saving flag cannot order these writes.

The Settings page also carries Close project in its header. It calls the same
`removeProject` as the sidebar's Close project, after a confirm dialog like the
other removals in Settings: a header button is easier to hit by accident than a
menu item. The edit dialog leaves it out, because the menu that opens the dialog
already holds Close project. VS Code shows no Projects page in Settings: its
projects are the workspace folders VS Code has open.

A project's setup lives in two files: the team's `.openchamber/project.json` in
the repo and the user's own config (`packages/web/server/lib/projects`). The page
shows one list per kind with every entry marked Team or Only me, and
`projects/projectSetupModel.ts` maps each edit onto the file the entry lives in:

- Team entries are edited in place, in the repo file. Nothing is copied into
  the personal file.
- A move between the files writes the destination first, then removes the
  entry from the source. A failed second write leaves the entry in both files;
  the server's merge shows it once. Every edit ends with a fresh read.
- Hiding a team action writes only the personal `hiddenSharedActionIds`.
- When the repo file exists but cannot be parsed, team writes are refused: a
  write replaces the file, so it would drop what could not be read.
- `projects/useProjectSetup.ts` reads with `fetchProjectSetup`, which throws.
  A failed read shows a retry, never an empty list that a later save would
  write back over the files.
- Settings → Projects keeps the page mounted when another project is picked, and a save on the previous project can finish after the switch. The reload that follows a save reads the project the page shows when the reload starts, so the setup the page loads always belongs to the project it shows.

The Settings page keeps its tab in `projects/projectSettingsTabs.ts` so a search
result can open the tab that holds its target (`prepareSettingsSearchTarget`).
The dialog keeps its own tab and starts on General every time.

Project colours are six-digit hex from the same presets as agents
(`lib/colorPresets.ts`), and an image icon takes the colour as its background
(`iconBackgroundForProjectColor`). Projects saved by older builds may carry a
theme key; `resolveProjectColor` in `lib/projectMeta.ts` still paints those,
and the colour field shows them as a selected swatch until the user picks again.

## Appearance: color mode and theme list

`openchamber/ThemeAppearancePicker.tsx` owns the color mode cards and the
theme list; `openchamber/ThemeSchematic.tsx` draws the app on the cards.

- The schematic paints each part with the token the real component uses, with
  `cssGenerator`'s fallback chain and the opacity the component puts on top
  (message text at 90%, the selected session row at 70%, the effort label at
  75%, inline code and its background). A component that changes its token or
  opacity changes the schematic in the same change, or the cards stop showing
  what the theme looks like.
- Colours come from the `Theme` object, never from CSS variables: the cards
  show themes that are not active.
- The drawing follows the device: the phone layout under `isMobile`, the
  desktop layout elsewhere.
- Hovering a theme previews it on the cards and applies nothing. Touch has no
  hover, so a tap selects at once.
- The list keeps the chosen theme in view when it opens, when the tab changes
  and when its column count changes; a scroll that reaches its end goes on to
  the page.
- Imported themes show their delete action in the list at rest, so it is
  clear which themes are imported.

### Why one variant at a time and not both swatches per row

Each row once held a light and a dark swatch with four status dots each; at
thirty themes the list became a wall of dots. A Light / Dark switch shows one
column of choices, the cards above carry the preview, and each row needs only
the theme's canvas and accent.

### Why the list scrolls on its own

Imported themes add up quickly (the catalog, a themes folder). Without a cap
the page below the list moves further down with every import.

## About: the Android app's own update

On the Android app, About shows the app's version with a "Download app
{version}" button while the app's update check offers a newer APK, the same
link as the update toast (`openchamber/AboutSettings.tsx`,
`MobileAppUpdateToast.tsx`). The check button there checks the app build too.
Closing the toast skips that version for the toast only; the button stays
until the version is installed. iOS updates through the App Store and gets no
button. The server's update buttons on the same page name the server or the
desktop app they replace, never the phone app.

### Why the button lives in About and the toast is not shown again

A user who closed the toast already said no to it, so About is a quiet place
to find the update instead of a toast that comes back. A second update item
in the sessions footer was rejected: that item belongs to server updates in
the browser, and a second meaning there confuses both.

## External tunnel

The server treats `managedRemoteTunnelPresets` in a settings write as the complete
set and deletes every saved tunnel and token it does not name. Only adding,
removing and selecting a saved tunnel, and starting one, send the list. Until the
page has read the saved tunnels once, it hides the saved-tunnel list and reads
again after a tunnel type is picked or Retry is pressed, with Start off until that read lands so its
status snapshot cannot overwrite a tunnel started meanwhile. A type saved on the
page stays selected
when a later read completes: while a tunnel runs, status reports the running
tunnel's type, which shows only in the active status. Retry repeats the operation
that failed, so a failed read or stop never starts a tunnel.

### Why hide the list and not show it empty after a failed load

An empty list says nothing is saved, and Create on it would save a one-entry list
that deletes the tunnels the page never read.

## Invariants

### Drafts, selection and policies

- The OpenCode and Library groups each have their own machine picker in their navigation header (`SettingsTargetArea` in `lib/settings/machine-target.ts`): OpenCode's choice drives only the OpenCode pages, Library's drives Magic prompts, Snippets, Skills and the Skills catalog. Until a person makes a choice, both open on the current project, using the owning checkout for a paired-machine session when known. A deliberate Global selection stays selected in that group. Code outside a page names its area explicitly (stores, draft guards, `captureSettingsDirectory`); a page's project selector reads it from `SettingsTargetAreaContext`, which `SettingsMachineTarget` provides. Switching one area keeps the other's machine and drafts. The pickers sit in the header rows, which keep their height, and each header reserves the wider of the two group labels so both pickers get the same room and their names line up; a machine that is not online cannot be chosen, and one that goes offline while chosen leaves its pages unavailable rather than falling back to this computer. Checkout-aware pages keep the project picker in their own toolbar or sidebar so its options belong to the machine named in navigation. Behavior has only machine-wide settings.
- Settings → Usage stays in the OpenChamber group and has its own machine picker, the same trigger and menu, in its sidebar header (`SettingsTargetArea` `usage`). It starts at this computer and, unlike the other two, survives a reload (`openchamber.settings.usageMachine.v1`, kept with its runtime). The sidebar and the page read that machine's usage scope (`stores/DOCUMENTATION.md`, *Usage per machine*). A machine that is not online, or that answered its usage with `needs_update`, a refusal or unreachable, shows the shared machine-unavailable state with usage wording, and Use this computer switches only this picker. Usage credentials (Cursor, exe.dev, ZenMux) and the Claude Code sign-in are set up on the machine that holds them: for another machine the page says so in place of the form, because the hub's policy refuses those writes. A Z.ai gift reset goes to the machine whose usage is shown.
- With no paired machines, the three pickers and their reserved label space disappear. Settings reads the recent session page when machine marks have not loaded yet. Until it answers, a saved machine with no mark stays pending. If the loaded list omits it, its area returns to this computer and forgets that choice, including the saved Usage preference.
- Settings project selection leaves the chat, session list and file tree in place. Provider detail selection is page-local because the chat's provider selection records a manual model choice.
- An agent override without a stored mode keeps its resolved mode, so an unrelated edit cannot turn a built-in agent into a subagent. Choosing the inherited mode again clears the mode override. For an override already on disk that mode comes from the server (`builtInMode`), because the catalog only has the effective one. Clearing the last field or permission rule of an override for a runtime-provided agent asks the server to remove its file or entry; custom definitions keep theirs. `useAgentOverride` owns that request: it names the revision the form read or last wrote, the permission editor writes through it too, and a refusal (the override changed on disk) reads the agent again. A built-in agent id translates to its localized label only when its source was confirmed built-in; a failed source read keeps the folder's last known answer, and an unknown one shows the agent's own name. Duplicating carries the stored permission rules into creation.
- The last agent available to a chat cannot be switched off. Disabled custom agents remain manageable while OpenCode removes them from its runtime list.
- Policy re-reads keep the last successful rules for the same directory. Changing directories clears them before reading, so failure cannot apply another project's rules. Policy-changing controls wait for a successful read.
- A selected skill is discarded as missing only after its list loads, since VS Code can select it before that read. Renaming moves the directory in place to preserve supporting files.
- Snippet editors reset for a different snippet or draft, including a new draft reusing a discarded draft's name. Refreshing the same file preserves edits; an async create selects its result only while that draft remains selected.
- Routing saves serialize against the runtime where the edit starts. Runtime switches drop pending saves; responses replace only idle drafts, and a response that merely trims the current draft leaves typed whitespace intact.
- Routing prefills its initial fallback only from a concrete session-default model. Auto cannot prefill the fallback that resolves Auto.
- Existing `AGENTS.md` content, including an empty file, is authoritative. The stored behavior prompt is a fallback only for a missing file or failed read. Window focus re-reads the file, preserves dirty drafts and carries the exact read content into writes so external edits can be rejected.

### Provider configuration and authentication

- Custom-provider edits start from stored config. Resolved environment variables, headers, generated reasoning levels and certificate PEM text cannot become explicit configuration through an unrelated edit.
- Provider creation writes the user layer; editing writes the winning existing layer in custom, project, user precedence. Catalog-only providers cannot acquire config editing from matching package or URL metadata alone.
- Custom-provider config precedes key storage. OpenCode's watcher registers the integration asynchronously, so key storage briefly retries only "Integration not found".
- Clearing saved reasoning levels sends an empty list; new rows without levels omit the key. Protocol changes rebuild levels because request overlays use protocol-specific spellings.
- Unchecking an image model writes `chat` explicitly because the server merges over the saved `image` type.
- Certificate and private key are submitted together. Passphrases retain exact bytes, and an unknown stored certificate stays untouched until the user edits its fields.
- The custom-provider form hydrates once per provider ID, so parent refreshes preserve in-progress edits.
- OAuth status, completion and cancellation keep the location client that starts the attempt, even when the app changes project.
- OAuth runs one method at a time and cancels abandoned attempts, including starts that complete after unmount. Auto-start runs once per mount so renders cannot restart a cancelled sign-in.
- A pasted redirect URL settles an auto attempt through its existing status poll. A rejected URL leaves the attempt waiting for another paste.
- Claude Code's CLI opens its own sign-in browser. Its integration URL is informational, so opening it again adds an unrelated documentation tab.
- Integration forms evaluate conditions in declaration order against active preceding answers. Hidden answers cannot reveal later fields, and hidden fields and blank optional fields stay out of the payload. Methods without a form receive no answer object.
- Integration defaults fill fields the user has not edited after catalog refreshes. The custom-value sentinel uses a NUL prefix to stay distinct from integration options.
- Successful credential writes may temporarily mark a provider connected until authoritative integrations arrive. Account switching waits for the server because it owns the active credential.
- A provider routes through one integration. Credentials under another integration stay removable but cannot be selected for that provider; environment-backed credentials cannot be removed here.
- A single usable account has no Use action. Its Active mark still distinguishes it from other unusable stored accounts.
- Automatic account switching is opt-in per provider because another account can intentionally belong to work. Updates start from the latest stored list to preserve other providers' choices.
- Provider-policy warnings require a successful policy read. That read includes a connected Console workspace's config document, so a read without a `provider.use` deny is a definite claim that policy is missing.
- Disabled providers remain reachable because OpenCode omits them from its live list. Source-read failure removes only the Project chip, and uncertain credentials never hide a configured custom provider's model editor.

### MCP and source control

- MCP saves carry OAuth fields without editors unchanged because the store rebuilds the entire block. Snippet import accepts v1 and v2 and emits v2; a v1 timeout becomes execution timeout, while startup applies only to local servers.
- Command import uses paste events because direct clipboard reads can be denied. Only a whole-field single-command paste is split into arguments; partial pastes remain ordinary editing.
- MCP integration matching uses source and server name because OpenCode owns its registration hash. Lookup retries cover registration completing after the first list read.
- Runtime MCP status outranks store diagnostics. Policy-blocked servers use the page's blocked state because earlier runtime status is stale.
- Web-search choice is locked when project configuration overrides the file Settings writes, since a write would immediately appear to revert. Configured providers no longer offered remain named so a missing plugin or typo stays visible.
- Failed account-list reads preserve an identity's stored account. Only explicit selection changes it; public author writes leave private migration fields to the server.
- Managed SSH references stay opaque and display only safe labels. Mounting preserves the saved key; a runtime switch clears a reference belonging to another machine.
- SSH key fields are omitted for other transports. Transport authentication and commit signing remain independent.
- The Git identity editor stays mounted between opens. It reads the stored profile each time it opens and works on that copy, so a store update while it is open leaves the user's edits and stored account in place.
- Re-authentication adds a credential because existing bindings must keep their original credential. Short handles appear only when otherwise identical rows need distinguishing.
- Stale-address and questionable-account grants remain unresolved in the endpoint editor. The System identity uses effective bindings and reaches every remote through machine Git.
- Submodule and LFS grants require an identity with an account and transport, excluding legacy identities without them. The repository identity is proposed only for its own instance, including a separate SSH host; another host requires an explicit choice.
- Instance capabilities reload when descriptor identity changes. Account summaries prefer the acting account because the first account is arbitrary across instances.
- CLI accounts apply only after an explicit switch. A saved CLI switch with no available account row remains reachable separately.
- Tracker mappings reload on account change because containers belong to the account. Browser sign-in waits end on leaving the card, so a first successful status read cannot cancel a running wait.
- Tracker session comments start off because they publish to other people. The server applies the switch to completion and failure comments too.
- Extension-channel read failure preserves the last list. Approval and pause changes re-read it because they change which channels exist.

### Desktop, models and status

- Either desktop restart action (the network section's Save + restart, Restart now under a changed app option) writes every pending restart draft together. Invalid network drafts block restart so another section's restart cannot discard them. Restart now appears only under the option that changed, so a section at rest shows no disabled button.
- The Server section exists only while the desktop server runs as its own process; otherwise Start at login stays in Desktop app. Its status says loading, running since, restarting, not responding or unavailable, and an unanswered status read is "unavailable", never "running".
- Keep computer awake saves the mode through Electron IPC. The picker shows the new value immediately and restores the previous value if the save fails.
- The network password is write-only and omitted when unchanged. LAN access requires a valid password draft, and enterprise restrictions remain server-enforced.
- Global Mini Chat and Quake combos participate in in-app conflict checks. Replacement releases an in-app binding only after the global combo is stored, preserving the working action on failure.
- Releasing a global combo stores it as unassigned because clearing the setting restores its default and takes the combo back.
- Shortcut recording suspends the registry and cancels armed sequences because window capture dispatches before field handlers. Recorded Escape stays in the recorder rather than closing Settings.
- Global shortcuts allow one chord with all 4 modifiers and a key. In-app shortcuts allow sequences with a smaller simultaneous-key limit. macOS Control and Command remain distinct; `mod` means Command there and Control elsewhere, while non-macOS Meta is `super`.
- The reset dialog stays mounted when its trigger disappears after reset so it can finish closing.
- Saving the OpenCode path, the shared-service switch and Restart block each other because each restarts OpenCode. A path counts as saved once it is on disk, whatever happens to the restart; a failed write keeps the edit open. The path's Save and Cancel are always laid out so the first typed character moves nothing. Saving from the keyboard returns focus to the field, or to Save after a failed write, unless the user moved on, because the pressed button was disabled and then hidden. If the shared-service switch cannot write its old value back, it keeps showing the new one, which the next start uses.
- Binary selection owns OpenCode restart because other configuration is watched live. Process environment changes reach OpenCode on restart and Git, terminals and project actions on their next run.
- Project environment never reaches shared managed OpenCode because it serves every project. A changed environment command runs immediately to expose its result.
- Saved secrets (General and a project's Environment) list names only and add, replace or remove them with masked fields that need a value that isn't blank, as on the agent's card. The server's `canSaveSecrets` decides whether the value fields show: over plain HTTP from another computer a note takes their place and removal still works, because the server refuses a value there and the window cannot tell a proxy in front of it from a direct connection. A phone or desktop window whose saved connection has a relay keeps the fields there and saves the value over the relay alone (`sideRelay`, `lib/relay/DOCUMENTATION.md`, *Side relay*); the answer that comes back over the relay says `canSaveSecrets: true` for the relay, so `environmentApi.ts` keeps `false` for the list, whose own route still takes no value. That answer holds for one connection: `environmentApi.ts` captures the runtime URL resolver and relay tunnel with it (`secretRoute`), a PUT that carries a value passes it to `runtimeFetch` as `isCurrentVisit` so the value is never sent on a newer connection, and refuses redirects, so a proxy cannot send it on to another address, and both sections ask again on `subscribeRuntimeEndpointChanged` while the list closes any open value field at once. Until the server answers, neither the fields nor the note show, so nothing swaps under the cursor. The editor checks names and values against the server's limits in `variables.ts` (a secret follows the agent's card) and shows the server's reason when a save is refused. Add sends `onlyNewSecrets`, so a name that is already saved, also one saved since the list loaded, keeps its value: a toast points to Replace value and the list reads again, so the row is there to replace. A project's section is keyed by project, so a save or command run that answers after switching projects lands in an unmounted instance instead of the next project's list. Within a section, `useAnswerOrder` (`hooks/DOCUMENTATION.md`) drops an answer that may be older than what the list shows and reads again right after a save whose own answer it dropped, so the list never goes back to an older state, a request that never answers hides no later save, and every save and command run goes out when the user makes it; an answer from an earlier connection never shows, the save status returns to idle only when none of the section's saves is in flight, a read that fails while the list on screen came over the current connection keeps that list and its drafts and shows the load error as a toast, and nothing is read or run after the section closes; a re-read replaces the command field unless the user has edited it, so an empty field never offers a Save that would clear the saved command. The editor drops what was typed for Add and Replace whenever the window's endpoint changes, so a name or value typed for one server is never saved on another. It offers no Replace for a saved name Settings could not save itself (a secret name over 64 characters from before the card's rules); Remove stays. Until the first read answers, the list area keeps one row's height and shows nothing, so neither "No saved secrets yet." nor a jump appears before the list. A server that answers without `canSaveSecrets` is an OpenChamber from before this check: the value fields stay closed and a note asks to update it, instead of the plain-HTTP note.
- Passkeys are web-only because the other shells do not display the login screen. Capacitor uses native notification permission, suppresses focused notifications and uses generic notification text.
- The Notifications page offers two classified events beside Agent completion. Their controls and templates are absent in VS Code, which has no server classifier. The classifier setup note tells which provider reads a turn, and the organization policy can disable both events.
- Classification, goal automation and per-session warming require an OpenChamber server. VS Code offers OpenCode's global warming and renders existing goal state.
- Unavailable classification shows the server's effective safety-mode and goal-checker fallback without erasing the saved choice. Administrator-pinned endpoints remain read-only; empty custom-endpoint keys keep the saved key, including draft tests.
- Server-persisted language survives lost browser storage and reaches other clients. Enterprise font previews show the effective system font where a stored font needs a CDN.
- Session defaults preserve a chat's manual model and an explicitly selected agent's pinned model. Offered choices require verified credentials and the live catalog.
- The Session title model is an OpenChamber setting (`titleModelOverride`, `titleModelVariant`), never a write to the user's OpenCode config. New sessions get it only from an OpenCode that reads OpenChamber's managed config, so with any other plugin delivery the row says the choice covers Rename with AI alone. VS Code has neither, so the row and its search entry are absent there.
- Thinking levels belong to their model and reset on model change. Clearing the goal-model picker explicitly returns to the small model.
- Walkthrough models exclude only an explicit lack of structured output; missing metadata keeps a model eligible because the catalog omits capabilities for working models.
- A memory-organizing model missing from the catalog stays named. A removed browser-provider extension shows the built-in provider because the server already falls back to it.
- Memory refresh follows the persisted setting write; refreshing on the optimistic toggle can read the earlier disabled state and leave the tab hidden.
- Compaction rollback restores only fields untouched by newer writes. Hand-written values outside the offered steps stay selectable so the saved choice remains visible, and stay listed after another pick: Base UI Select answers a vanished selected item by reselecting its initial value, which wrote Default over the new choice.
- The compaction threshold shows the share of the window used, matching the context meter, while OpenCode stores the share kept free, so the field converts and keeps the stored precision. Default carries no percentage: OpenCode keeps 15% free but at least 16K tokens, so the point depends on the model's window. Other value… swaps the dropdown for a number field in the same place, which leaves no second control with a pending draft and keeps the dropdown showing only the value in force. The dropdown stays mounted and hidden meanwhile: a menu unmounted as it closes returns focus outside the dialog, which closed the field at once. The field compares edits with the value it opened with, so a save that fails while it is open never makes an untouched field write.
- Retention fields remain editable with automatic cleanup off because manual cleanup uses them too. The In work block never includes archived sessions.
- Message-search status reads continue beyond an initially settled answer after a switch because the debounced save can start indexing later.
- Voice keys stay on the server. Dictation cleanup starts off because it sends text to the small-model provider, and without that model the server retains the transcription. Voice pickers share install state and list installed models plus the default; dictation displays the server's choice when no saved model is available.
- A voice model's download percentage takes the place of its size so the row keeps its layout.
- The local voice picker searches the full speaker bank and saves model and speaker IDs. Reopening settings preserves legacy speakers. Supertonic 3 requires accepting the linked OpenRAIL-M terms before each installation. Keep the acceptance control beside its download in Voice settings; playback never prompts for consent.
- Voice input and Assistant voice share a single model status request. Each card opens its own provider settings and searchable model list. Mobile uses the settings header to return to the cards. Conversation speaks independently of message playback, so both pickers remain available when playback is off. Settings search and direct jumps open the matching screen before locating the control.
- A custom speech server that lists its voices gets a voice dropdown ending in Custom…; a server without a list keeps the text field. The saved voice changes only when the user picks or types one, so a voice missing from the list shows as Custom… with its value. Typing in the field keeps it in Custom mode until a listed voice is picked, and a list that arrives while the cursor is in the field keeps the field, its text and the focus; the dropdown appears beside it. A failed read names its reason in the line reserved under the field, and a Retry that clears the line hands focus to the voice control. The list is read for a finished address only (on open, when the URL field loses focus, on Enter); whether the stored key goes along is the server's decision (`packages/web/server/lib/tts/DOCUMENTATION.md`). A list longer than 100 voices uses `LongVoicePicker`, with search and rows mounted as it scrolls; its Custom… item stays in view.
- Usage panels show only their provider's error, so Console budgets survive a failed Go usage read. Balance-only windows omit percentage bars and used captions because they report no usage share.
- Usage reset times follow one preference: absolute clock times by default, or the time left before the reset when the user picks it under Settings → Usage. The countdown stays on the shared minute ticker and falls back to the clock time once the reset passes.
- Settings names the Go credential next to its meters and the Console workspace next to its budgets. The two reads can use different accounts when the Go reader falls back to a key.
- About separates app, connected-server and OpenCode updates. A latest-version toast waits for every relevant check and never follows a failed one. Only the newest connected-server check's answer is kept, so an older one that answers last cannot replace it. Failed checks keep prior status, and authoritative running versions replace temporary installed-but-not-running state.
- About offers upgrade commands only for package-manager installations. Update notes cover the offered release range; a stable release offered to Canary has only that release's notes.

### Extensions, plugins and catalogs

- Only local desktop extension installation hands the server a path. Web and remote desktop upload archives; file drops suppress browser navigation.
- Extension updates serialize so failures leave completed updates intact. A runtime switch ends the batch, and increased capability requests wait for review.
- Declining a new extension removes it; existing extensions may stay pending. Changed credential grants require approval again, and approval cannot override enterprise refusal.
- Clearing a plugin's options sends an empty object, because the server keeps the stored options when the field is absent.
- An MCP import reports `oauthEnabled: false` when the snippet has no `oauth` key, so only a snippet with client fields turns OAuth settings on.
- An extension's sign-in poll stores a new status object each time. The card copies the settings only when their content changed, or typing is lost, and copies them after a save too, because a saved secret is absent from the public settings and its field has to clear.
- Plugin pending state is per row so one response cannot enable another writing row. Control entries cannot acquire package options or file actions; discovered package directories remain OpenCode-owned.
- Exact plugin pins update through npm; reinstallable names, ranges, tags and Git targets update through OpenCode. Runtime matching keeps package strings verbatim and resolves relative local paths against their declaring config file.
- A failed plugin revision outranks a still-active older revision so its failed update remains visible.
- Failed catalog-list reads disable mutations because an assumed empty list would overwrite other sources. Only identities with their own credential change cloning; System transport uses ordinary Git setup.
- Catalog skill paths already include their source subpath. View on GitHub encodes each path segment as listed, including spaces at either end and URL delimiters within names.

### Isolated spaces and remote connections

- The host owns the isolated-space switch and idle timeout. Timeout fields commit whole edits because each digit would otherwise broadcast an intermediate value to running spaces.
- Switching isolated spaces off retains files and asks first when spaces run or their count is unknown. Unregistered-project spaces stay reachable; failed reads cannot claim there are none.
- Unreachable places retain last-seen spaces without reporting zero. Changing the configured machine re-reads places because routing changes with it.
- Place disk polling runs around observed image downloads and stops on read failure. Bounded settling reads after completion let Docker's disk inventory learn the image size.
- Place cleanup is unavailable during image download because the host refuses it. Failed download-status reads stop polling and expose the failure rather than leaving a spinner running.
- Opening SSH switches the runtime to the forwarded URL. Navigating to the remote UI changes the trusted origin and prevents the desktop shell from reconnecting a dropped tunnel.
- SSH confirmation stays in the page's dialog focus tree because native confirmation can leave Electron on Windows unable to accept text. Leaving the form abandons the operation, including unresolved password persistence.
- Pairing uses identical device metadata across transports and deduplicates re-pairing by install ID. Direct candidates precede relay in payload order to avoid relay cost where direct access works.
- Relay redemption uses a temporary tunnel and never persists its admission grant. Saved hosts keep every offered transport and the shared token so home-network access can fall back to relay elsewhere.
- Re-importing pairing updates the matching server record. Renaming preserves relay credentials and learned addresses; relay-only transport changes require fresh pairing.
- Pairing auto-close requires successful reads that first see the session and later see it disappear. Failure retains the list; only a matching redeemed client produces a success notification.
- Device labels name this server's device-list entry; exported connection labels name the issuing server. Dense pairing payloads use high-resolution QR output with low error correction.
- LAN availability comes from the server bind address, with browser-origin guessing only after read failure. Publishing a remote server to its network requires its UI password.
- Machine links let the browser try LAN addresses without guessing its network. Link-local addresses are unavailable, and loopback links require a browser on the hub computer; the Capacitor app's local page does not identify its hub.
- Only reconnecting SSH status runs the stuck-state clock. Saved-host probes run per list identity, hidden pages pause polling and relay-conflict failures retain the last state.
- A running tunnel's port belongs to its identity, so changing the configured port requires a different tunnel even if its mode is unchanged.

### Shared controls and project editing

- One `busy` flag can lock several actions, but only the control that started the work shows progress. `BusyButton` owns this for page actions: a press owns the work when its handler sets `busy` before returning, a handler that asks or reads something first must return its promise, and a form's submit button passes `pending` (`usePendingWork` follows the form's promise). A press that started nothing, or work that has finished, passes no claim on to the next run. The claim is settled during render, because the press and the caller's `busy` arrive in one update; an effect would paint a frame of stale progress. A control that starts no work, such as Cancel, stays a plain disabled `Button`.
- Source-control account actions and managed SSH keys follow the same rule by key, since their rows come and go. A runtime switch ends the locks and progress of work for the old server, whose answers no longer report back.
- `SettingsCheckboxRow` is a switch for a setting that applies at once, and `control="checkbox"` for a value that waits for Save or for picking several items. The whole row is a pointer target for its control. A press on a nested link, hint or button belongs to that element, and so does one from a popup it opened, which React bubbles although it sits outside the row.
- Card menus and switches are siblings of the navigation button to avoid nested interactive controls. Checkbox descriptions with links remain outside the clickable row.
- Header actions wrap before starving the title. The first rendered section has no leading gap or rule even when earlier platform-specific sections render nothing.
- Select caps use the scaled control font in `ch` because typography scaling leaves root `rem` unchanged. Number steppers also reserve button space and keep intrinsic width so increment buttons cannot stretch unevenly.
- Full-width field rows stay in full-width sections; half-width columns use stacked labels because a fixed label column overflows them.
- Disabled-row explanations stay readable because they say how to enable the option. Required warnings stay visible because touch users cannot be expected to long-press.
- Info hints and disabled-option tooltips own trigger click handling so Base UI's trigger-press close cannot undo a touch opening. Disabled buttons use wrapper triggers, and popup links retain their clicks.
- Dragging closes row tooltips because they can consume Escape needed to cancel keyboard dragging. Mobile project selection uses the bottom sheet because select popups cannot scroll long lists within the viewport.
- Theme preview controls use divs because the app's button SVG rule clears shape fills. Light-theme selected options use canvas color because elevated colors are darker there.
- Theme list padding and scroll padding match edge fades so focused edge rows remain readable. Keyboard navigation has one tab stop and transfers focus after deletion; a missing stored theme uses the app's first-theme fallback.
- Theme search ranks substring matches by prefix and word prefix because fuzzy matching returns unrelated names. Theme import reserves a partial-result line to keep its footer in place.
- Project icon popups portal into Settings dialogs to remain inside their focus trap and stacking context. System file pickers sit outside popups because opening them closes the popup.
- Project identity refresh follows the store only while clean. Selecting a symbol removes an image because the sidebar gives images precedence.
- Custom worktree creation commands stay personal because they name machine-local tools. Worktree mutation lists are invalidation signals; the panel re-reads its authoritative list from the server.
- New-setting badges use the Settings device context and stay hidden outside it so navigation cannot announce unavailable controls.
- Disabled subcontrols retain layout space so toggling them cannot resize dialogs or move neighboring rows.
- Project setup's personal-only mode omits team setup commands but retains team teardown commands. Moving notes and todos between local and repository storage delegates entry migration to the server.
- Model-picker Auto appears only for selections processed by routing. Routing categories and fallback selections require concrete models, and compact model triggers retain an accessible name when their visible name is hidden.
- The phone's workspace tabs are device-local and keep at least one visible tab. A Settings page's plain title remains a screen-reader and focus target when the phone header already names it.
- The floating Settings close button reserves clearance in the content scrollbar so scrollbar interaction remains reachable.

### Why Jev has a dedicated page and not an OpenCode provider editor

Jev answers OpenChamber classification requests and the server owns its selection and keys. A dedicated Gemini key enables Jev without enabling Gemini chat models.

### Why settings links use text color and not the accent

Underlining identifies links while the accent remains reserved for primary actions. Hover and focus strengthen the underline.

### Why a custom voice is a Custom… item and not a combobox

No combobox primitive exists. A Custom… item keeps blends like `af_bella+af_sky`, voice profiles and servers without a list working, beside a plain dropdown for everyone else.

### Why the voice-list line wraps instead of truncating

The line has a reserved one-line slot, so the common messages move nothing below it. It wraps because a phone has no tooltips and two of its messages are the fix itself (an environment variable, the address form); a longer message appears only after the user typed that address, below the field they typed into.
