package main

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/sha1"
	"errors"
	"io"
	"strings"
	"testing"
)

// Two deltas on top of one blob cost three base lookups. Each individual
// object fits; a per-object check alone would miss the cumulative limit.
func TestPackDeltaBudget(t *testing.T) {
	var wire bytes.Buffer
	wire.WriteString("PACK\x00\x00\x00\x02\x00\x00\x00\x03")
	object := func(header, body []byte) int {
		start := wire.Len()
		wire.Write(header)
		z := zlib.NewWriter(&wire)
		z.Write(body)
		z.Close()
		return start
	}
	base := object([]byte{0x33}, []byte("abc"))
	for range 2 {
		base = object([]byte{0x64, byte(wire.Len() - base)}, []byte{3, 3, 0x90, 3})
	}
	digest := sha1.Sum(wire.Bytes())
	wire.Write(digest[:])
	read := func(links uint64, data []byte) ([]byte, error) {
		return io.ReadAll(newPackScan(bytes.NewReader(data), &packLimits{object: 16, links: links}))
	}
	if got, err := read(3, wire.Bytes()); err != nil || !bytes.Equal(got, wire.Bytes()) {
		t.Fatalf("valid pack changed: %v", err)
	}
	if _, err := read(2, wire.Bytes()); !errors.Is(err, errPack) {
		t.Fatalf("over-budget pack: %v", err)
	}
	if _, err := read(3, wire.Bytes()[:wire.Len()-1]); err == nil {
		t.Fatal("accepted a truncated trailer")
	}
}

func TestPackSideband(t *testing.T) {
	// Progress can interleave with data, but a remote failure ends the pack.
	for _, tail := range []string{"0000", "0007\x03no"} {
		stream := "000dpackfile\n0007\x01PA0009\x02note0007\x01CK" + tail
		got, err := io.ReadAll(&packReader{src: strings.NewReader(stream), start: "packfile"})
		if (err == nil) != (tail == "0000") || err == nil && string(got) != "PACK" {
			t.Fatalf("sideband %q: %q, %v", tail, got, err)
		}
	}
}

func TestProxyRouting(t *testing.T) {
	env := map[string]string{"HTTPS_PROXY": "proxy.test", "no_proxy": ".a.test,203.0.113.0/24"}
	lookup := func(key string) (string, bool) { v, ok := env[key]; return v, ok }
	for _, host := range []string{"x.A.test", "203.0.113.8"} {
		if via, ok := gitProxy("http://saved.test", host, lookup); !ok || via != nil {
			t.Fatalf("ignored bypass for %s", host)
		}
	}
	if via, ok := gitProxy("", "aa.test", lookup); !ok || via == nil || via.Host != "proxy.test:1080" {
		t.Fatalf("unexpected suffix match or Git port: %v", via)
	}
	if _, ok := gitProxy("socks4://unsupported", "aa.test", lookup); ok {
		t.Fatal("unsupported proxy fell back to a direct connection")
	}
	// A proxy must not make a local destination eligible for external fetch.
	t.Setenv("https_proxy", "http://127.0.0.1:9")
	t.Setenv("no_proxy", "")
	for _, host := range []string{"a.test", "localhost", "127.0.0.1", "10.0.0.1"} {
		rpc := fetchRPC{ctx: context.Background(), url: "https://" + host + "/a/b", system: true}
		if ok := rpc.pin(); ok != (host == "a.test") || ok && rpc.via == nil {
			t.Fatalf("proxy pin for %s: %v", host, ok)
		}
	}
}
