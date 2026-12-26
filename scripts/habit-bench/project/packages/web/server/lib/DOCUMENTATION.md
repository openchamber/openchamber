# Server helpers

`retry.js` owns every repeated request to OpenCode. The delay doubles so a restarting server is not flooded.
`port.js` reads ports from settings. An unusable value falls back instead of stopping the server.
