# Restart the web dev page for a full bundle

In-place patches still use `hotUpdate`. A release-mode rebuild or an update that cannot apply in place sends a full bundle. The browser player used to make a new Rust engine and JavaScript realm in the existing Wasm instance. Rust thread locals in linked UI sets survive that restart. The crash in OpenChamber's Settings and chat comes from a cached `PermissionAsks` signal: its slot and generation matched the replacement graph, where that slot had no value. The same stale slots can also alias unrelated live values.

A full bundle in an interactive development host now reloads the document without the app's leave prompt. The dev socket reconnects and receives the latest complete bundle; the newly instantiated Wasm owns fresh Rust thread locals and wasm-bindgen state. The test host keeps its current transport and uses its existing in-page startup path. Native Linux and macOS create a new engine thread for a full bundle and use the existing thread for in-place patches, so the web-only reuse of thread locals does not apply there.

`node --test --test-name-pattern="full dev bundle" crates/nsh-platform-web/web/nsh.test.mjs` covers initial startup, in-place updates, full-bundle replacement, and test bundles on the same player.
