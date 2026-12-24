# web-bridge-accounting-after-input

In a page, the accounting of the values Rust holds (`Values.collect`) waits while the person acts.

An accounting walks every reference between Rust and JS, so it is as long as the app is large. It kept to a twentieth of the page's time, which for a large app still meant a stop of tens of milliseconds every half second or so, also between a press and what it opens.

A due accounting now waits until a second has passed since the last press, key or wheel, and runs at the latest 10 seconds after it was due. Without input it runs as before: a value caught in a cycle between JS and Rust is only released by a garbage collection that ends between an accounting and the next call into Wasm, so a page that is always busy, as one that streams replies is, must keep its accountings.

The app runs in a hidden same-origin frame, so the listeners sit on the page that holds it as well.
