# Projects

- `directory-explorer-host.tsx` supplies the Add project dialog. `lazy-dialogs.tsx` loads it and the New worktree dialog on first open.
- `follow-active-project.ts` (`followActiveProject`) moves the native session list to the projects store's active project. Adding, closing, switching and restoring a project all only write the store; no caller switches the native list itself.
- `project-settings-support.ts` and `mobile-project-edit-host.tsx` supply the project settings dialog and the phone's Edit project.
- `opencode-projects.ts` (`opencodeProjects`) reads the projects OpenCode itself knows, empty until they load. The archive and a chat's Move use them to find a session's project.
- Project glyphs, colors and uploaded images are drawn by `ui/project-picture.tsx` for every project mark that is not given its own.

`app/live-props.ts` hands a hook's result to a dialog as props that stay live one by one. Spreading the result copies its values once, which froze the dialogs or made them mount again on each change.
