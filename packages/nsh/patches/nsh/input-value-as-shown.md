# Input: a value the field already shows is not sent back

Not upstream yet.

JS can hear two edits of a field in one turn. It then sets both texts, one after
the other, and the older one differs from the text the core has. The core sent
the newer text again, with the edit count JS had heard. If the user had typed one
more letter by then, the platform took that value for stale and dropped every
selection of the batch with it, but still ran `insertText`, at the caret. In the
composer an early letter then landed one to three places late.

While a value waits for the commit, the core now keeps the text the field shows.
A value that comes back to that text, or that an edit replaces, is not sent. A
value the app changed still is, and so is every value of a new view. A changed
value that is stale still drops the selection set with it.

The rule sits in the core, so it holds on every platform. The mounters are
unchanged.

Run `loop engine-test nsh-core --features shader,declarations --lib an_input_value_js`
and `loop engine-test nsh-engine --test engine a_selection_after_two`; the second
runs an app's JS. Both fail without the patch.
