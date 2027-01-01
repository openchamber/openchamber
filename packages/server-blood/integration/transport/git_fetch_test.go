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
	if via, ok := outboundProxyURL(""); !ok || via != nil {
		t.Fatalf("empty proxy: %v, %v", via, ok)
	}
	if via, ok := gitProxyURL("proxy.test"); !ok || via == nil || via.Scheme != "http" || via.Host != "proxy.test:1080" {
		t.Fatalf("Git default proxy port: %v, %v", via, ok)
	}
	if via, ok := outboundProxyURL("http://proxy.test"); !ok || via == nil || via.Host != "proxy.test" {
		t.Fatal("a web request must keep the HTTP default port")
	}
	if via, ok := outboundProxyURL("http://proxy.test:3128"); !ok || via == nil || via.Host != "proxy.test:3128" {
		t.Fatalf("explicit proxy port: %v, %v", via, ok)
	}
	if via, ok := outboundProxyURL("https://proxy.test"); !ok || via == nil || via.Scheme != "https" || via.Host != "proxy.test" {
		t.Fatalf("https proxy: %v, %v", via, ok)
	}
	if via, ok := outboundProxyURL("socks5h://proxy.test:1080"); !ok || via == nil || via.Scheme != "socks5h" {
		t.Fatalf("socks5h proxy: %v, %v", via, ok)
	}
	if _, ok := outboundProxyURL("socks4://unsupported"); ok {
		t.Fatal("unsupported proxy fell back to a direct connection")
	}
	if _, ok := outboundProxyURL("http://proxy.test:"); ok {
		t.Fatal("malformed proxy fell back to a direct connection")
	}
	// The shared Blood decision has already counted. A proxy must not make a
	// local destination eligible for external fetch.
	for _, host := range []string{"a.test", "localhost", "127.0.0.1", "10.0.0.1"} {
		rpc := fetchRPC{ctx: context.Background(), url: "https://" + host + "/a/b", system: true, saved: "http://127.0.0.1:9"}
		if ok := rpc.pin(); ok != (host == "a.test") || ok && rpc.via == nil {
			t.Fatalf("proxy pin for %s: %v, %v", host, ok, rpc.via)
		}
	}
	rpc := fetchRPC{ctx: context.Background(), url: "https://a.test/a/b", system: true, saved: "socks4://unsupported"}
	if rpc.pin() {
		t.Fatal("invalid resolved proxy fell back to a direct connection")
	}
}
