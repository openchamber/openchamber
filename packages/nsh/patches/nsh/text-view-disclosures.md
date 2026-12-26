# Read disclosures where other HTML is text

React shows `<br>`, `<b>` or `<p>` in a chat reply as the tags they are, and
still folds `<details>` with a `<summary>`. TextView had `html`, all or
nothing. With `html: false`, the new option `disclosures` reads those
disclosures as React's `remarkDisclosures` does: found in the source, the
summary and the body Markdown of their own. Without it nothing changes.
