# Pause queued messages

Use the existing session queue to stage future work while reviewing the current turn. Pause belongs to the message. Delivery stops at the first paused item; unpausing it releases that item and the following ready items through the usual idle checks, up to the next pause. A new composer reply can still be sent without taking held items. An explicit row Send respects the same boundary. Reordering changes where that boundary sits; removing a checkpoint removes its hold.

Edit on a paused or held item changes its delivery text in place and preserves its position, attachments, context, and captured selection. Ready items retain the existing composer take-back behavior. Saving new text does not unpause the item.

## Approaches

Use a persistent field in the current queue. It preserves ordering and uses the existing snapshot and event flows. A local UI flag would disappear on another device and leave the server free to send. A separate draft list or a queue-wide switch would require another workflow to support multiple checkpoints.

## Surfaces

- Web: server-owned queue, with pause and edits shared by clients on the same instance.
- Electron: shared queue UI and the connected OpenChamber server.
- Hosted mobile: shared queue UI and the connected OpenChamber server.
- Capacitor: the same mobile web UI and server.
- VS Code: the same controls and ordering in its existing persistent local queue; there is no server-backed queue in this runtime.
