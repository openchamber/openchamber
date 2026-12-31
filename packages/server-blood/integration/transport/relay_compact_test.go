package main

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
)

func relayTestRows(changed int) []byte {
	rows, s := make([]string, 900), uint32(1)
	for i := range rows {
		s = s*1103515245 + 12345
		rows[i] = fmt.Sprintf(`{"id":"ses_%x","title":"Session %d"}`, s, i)
	}
	if changed >= 0 {
		rows[changed] = `{"id":"ses_new","title":"Renamed"}`
	}
	return []byte("[" + strings.Join(rows, ",") + "]")
}

func relayTestHashes(body []byte) (list []byte, ends []int) {
	for start := 0; start < len(body); {
		end := chunkEnd(body, start)
		hash := chunkHash(body[start:end])
		list = binary.BigEndian.AppendUint32(list, uint32(hash>>16))
		list = binary.BigEndian.AppendUint16(list, uint16(hash))
		ends = append(ends, end)
		start = end
	}
	return list, ends
}

func relayGunzip(t *testing.T, data []byte) []byte {
	t.Helper()
	r, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// Values produced by the public client's body-chunks.ts. A drift here would
// silently turn every reused answer into a full one.
func TestRelayChunksMatchClient(t *testing.T) {
	sum := func(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
	list, ends := relayTestHashes(relayTestRows(-1))
	if len(ends) != 8 || ends[0] != 14672 || sum(list) != "cbbbddb0b81f9b7a69a92888a7ca9dfcc977c149e2699556c2e67daaf7ea970b" {
		t.Fatal("chunks differ from the client", ends)
	}
	var known relayChunks
	known.know(list)
	if got := known.reuse(relayTestRows(400)); sum(got) != "9c779c28c2a2f55bd0c306fd9d103b7b947255a963a935fe8ce66637e0103d90" {
		t.Fatal("reused body differs from the public host", len(got))
	}
	list = make([]byte, 6*4096)
	for range 5 {
		rand.Read(list)
		if !known.know(list) {
			t.Fatal("refused a valid list")
		}
	}
	if len(known.known) > maxKnownChunks || known.count != maxKnownChunks {
		t.Fatal("known chunks are not bounded", known.count)
	}
}

type relayAnswer struct {
	Status  int
	Headers map[string]string
	body    []byte
}

// Sends one answer through the channel and reads it back.
func relayRespond(t *testing.T, p *channelPeer, h *hostChannel, head hostHead, res *http.Response) (answer relayAnswer, err error) {
	t.Helper()
	done := make(chan error, 1)
	go func() {
		err := h.Respond(t.Context(), 1, head, res)
		h.Send(t.Context(), eventEnd, 1, nil)
		done <- err
	}()
	for {
		f, ok := p.next()
		if !ok {
			t.Fatal("channel closed")
		}
		switch f.kind {
		case eventResponse:
			if err := json.Unmarshal(f.payload, &answer); err != nil {
				t.Fatal(err)
			}
		case eventBody:
			answer.body = append(answer.body, f.payload...)
		case eventEnd:
			return answer, <-done
		}
		if p.received > 16<<10 && strings.Contains(p.hello, "flowControl") {
			p.ack()
		}
	}
}

func relayResult(status int, body []byte, headers ...string) *http.Response {
	res := &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(body))}
	for i := 0; i < len(headers); i += 2 {
		res.Header.Add(headers[i], headers[i+1])
	}
	return res
}

func TestRelayCompactAnswers(t *testing.T) {
	const js = "Content-Type"
	first, second := relayTestRows(-1), relayTestRows(400)
	zipped := map[string]string{relayAccept: "gzip"}
	again := map[string]string{relayAccept: "gzip", relayReuse: "1"}
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		ask := func(head hostHead, res *http.Response) relayAnswer {
			t.Helper()
			got, err := relayRespond(t, p, h, head, res)
			if err != nil {
				t.Fatal(err)
			}
			return got
		}
		get := hostHead{Method: "GET", Path: "/api/session", Headers: zipped}
		got := ask(get, relayResult(200, first, js, "application/json; charset=utf-8", "Vary", "x", "Set-Cookie", "a=b", "Etag", "\"\xe9\"", "Transfer-Encoding", "chunked",
			"Link", "a", "Link", "b", "X-OpenChamber-Tunnel-Reuse", "chunks"))
		if len(got.Headers) != 4 || got.Headers[relayEncoding] != "gzip" || got.Headers["etag"] != "\"é\"" || got.Headers["link"] != "a, b" ||
			!bytes.Equal(relayGunzip(t, got.body), first) {
			t.Fatal("first answer", got.Headers)
		}
		full := len(got.body)
		list, _ := relayTestHashes(first)
		p.send(eventChunks, 0, list)
		synctest.Wait()
		get.Headers = again
		got = ask(get, relayResult(200, second, js, "application/json", "Cache-Control", "no-store"))
		sum := sha256.Sum256(second)
		if got.Headers[relayReuse] != "chunks" || got.Headers["cache-control"] != "no-store" || !bytes.Equal(relayGunzip(t, got.body)[:32], sum[:]) || len(got.body)*4 > full {
			t.Fatal("changed answer", got.Headers, full, len(got.body))
		}
		for name, c := range map[string]struct {
			head hostHead
			res  *http.Response
			zip  bool
		}{
			"an error":        {get, relayResult(500, second, js, "application/json"), true},
			"small":           {get, relayResult(200, []byte(`{"a":1}`), js, "application/json"), false},
			"empty":           {get, relayResult(204, nil), false},
			"picture":         {get, relayResult(200, second, js, "image/png"), false},
			"svg":             {get, relayResult(200, second, js, "image/svg+xml"), true},
			"text":            {get, relayResult(200, second, js, "text/html; charset=utf-8"), true},
			"over 8 MiB":      {get, relayResult(200, bytes.Repeat([]byte("1,"), 5<<20), js, "application/json"), true},
			"no gzip":         {hostHead{Method: "GET", Path: "/api/x", Headers: map[string]string{}}, relayResult(200, second, js, "text/plain"), false},
			"a device token":  {hostHead{Method: "POST", Path: "/api/client-auth/pairing/redeem", Headers: again}, relayResult(200, second, js, "application/json"), false},
			"only a head":     {hostHead{Method: "HEAD", Path: "/api/x", Headers: again}, relayResult(204, nil, js, "text/plain", "Content-Encoding", "gzip"), false},
			"already gzipped": {hostHead{Method: "GET", Path: "/api/x"}, relayResult(200, relayZip(second), js, "image/png", "Content-Encoding", "gzip"), false},
		} {
			got := ask(c.head, c.res)
			body := got.body
			if c.zip {
				body = relayGunzip(t, body)
			}
			want := map[string]int{"small": 7, "over 8 MiB": 10 << 20}[name]
			if want == 0 && got.Status != 204 {
				want = len(second)
			}
			if (got.Headers[relayEncoding] == "gzip") != c.zip || got.Headers[relayReuse] != "" || len(body) != want || got.Status != c.res.StatusCode {
				t.Error(name, got.Status, got.Headers, len(body))
			}
		}
		if _, err := relayRespond(t, p, h, get, relayResult(200, second, js, "text/plain", "Content-Encoding", "br")); err == nil {
			t.Error("passed on a body the device cannot read")
		}
		broken := relayResult(200, nil, js, "text/plain")
		broken.Body, broken.ContentLength = io.NopCloser(io.MultiReader(bytes.NewReader(first), iotestErr{})), -1
		if _, err := relayRespond(t, p, h, get, broken); err != errRelayAnswer {
			t.Error("a torn answer looks complete", err)
		}
	})
	// Without the capability an answer keeps its headers and body.
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, "")
		channelReceive(t, h)
		list, _ := relayTestHashes(first)
		p.send(eventChunks, 0, list)
		got, err := relayRespond(t, p, h, hostHead{Method: "GET", Headers: map[string]string{relayReuse: "1"}}, relayResult(200, first, js, "application/json", "Vary", "x"))
		if err != nil || len(got.Headers) != 2 || !bytes.Equal(got.body, first) {
			t.Fatal("changed an older answer", err, got.Headers)
		}
		got, err = relayRespond(t, p, h, hostHead{Method: "GET"}, relayResult(200, []byte("data: 1\n\n"), js, "text/event-stream"))
		if err != nil || len(got.Headers) != 1 || string(got.body) != "data: 1\n\n" || h.Deflater("/api/event/ws") != nil {
			t.Fatal("changed an older event stream", err, got.Headers)
		}
	})
}

type iotestErr struct{}

func (iotestErr) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

func relayZip(data []byte) []byte {
	var out bytes.Buffer
	w := gzip.NewWriter(&out)
	w.Write(data)
	w.Close()
	return out.Bytes()
}

func TestRelayRequestHeads(t *testing.T) {
	const path = `{"method":"GET","path":"/api","query":"",`
	var r relayHeads
	for _, bad := range []string{`{`, `[]`, `{"path":"/","query":"","headers":{}}`, path + `"headerSet":7}`, path + `"headerSet":256,"headers":{}}`,
		path + `"headerSet":-1,"headers":{}}`, path + `"headerSet":0.5,"headers":{}}`, path + `"headers":{"a":1}}`, path + `"headers":[]}`,
		path + `"headers":{},"extraHeaders":"x"}`, path + `"headers":{"A":"1","a":"2"}}`, path + `"headers":{"a":"€"}}`, path + `"headers":{},"path":"/x"}`} {
		if head, err := r.read([]byte(bad), true); err == nil {
			t.Error("accepted", bad, head)
		}
	}
	head, err := r.read([]byte(path+`"hasBody":true,"headerSet":3,"headers":{"Authorization":"one","x":"é","y":"a\r\nb: c"},"extraHeaders":{"X":"two"}}`), true)
	if err != nil || !head.HasBody || len(head.Headers) != 2 || head.Headers["authorization"] != "one" || head.Headers["x"] != "two" {
		t.Fatal("head", err, head)
	}
	head.Headers["authorization"] = "changed"
	if head, err = r.read([]byte(path+`"headerSet":3}`), true); err != nil || head.Headers["authorization"] != "one" || head.Headers["x"] != "\xe9" || head.HasBody {
		t.Fatal("remembered head", err, head)
	}
	// An older channel knows neither sets nor extra headers.
	if _, err = r.read([]byte(path+`"headerSet":3}`), false); err == nil {
		t.Fatal("used a header set nobody agreed on")
	}
	refused := 0
	r = relayHeads{}
	for n := range 8 {
		if _, err := r.read(fmt.Appendf(nil, `%s"headerSet":%d,"headers":{"authorization":"%s"}}`, path, n, strings.Repeat("x", 48<<10)), true); err != nil {
			refused++
		}
	}
	if _, err := r.read([]byte(path+`"headerSet":0,"headers":{"a":"b"}}`), true); refused != 3 || err != nil || r.bytes != 4*(48<<10+13)+2 {
		t.Fatal("header sets are not bounded", refused, r.bytes, err)
	}
	many := make(map[string]string)
	for i := range maxHeaders + 1 {
		many[fmt.Sprint(i)] = ""
	}
	if _, err := r.read(syncJSON(syncMap{"method": "GET", "path": "/", "query": "", "headers": many}), true); err == nil {
		t.Fatal("accepted too many headers")
	}
}

func TestRelayDeflatesEachEvent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		from, to := io.Pipe()
		res := relayResult(200, nil, "Content-Type", "text/event-stream")
		res.Body = from
		ended := make(chan error, 1)
		go func() { ended <- h.Respond(t.Context(), 1, hostHead{Method: "GET"}, res) }()
		if f, _ := p.next(); !bytes.Contains(f.payload, []byte(`"deflate-stream"`)) {
			t.Fatal("stream is not deflated", string(f.payload))
		}
		var wire bytes.Buffer
		inflate := flate.NewReader(&wire)
		plain, sent := 0, 0
		for i := range 200 {
			event := fmt.Sprintf("data: {\"id\":\"evt_%d\",\"type\":\"session.text.delta\",\"data\":{\"sessionID\":\"ses_1\",\"text\":\"слово %d \"}}\n\n", i, i*7919%1000)
			go io.WriteString(to, event)
			// Nothing else is written until this event is readable in full.
			f, _ := p.next()
			wire.Write(append(f.payload, 0, 0, 0xff, 0xff))
			got := make([]byte, len(event))
			if _, err := io.ReadFull(inflate, got); err != nil || string(got) != event {
				t.Fatal("event held back or damaged", i, err)
			}
			plain, sent = plain+len(event), sent+len(f.payload)
		}
		if sent*3 > plain {
			t.Fatal("stream did not shrink", sent, plain)
		}
		// Four contexts at most; an ended stream frees its own.
		var open []*relayDeflate
		for range 5 {
			open = append(open, h.Deflater("/api/spaces/0123456789ab/global/event/ws"))
		}
		if open[2] == nil || open[3] != nil || h.Deflater("/api/terminal/ws") != nil {
			t.Fatal("deflate contexts are not bounded")
		}
		to.Close()
		if err := <-ended; err != nil {
			t.Fatal(err)
		}
		again := h.Deflater("/api/event/ws")
		if again == nil {
			t.Fatal("an ended stream kept its context")
		}
		go h.Message(t.Context(), 3, false, []byte(`{"type":"x"}`), again)
		f, _ := p.next()
		got, _ := io.ReadAll(io.LimitReader(flate.NewReader(bytes.NewReader(append(f.payload, 0, 0, 0xff, 0xff))), 12))
		if f.kind != eventWSText || string(got) != `{"type":"x"}` {
			t.Fatal("event socket message", f.kind, string(got))
		}
	})
}
