# web: The scroll tests reach the engine they stand in for

Seven tests in `web/scroll.test.mjs` ask whether the page still moves (`animating`). They fail in the published 0.9.0 too. `testStep` asks the engine through `call`, which the tests replaced with an empty function, so every answer was "the engine trapped". Their `call` now runs what it is given. The runtime is unchanged.

Run `node --test crates/nsh-platform-web/web/scroll.test.mjs` on the materialized engine.
