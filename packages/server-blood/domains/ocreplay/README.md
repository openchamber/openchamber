# Replay buffer

`ocreplay` owns serialized frames for one stream epoch. The hub owns cursor
lookup, sequence assignment, gap tracking and serialization. Use a separate
ring for each retention policy, such as host and remote events. Sequences
can have gaps between pushes to a ring.

```blood
let ring = ocreplay.Ring.new(limit, byte_limit)
let frame = ocreplay.Frame {
    event_id: id,
    serialized_frame: wire,
    sequence: sequence,
    owner: .Some("node:$node_id"),
}
ring.push(move frame) { lost =>
    if lost.owner is .Some(key) { gaps.insert(move key, lost.sequence) }
}
```

Omit `owner` for host frames. The hub can update its host watermark instead
of a per-owner map. The callback borrows each discarded frame synchronously
in FIFO order. An oversized push reports every retained frame and then itself.
`ring.clear()` resets the epoch without calling the callback.

`ring.bytes()` counts UTF-8 bytes of serialized frames only. Both limits are
`u64`. A zero entry limit rejects every push. The deque grows on demand.
`ring.get(i)` borrows the frame at FIFO position `i` or returns `.None`.
Iterate `0..ring.len()` before mutating the ring. Copy only fields that must
outlive that borrow.

Run `blood test domains/ocreplay domains/ocevents` from `packages/server-blood`
to check FIFO callbacks, retention, cursor gaps and reconnects together.
