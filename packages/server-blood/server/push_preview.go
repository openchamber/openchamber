package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"crypto/rand"
)

// Dev servers of other machines on a domain of the user, port of
// nodes/preview-domain.ts. A tunnel of the user leads *.domain here, and only a
// one-time link from OpenChamber opens a preview.
const (
	previewCookie = "__Host-oc-preview"
	previewLaunch = "/.openchamber-preview/"
	previewPort   = "127.0.0.1:49642"
)

var previewName = regexp.MustCompile(`(?i)^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$`)
var previewAttribute = regexp.MustCompile(`(?i)^\s*(?:domain|secure|samesite|partitioned)\s*(?:=|$)`)

type previewGrant struct {
	domain, key, host, secret string
	expires                   time.Time
}

var previews = struct {
	sync.Mutex
	domain          string
	local           map[string]int
	grants, tickets map[string]previewGrant
	server          *http.Server
}{local: map[string]int{}, grants: map[string]previewGrant{}, tickets: map[string]previewGrant{}}

type previewAsk struct {
	Domain, Hostname, Machine string
	Port, Local               int
	Locals                    map[string]int
}

func previewDomain(input string) (string, string) {
	at, err := url.Parse(strings.TrimSpace(input))
	if err != nil || strings.ToLower(at.Scheme) != "https" || at.User != nil || (at.Path != "/" && at.Path != "") ||
		at.RawQuery != "" || at.Fragment != "" || !previewName.MatchString(at.Hostname()) {
		return "", ""
	}
	host := strings.ToLower(at.Hostname())
	if port := at.Port(); port != "" && port != "443" {
		return host, host + ":" + port
	}
	return host, host
}

func previewNonce() string {
	raw := make([]byte, 24)
	rand.Read(raw)
	return base64.RawURLEncoding.EncodeToString(raw)
}

// The link, or an empty answer when this domain cannot carry it.
func previewOpen(ask previewAsk) ([]byte, error) {
	name, host := previewDomain(ask.Domain)
	labels := strings.Split(strings.TrimSuffix(strings.ToLower(ask.Hostname), "."), ".")
	suffix := strings.Join(labels[max(0, len(labels)-2):], ".")
	if name == "" || suffix == "" || name == suffix || strings.HasSuffix(name, "."+suffix) {
		return []byte("{}"), nil
	}
	previews.Lock()
	defer previews.Unlock()
	if previews.server == nil {
		listener, err := net.Listen("tcp", previewPort)
		if err != nil {
			return json.Marshal(map[string]string{"error": "listen EADDRINUSE: address already in use " + previewPort})
		}
		previews.server = &http.Server{Handler: http.HandlerFunc(previewServe), ReadHeaderTimeout: time.Minute}
		go previews.server.Serve(listener)
	}
	now := parityNow()
	for _, entries := range []map[string]previewGrant{previews.grants, previews.tickets} {
		for key, grant := range entries {
			if !now.Before(grant.expires) || grant.domain != host {
				delete(entries, key)
			}
		}
	}
	if len(previews.grants)+len(previews.tickets) >= 256 {
		return json.Marshal(map[string]string{"error": "Too many open previews"})
	}
	key := fmt.Sprintf("%s:%d", ask.Machine, ask.Port)
	sum := sha256.Sum256([]byte(key))
	grant := previewGrant{domain: host, key: key, host: hex.EncodeToString(sum[:])[:32] + "." + host, secret: previewNonce(), expires: now.Add(time.Minute)}
	ticket := previewNonce()
	previews.domain, previews.local[key] = host, ask.Local
	previews.tickets[ticket] = grant
	return json.Marshal(map[string]string{"url": "https://" + grant.host + previewLaunch + ticket})
}

// Called while previews are open: the domain may change, a machine may leave
// and a port may be opened anew. Answers with what still has a preview.
func previewKeep(ask previewAsk) ([]byte, error) {
	_, host := previewDomain(ask.Domain)
	previews.Lock()
	defer previews.Unlock()
	previews.domain, previews.local = host, ask.Locals
	if previews.local == nil {
		previews.local = map[string]int{}
	}
	keys := map[string]bool{}
	for _, entries := range []map[string]previewGrant{previews.grants, previews.tickets} {
		for key, grant := range entries {
			if parityNow().Before(grant.expires) {
				keys[grant.key] = true
			} else {
				delete(entries, key)
			}
		}
	}
	return json.Marshal(map[string]any{"keys": keys})
}

func previewCookies(header http.Header) (string, string) {
	secret, rest := "", []string{}
	found := false
	for _, pair := range strings.Split(strings.Join(header.Values("Cookie"), "; "), ";") {
		pair = strings.TrimSpace(pair)
		if value, ok := strings.CutPrefix(pair, previewCookie+"="); ok {
			if !found {
				secret, found = value, true
			}
		} else if pair != "" {
			rest = append(rest, pair)
		}
	}
	return secret, strings.Join(rest, "; ")
}

func previewRefuse(w http.ResponseWriter, status int, text string) {
	w.Header().Set("Content-Type", "text/plain")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	w.Write([]byte(text))
}

// Held under the lock.
func previewGranted(grant previewGrant, host string) bool {
	return grant.host != "" && grant.host == host && parityNow().Before(grant.expires) && previews.domain == grant.domain
}

func previewServe(w http.ResponseWriter, r *http.Request) {
	ticket, launch := strings.CutPrefix(r.URL.Path, previewLaunch)
	secret, cookies := previewCookies(r.Header)
	previews.Lock()
	grant := previews.grants[secret]
	if launch {
		grant = previews.tickets[ticket]
	}
	if !previewGranted(grant, r.Host) {
		previews.Unlock()
		previewRefuse(w, 404, "This preview has closed. Open it again in OpenChamber.")
		return
	}
	if launch {
		if r.Method != http.MethodGet || r.Header.Get("Sec-Fetch-Site") == "same-site" {
			previews.Unlock()
			previewRefuse(w, 403, "Open the preview on a separate HTTPS site.")
			return
		}
		delete(previews.tickets, ticket)
		if open := previews.grants[secret]; previewGranted(open, r.Host) {
			grant = open
		}
		grant.expires = parityNow().Add(8 * time.Hour)
		previews.grants[grant.secret] = grant
		previews.Unlock()
		next := r.URL.Query().Get("to")
		if next == "" {
			next = "/"
		}
		base := &url.URL{Scheme: "https", Host: r.Host, Path: "/"}
		to, err := base.Parse(strings.ReplaceAll(next, `\`, "/"))
		if err != nil || to.Scheme != "https" || to.Host != r.Host || to.User != nil {
			previewRefuse(w, 400, "Invalid preview path.")
			return
		}
		if to.Path == "" {
			to.Path = "/"
		}
		w.Header().Set("Location", to.String())
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Set-Cookie", previewCookie+"="+grant.secret+"; Path=/; Secure; HttpOnly; SameSite=None; Partitioned")
		w.WriteHeader(http.StatusSeeOther)
		return
	}
	local := previews.local[grant.key]
	previews.Unlock()
	upgrade := strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
	if upgrade && r.Header.Get("Origin") != "https://"+r.Host {
		if hijack, ok := w.(http.Hijacker); ok {
			if conn, _, err := hijack.Hijack(); err == nil {
				conn.Close()
			}
		}
		return
	}
	if !upgrade && r.Header.Get("Service-Worker") != "" {
		previewRefuse(w, 403, "Open this preview from OpenChamber.")
		return
	}
	target := fmt.Sprintf("127.0.0.1:%d", local)
	asked := previewPlain.Replace(r.Host + r.RequestURI)
	// Go would guess a type for an answer that names none, and only when its body comes with the head.
	w.Header()["Content-Type"] = nil
	(&httputil.ReverseProxy{
		Transport: previewTransport,
		Rewrite: func(p *httputil.ProxyRequest) {
			p.Out.URL.Scheme, p.Out.URL.Host, p.Out.Host = "http", target, target
			for name := range p.Out.Header {
				low := strings.ToLower(name)
				if low == "authorization" || low == "proxy-authorization" || low == "forwarded" || low == "cookie" ||
					strings.HasPrefix(low, "x-forwarded-") || strings.HasPrefix(low, "x-openchamber-") {
					delete(p.Out.Header, name)
				}
			}
			p.Out.Header.Set("Cookie", cookies)
			p.Out.URL.RawQuery = p.In.URL.RawQuery
		},
		ModifyResponse: func(res *http.Response) error {
			if !upgrade {
				res.Header.Set("Referrer-Policy", "no-referrer")
				res.Header.Del("Clear-Site-Data")
				res.Header.Del("Service-Worker-Allowed")
			}
			if own := res.Header.Values("Set-Cookie"); len(own) > 0 {
				res.Header.Del("Set-Cookie")
				for _, line := range own {
					if kept := previewAppCookie(line); kept != "" {
						res.Header.Add("Set-Cookie", kept)
					}
				}
			}
			return nil
		},
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			status := 504
			if strings.Contains(err.Error(), "malformed") {
				status = 502
			}
			w.WriteHeader(status)
			io.WriteString(w, "Error occurred while trying to proxy: "+asked)
		},
	}).ServeHTTP(w, r)
}

var previewPlain = strings.NewReplacer("<", "%3C", ">", "%3E")

var previewTransport = &http.Transport{DisableCompression: true, ResponseHeaderTimeout: 30 * time.Second, MaxIdleConnsPerHost: 8, IdleConnTimeout: 20 * time.Second}

// A dev server believes it runs on plain HTTP. Its cookies have to work in a
// frame on HTTPS and may not replace ours.
func previewAppCookie(line string) string {
	parts := strings.Split(line, ";")
	name := strings.ToLower(strings.TrimSpace(strings.Split(parts[0], "=")[0]))
	if parts[0] == "" || name == strings.ToLower(previewCookie) {
		return ""
	}
	kept := parts[:1]
	for _, part := range parts[1:] {
		if !previewAttribute.MatchString(part) {
			kept = append(kept, part)
		}
	}
	return strings.Join(kept, ";") + "; Secure; SameSite=None; Partitioned"
}

func previewWork(in relayFrame) ([]byte, error) {
	var ask previewAsk
	if json.Unmarshal(in.Body, &ask) != nil {
		return nil, badPush
	}
	switch in.Op {
	case "preview-open":
		return previewOpen(ask)
	case "preview-keep":
		return previewKeep(ask)
	}
	return nil, badPush
}
