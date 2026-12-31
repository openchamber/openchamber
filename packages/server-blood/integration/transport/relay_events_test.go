package main

import (
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestRelayReconnectAndPolicyChange(t *testing.T) {
	dir, err := os.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	fd := int(dir.Fd())
	pushLocks.Store(fd, 1)
	defer pushLocks.Delete(fd)
	in := relayFrame{Op: "host-prepare", Content: "absent"}
	for _, in.Path = range []string{"", "relay.test/ws", "https://relay.test/ws", "ws:///ws", "wss://relay.test/ws#x"} {
		if data, err := controlChange(fd, in); err != nil || string(data) != `{"unavailable":true}` {
			t.Fatal("accepted", in.Path)
		}
	}
	if names, err := dir.Readdirnames(-1); err != nil || len(names) != 0 {
		t.Fatal("unavailable host modified the profile")
	}
	var attempts atomic.Int32
	closed := make(chan struct{}, 1)
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("role") != "host-control" || r.URL.Query().Get("sig") == "" {
			t.Error("missing host registration")
		}
		socket, _, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer socket.Close()
		sum := sha1.Sum([]byte(r.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
		fmt.Fprintf(socket, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", base64.StdEncoding.EncodeToString(sum[:]))
		if attempts.Add(1) > 1 {
			io.Copy(io.Discard, socket)
			closed <- struct{}{}
		}
	}))
	defer peer.Close()
	in.Path = "ws" + strings.TrimPrefix(peer.URL, "http") + "/ws"
	identity := func() string {
		data, err := controlChange(fd, in)
		var reply struct{ ID string }
		if err != nil || json.Unmarshal(data, &reply) != nil || reply.ID == "" {
			t.Fatal(in.Op, err)
		}
		return reply.ID
	}
	in.ServerID = identity()
	in.Op = "host-start"
	identity()
	defer controlStatus(relayFrame{Op: "host-stop"})
	in.Op = "host-status"
	for deadline := time.Now().Add(5 * time.Second); ; {
		data, _ := controlStatus(in)
		var reply struct{ State string }
		if attempts.Load() == 2 && json.Unmarshal(data, &reply) == nil && reply.State == "connected" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no reconnect: %s", data)
		}
		time.Sleep(10 * time.Millisecond)
	}
	in.Content = "changed"
	if data, _ := controlStatus(in); string(data) != `{"state":"disabled"}` {
		t.Fatal("host survived policy change")
	}
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("still connected after policy change")
	}
	old := in.ServerID
	in.Op, in.ServerID = "host-reset", ""
	if identity() == old {
		t.Fatal("reset reused the previous identity")
	}
}
