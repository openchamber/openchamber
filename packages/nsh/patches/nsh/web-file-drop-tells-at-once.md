# web: a file drop is told before its files are read

The browser hands over a dropped file's bytes asynchronously, and `installFileDrop` sent nothing until all of them were read. For a large file the receiver kept its drag look for seconds, and it could not tell what was current when the files were let go: a server switched during the read received them.

At the drop, a receiver that hears `onFileDragEnter` now gets one with `FileDragEvent::reading`, a non-zero id, and then `onFileDragLeave`. `FileDropEvent::reading` carries the same id once the files are read. Native drops arrive at once and keep 0. If the view goes away during the read, as a list row does on scroll, the nearest receiver around it that is still there gets the drop. With none left no drop follows, so a receiver releases what it holds for that id when it unmounts.

`FileDropZone` in `openchamber-native` turns the first event into `onReading` and puts the id in `onFiles`, the pair a native `readInBackground` read already has. The file tree's rows sit in its root zone, and `file-tree-drop.ts` finds the folder of the drop by that id.

Run `node --test crates/nsh-platform-web/web/file-drop-browser.test.mjs` on the materialized engine, with `chromium` on the PATH.
