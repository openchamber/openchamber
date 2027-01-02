# Scenes of the settings fields

`fields.ts` names every field `PUT /api/config/settings` takes. The search of `parity/prepare.ts` keeps a request only when it reaches new code of the old server, so a field that shares its code with others can be missing there. Run it with `daily.sh fields`. The results are in `reports/settings.md`.

- The first value of a field is never the one a new profile has, so a lost field shows.
- One server plays a group of 24 fields, because a start costs more than all of its requests.
- `usageModelGroups` has a scene of its own because a model group without a value ends the whole request with 500. `projects` and `activeProjectId` act on each other.
- The fields in `alone` open the server to others or end what runs.
- The `alone` scenes do not compare the general socket after the restart. Whether a shared OpenCode is there to join depends on the machine.
- `field-foreign` sends what the old server takes from nobody: computed answers, state of one window, what the desktop app writes itself, old names and unknown names.
- Skipped files hold random names or what the server prepares for OpenCode. Other groups compare them.
- In `field-news` a window knows its own save by the `client` name it sent, and the general socket stays silent.
- `isolatedSpacesSshHost` names the machine by number. With isolated spaces on, both servers connect to it, and a name would be asked of the network.
- The general socket greets a client after a restart when the server is up again. Whether that falls inside the scene depends on the load, so the greetings are not compared. Any other event there still is.
