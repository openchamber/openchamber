package main

import (
	"bufio"
	"context"
	"encoding/binary"
	"io"
	"sync"
	"time"
)

// One socket per signed-in account, which tells this server to look again:
// openchamber-account/channel.ts. It carries no data a page may see.
type acctChannel struct {
	r        *acctRuntime
	token    string
	failures int
	stop     context.CancelFunc
	entry    *acctEntry
}

const (
	acctHandshake  = 15 * time.Second
	acctPingEvery  = time.Minute
	acctSilent     = 150 * time.Second
	acctBackoffCap = 10 * time.Minute
)

func (r *acctRuntime) openChannel(e *acctEntry) {
	if r.refused[e.token] {
		return
	}
	ctx, stop := context.WithCancel(context.Background())
	c := &acctChannel{r: r, token: e.token, stop: stop, entry: e}
	r.channels[e.token] = c
	go c.run(ctx, r.api)
}

func (r *acctRuntime) closeChannel(token string) {
	if c := r.channels[token]; c != nil {
		c.stop()
		delete(r.channels, token)
	}
}

func (c *acctChannel) run(ctx context.Context, api string) {
	for ctx.Err() == nil {
		opened, refused := c.once(ctx, api)
		if ctx.Err() != nil {
			return
		}
		if refused {
			acctWarn("openchamber-account", "the account channel refused this device; waiting for a new sign-in")
			c.r.mu.Lock()
			c.r.refused[c.token] = true
			c.r.mu.Unlock()
			return
		}
		if opened >= time.Minute {
			c.failures = 0
		}
		delay := min(acctBackoffCap, time.Second<<min(c.failures, 20))
		c.failures++
		select {
		case <-ctx.Done():
		case <-time.After(delay):
		}
	}
}

func (c *acctChannel) once(parent context.Context, api string) (lasted time.Duration, refused bool) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	line, status := loginDialWithin(ctx, api, c.token, acctHandshake)
	if line == nil {
		return 0, status == 401 || status == 403
	}
	defer line.stop()
	began := parityNow()
	peer, ok := line.res.Body.(io.Writer)
	if !ok {
		return 0, false
	}
	var writing sync.Mutex
	send := func(kind byte, data []byte) {
		mask := pageRandom(4)
		frame := append([]byte{0x80 | kind, 0x80 | byte(len(data))}, mask...)
		for i, b := range data {
			frame = append(frame, b^mask[i%4])
		}
		writing.Lock()
		defer writing.Unlock()
		peer.Write(frame)
	}
	// A dropped account says goodbye, as main does.
	defer context.AfterFunc(parent, func() { send(8, []byte{0x03, 0xe8, 'd', 'o', 'n', 'e'}); line.stop() })()
	silence := time.AfterFunc(acctSilent, func() {
		acctWarn("openchamber-account", "the account channel stopped answering; reconnecting")
		line.stop()
	})
	defer silence.Stop()
	go func() {
		tick := time.NewTicker(acctPingEvery)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				send(1, []byte("ping"))
			}
		}
	}()
	c.deliver(map[string]any{"t": "open"})
	in := bufio.NewReader(line.res.Body)
	var message []byte
	text := false
	for {
		var head [10]byte
		if _, err := io.ReadFull(in, head[:2]); err != nil {
			return time.Since(began), false
		}
		size := uint64(head[1] & 0x7f)
		extra := 0
		if size == 126 {
			extra = 2
		} else if size == 127 {
			extra = 8
		}
		if extra > 0 {
			if _, err := io.ReadFull(in, head[2:2+extra]); err != nil {
				return time.Since(began), false
			}
			if size = uint64(binary.BigEndian.Uint16(head[2:4])); extra == 8 {
				size = binary.BigEndian.Uint64(head[2:10])
			}
		}
		if head[1]&0x80 != 0 || size > 1<<20 || uint64(len(message))+size > 1<<20 {
			return time.Since(began), false
		}
		data := make([]byte, size)
		if _, err := io.ReadFull(in, data); err != nil {
			return time.Since(began), false
		}
		switch kind := head[0] & 0x0f; kind {
		case 8:
			send(8, data[:min(len(data), 2)])
			return time.Since(began), len(data) >= 2 && binary.BigEndian.Uint16(data) == 4001
		case 9:
			send(10, data[:min(len(data), 125)])
		case 0, 1, 2:
			if kind != 0 {
				message, text = nil, kind == 1
			}
			message = append(message, data...)
			if head[0]&0x80 == 0 {
				continue
			}
			silence.Reset(acctSilent)
			if text {
				if v, ok := acctParse(message); ok {
					c.deliver(v)
				}
			}
			message = nil
		}
	}
}

func (c *acctChannel) deliver(v any) {
	m, ok := v.(map[string]any)
	if !ok {
		return
	}
	r := c.r
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.channels[c.token] != c {
		return
	}
	kind, _ := m["t"].(string)
	switch kind {
	case "connect", "hook":
		lease := r.lease()
		if row := r.owner(); lease != nil && row.Token == c.token && lease.instance != nil && m["instanceId"] == *lease.instance {
			r.notice(kind)
			if kind == "connect" {
				r.beat()
			}
		}
	case "open", "keys", "enrolment", "revoked":
		if kind == "open" || kind == "enrolment" {
			r.notice("sweep")
		}
		r.refreshSoon(c.entry)
		if kind == "open" && c.entry.account == r.syncing {
			r.syncNotice("")
		}
	case "sync":
		name, _ := m["namespace"].(string)
		version, ok := m["version"].(float64)
		if ok && version >= 0 && syncNamespace.MatchString(name) && c.entry.account == r.syncing {
			r.syncNotice(name)
		}
	case "inbox", "share-state":
		r.pageNotice(c.entry.account, m)
	}
}
