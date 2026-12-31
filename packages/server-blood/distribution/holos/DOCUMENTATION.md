# Offline Holos staging for Linux x64

Run `go run distribution/holos/prepare.go INPUT LIBEXEC` from
`packages/server-blood` with Go 1.27 and a private writable
`LIBEXEC` directory. `INPUT` holds the fifteen original files under the
names in `linux-x64.json`. Each entry gives the source URL, byte length
and SHA256. The script reports all missing or invalid inputs together.
It never downloads files, runs the supplied Python or imports wheels.

The manifest selects `linux-x64`, `common` and `onnx` from `holos-assets.ts`
(`efe5bad5` in `next-current/web-files.tsv`). There is no separate
`linux-x64-onnx` group in that snapshot. `voices.b64` contains the
`openTtsVectors` data from `holos-voices.ts` (`f9e72470`). Preserve the
`model-downloader.ts` order of names and the three rows of 256 little-endian
float32 values when updating the pins.

Only a verified snapshot is unpacked. The complete directory appears at
`LIBEXEC/holos-uk-v1-linux-x64-onnx` beside the server. It includes a
`SHA256SUMS` for checking the staged bytes after moving them. Use a fresh
destination for each build. Releases do not include it: Voice settings
downloads Holos on demand. A copy staged here is used instead when present.
