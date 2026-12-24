# Video metadata and compression

## Ownership

The browser probe reads a local Blob. Sync owns delivery, path notes and restoration.

Compression selects a size target and re-encodes a local file. The composer
owns the choice, cancellation and attachment. Web, desktop and hosted mobile
share this path. Capacitor can use it when the host supplies a local `File`
and supports workers and WebCodecs. VS Code gets no offer: its webview cannot
start a worker from an extension resource URL. A `NativeTranscode`
implementation can take the same request, progress callback and abort signal
in place of the browser worker. Native share intake and sending do not start
compression.

## Invariants

### Metadata

- The original byte count survives every probe outcome. Unknown fields stay absent.
- Read at most 128 KiB of header and 512 KiB of MP4 movie data. Skip the media payload by box length. Stop WebM parsing before frame data.
- Browser and container reads run together with a one-second deadline. Release the object URL on completion, error and timeout. A failed probe never prevents Send.

### Compression

The composer checks for `Worker`, `VideoEncoder` and `VideoDecoder` before
offering browser compression. If any is missing, normal intake attaches the
original or reports the saved attachment limit. Text that the browser labels
as video, such as a TypeScript file, also takes normal intake. A native transcoder needs
none of these browser APIs.

When compression is available, the composer offers 1080p or cancellation
above the saved attachment ceiling (100 MiB). Above 20 MiB through 100 MiB,
it offers 720p and keeps the original as an option only when Send would
deliver video to the model directly. `isDirectVideoModel` and
`MAX_DIRECT_VIDEO_BYTES` in `sync/model-attachment-paths.ts` decide both the
offer and the delivery. The composer passes the limit in, so the worker never
imports sync or its stores.

On the local desktop a file with a native path attaches as a path without an
upload, so above 100 MiB it gets no offer. The direct model limit still
applies to it: from 20 MiB through 100 MiB it gets the same choice as
elsewhere, and the original attaches as a path.

Each accepted compression gets a dedicated worker.
The worker loads Mediabunny on demand, reads the local file and transcodes
the primary tracks at up to 30 fps. It uses AVC/MP4 with AAC when available,
or VP9/WebM with Opus. Silent clips need no audio encoder. The worker drops
container tags and clears the track names and language codes that Mediabunny
copies separately. Progress reports the pass, fraction and muxed bytes.

The first pass budgets 85% of the limit and reserves 80 kbps for mono
audio when present. Clips that would need less than 400 kbps for video
must be trimmed. On overshoot, the worker retries once at a lower rate
if the floor allows it. Both the worker and the caller enforce the byte
ceiling. Completion, failure and cancellation terminate the worker. An
unreadable container, an undecodable track or a missing duration reports
`decode`. An unexpected error reports `failed`.

## Decisions

### Why read container headers alongside browser metadata

The browser reports display dimensions and duration but can lack track details or codec support. MP4 sample count divided by track duration gives an average even for variable frame rates. A 90 kHz clock alone says nothing about frame rate. WebM supplies frame timing only when the video track declares a default frame duration.

### Why audio and codec checks wait for Compress

Silent clips work on browsers with video support alone. The worker reads the
tracks to decide which codecs the clip needs, so picking a file loads no
Mediabunny code and starts no worker.

### Why WebM is the fallback for clips with sound

Some browsers can decode AAC but cannot encode it. Choosing VP9 and Opus
together keeps the sound and gives the browser a supported container for
both tracks. A source track the browser cannot decode stops the job.
