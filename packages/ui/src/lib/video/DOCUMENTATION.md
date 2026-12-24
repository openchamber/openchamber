# Video metadata

## Ownership

The browser probe reads a local Blob. Sync owns delivery, path notes and restoration.

## Invariants

- The original byte count survives every probe outcome. Unknown fields stay absent.
- Read at most 128 KiB of header and 512 KiB of MP4 movie data. Skip the media payload by box length. Stop WebM parsing before frame data.
- Browser and container reads run together with a one-second deadline. Release the object URL on completion, error and timeout. A failed probe never prevents Send.

## Decisions

### Why read container headers alongside browser metadata

The browser reports display dimensions and duration but can lack track details or codec support. MP4 sample count divided by track duration gives an average even for variable frame rates. A 90 kHz clock alone says nothing about frame rate. WebM supplies frame timing only when the video track declares a default frame duration.
