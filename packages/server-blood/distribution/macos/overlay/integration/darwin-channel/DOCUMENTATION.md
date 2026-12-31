# Private channels on macOS

`local.h` is the only place that knows how Linux and Darwin differ for the
Unix socketpairs between the supervisor, native and Core. Include it instead
of calling `SO_PEERCRED`, `SO_COOKIE`, `POLLRDHUP` or `SOCK_SEQPACKET`.
`core.node` and the Go transport get a copy of the header next to their
sources at build time.

- Packets: Darwin has no `SOCK_SEQPACKET` for `AF_UNIX`. A datagram pair has
  no peer credentials and no EOF. Use `oc_packet_*`: a stream with a 4-byte
  native-endian length. Both ends must use it. A torn frame ends the channel.
- Sending: xnu honors `MSG_DONTWAIT` only for receive. Use `oc_local_send` or
  `oc_packet_send`. They make the socket nonblocking, so a full buffer
  returns `EAGAIN` and never sleeps in the kernel. That mode is shared by
  every copy of the descriptor. For one that a controller passed in, use
  `oc_local_bounded`. It changes no mode, and a timer ends it even when
  another process fills the same buffer. Stop writing after a short count.
- Peer: Linux reports the creator of the pair for good. Darwin keeps the
  creator's user but reports the last process that used the other end. Pass
  `OC_SUPERVISOR` when the supervisor keeps that end. Pass `OC_SIBLING` when
  Core or native holds it: the PID may move once from the supervisor to its
  live direct child, and is then pinned with its start time.
- Go status, fd 15: Linux checks credentials on every packet. Darwin has none
  on a stream, so the reader requires the last user of the other end to be
  the exact Core PID after each packet.
- fd 6 of native (`ocruntimebinding`) and the action provider are not ported
  and refuse on Darwin.

`bash integration/darwin-channel/run.sh` runs the real halves of each channel
against each other. On Linux it also covers the framing. That is no proof for
Darwin: PID handover, `kqueue` EOF and socket inode numbers need a Mac.
A failure names its role and phase. The exit status is that of the first
program that failed, 142 for a timeout.
