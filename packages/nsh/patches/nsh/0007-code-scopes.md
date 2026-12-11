# base: Give apps the scopes the built-in highlighting reads code by

A chat composer shows the code blocks of the message being typed, in an `Input` whose `decorations` color ranges. The colors are the app's, and `TextView` and `Editor` keep what they read to themselves, so an app would link syntect and its syntaxes a second time.

`CodeScopes` reads code line by line and gives each piece's TextMate scopes. It is the state between lines, and comparable: an app that keeps one per line reads an edited block on only until it meets the one it had, so a key costs about a line.

```rust
let mut scopes = nsh_base::CodeScopes::new("ts")?;
scopes.line("const a = 1;\n", |range, scopes| { /* "storage.type.js", ... the innermost first */ });
```

For OpenChamber: `ext/openchamber-native/src/code_fence.rs` colors the composer's fences with it.
