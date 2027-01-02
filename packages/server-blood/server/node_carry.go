package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// A terminal or an upload of another machine. node_carry.blood has decided
// everything; the machine answers behind its bridge on this computer.
func (c *spaceCall) machine(req *http.Request, src *bufio.Reader) {
	address := net.JoinHostPort("127.0.0.1", strconv.Itoa(int(c.Port)))
	if c.WS {
		c.machineSocket(req, src, address)
		return
	}
	if c.Expect {
		fmt.Fprint(c.client, "HTTP/1.1 100 Continue\r\n\r\n")
	}
	carrier := &http.Transport{DisableCompression: true, DisableKeepAlives: true, DialContext: (&net.Dialer{Timeout: 30 * time.Second}).DialContext}
	req.URL.Scheme, req.URL.Host, req.Host, req.RequestURI = "http", address, address, ""
	res, err := carrier.RoundTrip(req.WithContext(c.ctx))
	if err != nil {
		if c.ctx.Err() == nil {
			c.machineAway(nil)
		}
		return
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == bridgeFailed && res.Header.Get(bridgeHeader) != "":
		c.machineAway(res)
	case res.StatusCode >= 300 && res.StatusCode < 400 && res.StatusCode != 304:
		c.refuse(502, "node_redirected", "The machine answered with a redirect, which is not followed")
	default:
		c.reply(req, res)
	}
	// Closing over unread bytes would take the answer back from the window.
	if client, ok := c.client.(*net.TCPConn); ok && client.CloseWrite() == nil {
		client.SetReadDeadline(time.Now().Add(2 * time.Second))
		// The transport may still read src for a body the machine did not wait for.
		io.Copy(io.Discard, client)
	}
}

// The machine was removed or paired again: nothing goes on over the old pairing.
func machineCut(id string) {
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	for _, c := range spaceRegistry.calls {
		if c.Port != 0 && c.ID == id {
			c.cancel()
		}
	}
}

func (c *spaceCall) machineAway(res *http.Response) {
	known := struct{ Code, Error string }{"node_unreachable", "The machine cannot be reached right now"}
	if res != nil {
		json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&known)
	}
	status := 502
	if known.Code == "node_unreachable" {
		status = 503
	}
	c.refuse(status, known.Code, known.Error)
}

func (c *spaceCall) machineSocket(req *http.Request, src *bufio.Reader, address string) {
	conn, err := net.DialTimeout("tcp", address, 15*time.Second)
	if err != nil {
		c.machineAway(nil)
		return
	}
	defer conn.Close()
	defer context.AfterFunc(c.ctx, func() { conn.Close() })()
	conn.SetDeadline(time.Now().Add(15 * time.Second))
	var ask bytes.Buffer
	fmt.Fprintf(&ask, "GET %s HTTP/1.1\r\nHost: %s\r\n", req.URL.RequestURI(), address)
	req.Header.Write(&ask)
	ask.WriteString("\r\n")
	back := bufio.NewReader(conn)
	var res *http.Response
	if _, err = conn.Write(ask.Bytes()); err == nil {
		res, err = http.ReadResponse(back, req)
	}
	if err != nil {
		if c.ctx.Err() == nil {
			c.machineAway(nil)
		}
		return
	}
	if res.StatusCode == bridgeFailed && res.Header.Get(bridgeHeader) != "" {
		c.machineAway(res)
		return
	}
	accept := sha1.Sum([]byte(req.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if res.StatusCode != 101 || !strings.EqualFold(res.Header.Get("Upgrade"), "websocket") || res.Header.Get("Sec-WebSocket-Extensions") != "" ||
		res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(accept[:]) {
		c.refuse(502, "node_socket_refused", "The machine refused the socket.")
		return
	}
	conn.SetDeadline(time.Time{})
	head := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + res.Header.Get("Sec-WebSocket-Accept") + "\r\n"
	if chosen := res.Header.Get("Sec-WebSocket-Protocol"); chosen != "" {
		head += "Sec-WebSocket-Protocol: " + chosen + "\r\n"
	}
	if _, err := io.WriteString(c.client, head+"\r\n"); err != nil {
		return
	}
	go func() { io.Copy(conn, src); c.cancel() }()
	io.Copy(c.client, back)
	// Nothing after a close of the machine counts, so this is for a lost one.
	c.client.SetWriteDeadline(time.Now().Add(time.Second))
	io.WriteString(c.client, "\x88\x02\x03\xe8")
}
