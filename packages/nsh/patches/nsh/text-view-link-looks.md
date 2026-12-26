# base: Let an app tell the links of a TextView apart

A chat shows a site's icon before a web link, a file it knows as a link that
opens the file, and an install link as a button. `TextView` drew every link
the same way, and an app could only change one by reading the document again
with a plugin, which gives up the incremental reading of a streamed text.

A Rust view above a `TextView` can now provide `TextViewLinkLooks`. It is asked
for each link, given its URL and text, and answers with content before the link,
content in place of it, or the app's own press. A link with the app's press
takes the new `appLink` part after `link`. It keeps its address, so in a browser
the middle button opens it, its menu is the link's and a formatted copy has it.
A primary click is the app's, with a modifier key held too: a file named in a
chat opens as a file. A new internal property, `HrefModifiedPress`, tells the web
player so. Other links still leave a click with a modifier key to the browser.

The content before a link takes no presses and is not part of the selection.
What the closure reads makes only the rows with links again. Without the
context nothing changes.

Tested: `loop engine-test nsh-base --test base text_view`, `loop engine-test
nsh-core --features shader --lib a_links_href`, and `node --test
crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine.
