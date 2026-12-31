package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"
)

var archiveTooLarge = errors.New("chat too large")

type archiveBridge struct {
	argv       []string
	session    spaceSession
	port, auth string
}

func (h *placeHandle) archive(c placeCall) (any, error) {
	if h.ID == "" || h.ID != c.ID || (h.State != "running" && h.State != "pending") || (c.Mode != "strict" && c.Mode != "allowUnsaved") {
		return nil, archiveInvalid
	}
	peer := &archiveBridge{
		argv:    []string{placeCLI, "--host", placeDaemon, "exec", "--interactive", "--user", "1000:1000", h.Space},
		session: spaceSession{lock: make(chan struct{}, 1)}, port: c.Branch, auth: c.Reply,
	}
	return archiveSave(h.dir, h.profile, h.ID, h.Name, h.directory, peer, c.Mode == "allowUnsaved")
}

func (b *archiveBridge) inside(ctx context.Context, path string, limit int64) ([]byte, error) {
	c := spaceCall{ctx: ctx, argv: b.argv}
	expired := ""
	for attempt := 0; attempt < 2; attempt++ {
		cookie, code := c.login(&b.session, expired)
		if code != "" {
			return nil, archiveInvalid
		}
		req, err := http.NewRequestWithContext(ctx, "GET", "http://"+spaceHost+path, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Accept-Encoding", "identity")
		req.Header.Set("Cookie", cookie)
		res, err := c.roundTrip(req)
		if err != nil {
			return nil, err
		}
		if res.StatusCode == 401 {
			res.Body.Close()
			expired = cookie
			continue
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			return nil, archiveInvalid
		}
		if res.ContentLength > limit {
			return nil, archiveTooLarge
		}
		data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
		if int64(len(data)) > limit {
			return nil, archiveTooLarge
		}
		return data, err
	}
	return nil, archiveInvalid
}

func (b *archiveBridge) host(ctx context.Context, method, path string, body []byte) (int, []byte) {
	port, err := strconv.ParseUint(b.port, 10, 16)
	if err != nil || port == 0 || b.auth == "" {
		return 503, nil
	}
	deadline, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(deadline, method, "http://127.0.0.1:"+b.port+path, bytes.NewReader(body))
	if err != nil {
		return 503, nil
	}
	req.Header.Set("Authorization", b.auth)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	tr := http.Transport{DisableCompression: true, DisableKeepAlives: true, MaxResponseHeaderBytes: 16384}
	res, err := tr.RoundTrip(req)
	if err != nil {
		return 0, nil
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20+1))
	if err != nil || len(raw) > 1<<20 {
		return 0, nil
	}
	return res.StatusCode, raw
}

func (b *archiveBridge) importChat(ctx context.Context, body []byte) int {
	status, raw := b.host(ctx, "POST", "/api/experimental/session/import", body)
	if status == 200 {
		var submitted struct {
			Info     struct{ ID string }
			Location struct{ Directory string }
		}
		if json.Unmarshal(body, &submitted) != nil || !archiveReceipt(raw, submitted.Info.ID, submitted.Location.Directory) {
			return 0
		}
	}
	return status
}

func (b *archiveBridge) removeChat(ctx context.Context, id string) bool {
	status, _ := b.host(ctx, "DELETE", "/api/session/"+id, nil)
	return status == 204
}

func (b *archiveBridge) previous(ctx context.Context, id, dir string) bool {
	status, raw := b.host(ctx, "GET", "/api/session/"+id, nil)
	return status == 200 && archiveReceipt(raw, id, dir)
}

func archiveReceipt(raw []byte, id, dir string) bool {
	var result struct {
		Data struct {
			ID          string
			Time        struct{ Archived int64 }
			Location    struct{ Directory string }
			Permissions []struct{ Action, Resource, Effect string }
		}
	}
	if json.Unmarshal(raw, &result) != nil {
		return false
	}
	r := result.Data
	return r.ID == id && r.Time.Archived > 0 && r.Location.Directory == dir && len(r.Permissions) == 1 &&
		r.Permissions[0].Action == "*" && r.Permissions[0].Resource == "*" && r.Permissions[0].Effect == "deny"
}
