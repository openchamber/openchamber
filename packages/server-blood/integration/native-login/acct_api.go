package main

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
)

// Requests to the account service with what api-client.ts makes of each answer.
type acctReply struct {
	status int
	body   any
}
type acctRejected struct {
	code     string
	approval *string
}

const acctRequestLimit = 15 * time.Second

func (r *acctRuntime) ask(method, path, token string, body any) acctReply {
	status, raw, _ := r.send(method, path, token, body, acctRequestLimit)
	v, _ := acctParse(raw)
	return acctReply{status, v}
}

func (a acctReply) code() string {
	m, _ := a.body.(map[string]any)
	code, _ := m["error"].(string)
	return code
}

// The answers every request shares. Empty means: read the body.
func (a acctReply) refusal(onlyRevoked bool) string {
	switch {
	case a.status == 0:
		return "unreachable"
	case a.status == 404 && a.code() == "auth_not_enabled":
		return "not_enabled"
	case a.status == 401 && (!onlyRevoked || a.code() == "token_revoked"):
		return "revoked"
	}
	return ""
}

func (a acctReply) rejected() (string, acctRejected) {
	if a.status >= 500 {
		return "unreachable", acctRejected{}
	}
	out := acctRejected{code: a.code()}
	if out.code == "" {
		out.code = "http_" + itoa(a.status)
	}
	m, _ := a.body.(map[string]any)
	if link, ok := m["approvalUrl"].(string); ok && acctURL(link) {
		out.approval = &link
	}
	return "rejected", out
}

func itoa(n int) string { return string(acctJSON(n)) }

// One reader per answer. It runs only for a body that came with status 200.
func (a acctReply) parsed(read func(*acctShape, map[string]any)) bool {
	if a.status != 200 {
		return false
	}
	s := &acctShape{}
	m := s.object(a.body)
	if !s.bad {
		read(s, m)
	}
	return !s.bad
}

type acctStart struct {
	device, user, uri string
	complete          *string
	expires, interval float64
}

func (r *acctRuntime) startDevice(install *string) (acctStart, string) {
	body := map[string]any{"deviceName": r.device.Name, "kind": r.device.Kind, "platform": r.device.Platform, "appVersion": r.device.Version}
	if install != nil && *install != "" {
		body["installId"] = *install
	}
	a := r.ask("POST", "/v1/auth/device/start", "", body)
	if a.refusal(true) == "not_enabled" {
		return acctStart{}, "not_enabled"
	}
	var out acctStart
	if !a.parsed(func(s *acctShape, m map[string]any) {
		out = acctStart{s.text(m, "deviceCode"), s.text(m, "userCode"), s.text(m, "verificationUri"), s.optional(m, "verificationUriComplete"),
			s.whole(m, "expiresIn", 1, acctSafe), 5}
		if n, ok := m["interval"].(float64); ok && n == float64(int64(n)) && n > 0 {
			out.interval = n
		}
		if size := acctLength(out.user); !strings.HasPrefix(out.device, "oc_device_") || size < 4 || size > 20 || !acctURL(out.uri) || out.complete != nil && !acctURL(*out.complete) {
			s.fail()
		}
	}) {
		return acctStart{}, "unreachable"
	}
	return out, "ok"
}

type acctApproved struct {
	token, device string
	profile       acctProfile
}

func (r *acctRuntime) pollDevice(code string) (acctApproved, string) {
	a := r.ask("POST", "/v1/auth/device/token", "", map[string]string{"deviceCode": code})
	var out acctApproved
	switch {
	case a.refusal(true) == "not_enabled":
		return out, "not_enabled"
	case a.status == 200:
		if a.parsed(func(s *acctShape, m map[string]any) {
			if m["status"] != "approved" {
				s.fail()
			}
			out = acctApproved{s.token(m, "token"), s.filled(s.object(m["device"]), "id"), s.profile(m["account"])}
		}) {
			return out, "approved"
		}
	case a.status == 202:
		return out, "pending"
	case a.status == 429:
		return out, "slow_down"
	case a.status == 400:
		m, _ := a.body.(map[string]any)
		if state, _ := m["status"].(string); state == "denied" || state == "expired" || state == "invalid" {
			return out, state
		}
	}
	return out, "unreachable"
}

func (r *acctRuntime) getAccount(token string) (profile acctProfile, status string) {
	a := r.ask("GET", "/v1/account", token, nil)
	if status = a.refusal(false); status != "" {
		return
	}
	if !a.parsed(func(s *acctShape, m map[string]any) { profile = s.profile(m["account"]) }) {
		return profile, "unreachable"
	}
	return profile, "ok"
}

func (r *acctRuntime) revokeSelf(token string) string {
	a := r.ask("DELETE", "/v1/devices/self", token, nil)
	if status := a.refusal(false); status != "" {
		return status
	}
	if a.status == 200 {
		return "revoked"
	}
	return "unreachable"
}

type acctBeatAnswer struct {
	instance    string
	next, epoch float64
	live        []string
	push        *string
}

func (r *acctRuntime) heartbeat(token string, body any) (out acctBeatAnswer, status string) {
	a := r.ask("POST", "/v1/instances/heartbeat", token, body)
	if status = a.refusal(false); status != "" {
		return
	}
	if a.parsed(func(s *acctShape, m map[string]any) {
		owner := s.object(m["owner"])
		s.text(owner, "accountId")
		out = acctBeatAnswer{s.filled(s.object(m["instance"]), "id"), 300, s.whole(owner, "accessEpoch", -acctSafe, acctSafe), s.texts(m, "liveDeviceIds"), acctMaybe(m, "pushDevicesVersion")}
		if n, ok := m["nextHeartbeatSec"].(float64); ok && n > 0 && n == float64(int64(n)) {
			out.next = n
		}
	}) {
		return out, "ok"
	}
	status, _ = a.rejected()
	return out, status
}

func (r *acctRuntime) relayClaim(token string, claim any) (server, status string) {
	a := r.ask("POST", "/v1/instances/self/relay-claim", token, claim)
	if a.status == 409 {
		return "", "claimed_by_other"
	}
	if status = a.refusal(true); status != "" {
		return "", status
	}
	if a.parsed(func(s *acctShape, m map[string]any) { server = s.text(m, "relayServerId") }) {
		return server, "ok"
	}
	status, _ = a.rejected()
	return "", status
}

type acctInstance struct {
	id, name, device string
	online           bool
	seen             float64
	version, system  *string
	server           *string
	lan, lanSig      *string
	relay            bool
	route            *acctRelayRoute
}
type acctRelayRoute struct {
	url string
	key machineJWK
	sig *string
}

func (s *acctShape) jwk(v any) machineJWK {
	m := s.object(v)
	key := machineJWK{s.text(m, "kty"), s.text(m, "crv"), s.text(m, "x"), s.text(m, "y")}
	if key.Kty != "EC" || key.Crv != "P-256" {
		s.fail()
	}
	return key
}

func (s *acctShape) instance(v any) acctInstance {
	m := s.object(v)
	out := acctInstance{id: s.filled(m, "id"), name: s.text(m, "name"), device: s.text(m, "deviceId"), online: s.yes(m, "online"), seen: s.number(m, "lastSeenAt"),
		version: acctMaybe(m, "version"), system: acctMaybe(m, "platform"), server: acctMaybe(m, "relayServerId")}
	owner := s.object(m["owner"])
	s.text(owner, "id")
	s.text(owner, "name")
	if kind := s.text(owner, "type"); kind != "account" && kind != "org" {
		s.fail()
	}
	if access := s.text(m, "access"); access != "owner" && access != "shared" && access != "member" && access != "viewer" {
		s.fail()
	}
	// A bad address list is an empty one, a bad signature or route is none.
	e := &acctShape{}
	ends := e.object(m["endpoints"])
	lan := e.optional(ends, "lanUrl")
	e.optional(ends, "tunnelUrl")
	if _, found := ends["relay"]; found {
		out.relay = e.yes(ends, "relay")
	}
	if e.bad {
		out.relay = false
		return out
	}
	out.lan, out.lanSig = lan, acctMaybe(ends, "lanSig")
	if row, found := ends["relayRoute"]; found {
		q := &acctShape{}
		m := q.object(row)
		route := acctRelayRoute{q.text(m, "relayUrl"), q.jwk(m["hostEncPubJwk"]), acctMaybe(m, "sig")}
		if !q.bad {
			out.route = &route
		}
	}
	return out
}

func (r *acctRuntime) listInstances(token string) (out []acctInstance, status string) {
	a := r.ask("GET", "/v1/instances", token, nil)
	if status = a.refusal(false); status != "" {
		return
	}
	if a.parsed(func(s *acctShape, m map[string]any) {
		for _, v := range s.list(m["instances"]) {
			out = append(out, s.instance(v))
		}
	}) {
		return out, "ok"
	}
	status, _ = a.rejected()
	return nil, status
}

type acctDevice struct {
	id, kind               string
	name                   *string
	system, model, version *string
	seen                   *float64
}

func (r *acctRuntime) listDevices(token string) (out []acctDevice, status string) {
	a := r.ask("GET", "/v1/devices", token, nil)
	if status = a.refusal(false); status != "" {
		return
	}
	if a.parsed(func(s *acctShape, m map[string]any) {
		for _, v := range s.list(m["devices"]) {
			d := s.object(v)
			row := acctDevice{id: s.filled(d, "id"), kind: s.text(d, "kind"), name: s.nullable(d, "name"), system: acctMaybe(d, "platform"), model: acctMaybe(d, "model"), version: acctMaybe(d, "appVersion")}
			s.number(d, "createdAt")
			if n, ok := d["lastSeenAt"].(float64); ok {
				row.seen = &n
			}
			out = append(out, row)
		}
	}) {
		return out, "ok"
	}
	status, _ = a.rejected()
	return nil, status
}

func (r *acctRuntime) createGrant(token, instance string) (grant string, expires float64, no acctRejected, status string) {
	a := r.ask("POST", "/v1/connect-grants", token, map[string]string{"instanceId": instance})
	if status = a.refusal(false); status != "" {
		return
	}
	if a.parsed(func(s *acctShape, m map[string]any) {
		grant, expires = s.text(m, "grant"), 120
		if n, ok := m["expiresIn"].(float64); ok {
			expires = n
		}
		if !strings.HasPrefix(grant, "oc_grant_") {
			s.fail()
		}
	}) {
		return grant, expires, no, "ok"
	}
	status, no = a.rejected()
	return "", 0, no, status
}

func (r *acctRuntime) wakeInstance(token, instance string) string {
	a := r.ask("POST", "/v1/instances/"+url.PathEscape(instance)+"/wake", token, nil)
	if status := a.refusal(false); status != "" {
		return status
	}
	switch a.status {
	case 202:
		return "ok"
	case 404:
		return "unknown"
	case 429:
		return "rate_limited"
	}
	status, _ := a.rejected()
	return status
}

// The proxy for addresses outside the account service.
var acctOutside atomic.Pointer[string]

// The picture of a profile. Any failure keeps the one that is there.
func (r *acctRuntime) fetchAvatar(source string) (raw []byte, kind string) {
	u, err := url.Parse(source)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return nil, ""
	}
	r.await(func() {
		ctx, cancel := context.WithTimeout(context.Background(), acctRequestLimit)
		defer cancel()
		via := ""
		if value := acctOutside.Load(); value != nil {
			via = *value
		}
		client, ok := loginClientVia(via)
		if !ok {
			return
		}
		req, err := http.NewRequestWithContext(ctx, "GET", source, nil)
		if err != nil {
			return
		}
		req.Header.Set("Accept", "*/*")
		req.Header.Set("User-Agent", "node")
		follow := *client
		follow.CheckRedirect, follow.Timeout = nil, 0
		resp, err := follow.Do(req)
		if err != nil {
			return
		}
		defer resp.Body.Close()
		name, _, _ := strings.Cut(resp.Header.Get("Content-Type"), ";")
		name = strings.ToLower(strings.TrimSpace(name))
		if resp.StatusCode < 200 || resp.StatusCode > 299 || !acctAvatarTypes[name] {
			return
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, acctAvatarMax+1))
		if err == nil && len(body) > 0 && len(body) <= acctAvatarMax {
			raw, kind = body, name
		}
	})
	return raw, kind
}

var acctAccountID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,80}$`)
var acctShortID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
