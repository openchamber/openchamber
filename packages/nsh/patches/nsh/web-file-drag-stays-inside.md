# web: a file drag over a drop receiver's own views does not leave it

Between two views of one receiver the browser sends `dragenter`, then `dragleave`, and the next `dragover` can come more than 50 ms later. `installFileDrop` waited 50 ms for a `dragover` after any `dragleave`, so the receiver got `onFileDragLeave` with the file still over it. A receiver that draws an invitation over itself then removed the element under the pointer, and a drop there reached nothing.

A `dragleave` whose `relatedTarget` is inside the root no longer starts that wait: its `dragenter` already told the new receiver.

Run `node --test crates/nsh-platform-web/web/file-drop-browser.test.mjs` on the materialized engine, with `chromium` on the PATH.
