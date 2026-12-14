# Build nsh-testing for the web dev host

`nsh run --target web` links `nsh-dev`, which depends on `nsh-testing`. In 0.9.0, `Screen::chain` is compiled only off wasm32 (`#[cfg(not(target_arch = "wasm32"))]`), while `Screen::hit_pointer_for`, compiled on every target, calls it. The web dev host therefore fails with `E0599: &screen::Screen is not an iterator`.

`chain` is plain Rust over the screen's own node map. Remove its `cfg`, so it compiles wherever its caller does. Native targets are unchanged.
