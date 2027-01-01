package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unsafe"
)

// The requests and the lifetime of the accounts. Blood checks who asks, reads
// the body and writes the answer; every status and text is decided here, as
// routes.ts of openchamber-account and account-keys and server.ts of
// account-sync decide them.
type acctFacts struct {
	Blocked  bool   `json:"blocked"`
	Sync     bool   `json:"sync"`
	Secrets  bool   `json:"secrets"`
	Proxy    string `json:"proxy"`
	Outside  string `json:"outside"`
	OpenCode string `json:"opencode"`
	Auth     string `json:"auth"`
	Active   int    `json:"active"`
	Chats    int64  `json:"chats"`
	Logins   int64  `json:"logins"`
}
type acctCall struct {
	acctFacts
	Method  string `json:"method"`
	Path    string `json:"path"`
	Query   string `json:"query"`
	Kind    string `json:"kind"`
	Body    string `json:"body"`
	Local   bool   `json:"local"`
	Account string `json:"account"`
	Epoch   *int64 `json:"epoch"`
}
type acctAnswer struct {
	status int
	head   [][2]string
	body   []byte
}

const acctBase = "/api/openchamber-account"

var (
	acctInstanceID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	acctDigits     = regexp.MustCompile(`^\d{6}$`)
)

func acctReplyJSON(status int, v any) *acctAnswer {
	return &acctAnswer{status, [][2]string{{"Content-Type", "application/json; charset=utf-8"}}, acctJSON(v)}
}

type acctRefusal struct {
	Error string `json:"error"`
	Code  string `json:"code,omitempty"`
}
type acctSyncRefusal struct {
	Code  string `json:"code"`
	Error string `json:"error"`
}

func acctError(status int, text, code string) *acctAnswer {
	return acctReplyJSON(status, acctRefusal{text, code})
}
func acctSyncError(status int, code, text string) *acctAnswer {
	return acctReplyJSON(status, acctSyncRefusal{code, text})
}
func (a *acctAnswer) private() *acctAnswer {
	a.head = append(a.head, [2]string{"Cache-Control", "no-store"})
	return a
}

// A body express.json or express.urlencoded reads. Blood has already answered a broken one.
func (c acctCall) parsed() any {
	kind := strings.ToLower(strings.TrimSpace(strings.Split(c.Kind, ";")[0]))
	if c.Body == "" {
		return nil
	}
	if kind == "application/x-www-form-urlencoded" {
		fields, _ := url.ParseQuery(c.Body)
		out := map[string]any{}
		for name, values := range fields {
			if len(values) == 1 {
				out[name] = values[0]
				continue
			}
			list := []any{}
			for _, value := range values {
				list = append(list, value)
			}
			out[name] = list
		}
		return out
	}
	if kind != "application/json" {
		return nil
	}
	v, _ := acctParse([]byte(c.Body))
	return v
}
func (c acctCall) object() map[string]any { m, _ := c.parsed().(map[string]any); return m }

// text reads a string field, or false when it is missing or too long.
func acctField(m map[string]any, key string, low, high int) (string, bool) {
	v, ok := m[key].(string)
	return v, ok && acctLength(v) >= low && (high == 0 || acctLength(v) <= high)
}

func acctRefused(f *acctFail, fallback string) *acctAnswer {
	if f.kind == failGone {
		switch f.code {
		case "enterprise_mode":
			return acctError(403, "Enterprise mode turns OpenChamber accounts off on this server.", f.code)
		case "not_launched":
			return acctError(404, "OpenChamber accounts are not available in this build.", f.code)
		case "not_enabled":
			return acctError(503, "The account service does not take sign-ins yet.", f.code)
		case "unreachable":
			return acctError(502, "The account service could not be reached.", f.code)
		}
	}
	acctWarn("openchamber-account", fallback+" "+f.msg)
	return acctError(500, fallback, "")
}
func acctKeysRefused(f *acctFail) *acctAnswer {
	if f.kind == failAction {
		return acctError(f.status, f.msg, f.code)
	}
	acctWarn("account-keys", "request failed: "+f.msg)
	return acctError(500, "The account keys request failed", "failed")
}

func (r *acctRuntime) keysAnswer() any { return map[string]any{"accounts": r.keysStatus()} }

// Nil means that main has no such route and the request goes on.
func (r *acctRuntime) serve(c acctCall) *acctAnswer {
	if c.Method == "CALL" {
		var out any
		if f := acctTry(func() { out = r.inner(c) }); f != nil {
			acctWarn("account-keys", c.Path+": "+f.msg)
		}
		return acctReplyJSON(200, out)
	}
	lower := strings.ToLower(c.Path)
	if !strings.HasPrefix(lower, acctBase+"/") {
		return nil
	}
	if r.api == "" {
		return acctError(404, "Accounts are not available on this server", "not_launched").private()
	}
	segments := strings.Split(strings.TrimSuffix(c.Path[len(acctBase)+1:], "/"), "/")
	static := strings.Split(strings.TrimSuffix(lower[len(acctBase)+1:], "/"), "/")
	method := c.Method
	if method == "HEAD" {
		method = "GET"
	}
	at := method + " " + strings.Join(static, "/")
	switch at {
	case "GET status":
		return acctReplyJSON(200, r.status()).private()
	case "POST refresh":
		return acctReplyJSON(200, r.refreshAccounts()).private()
	case "POST sign-in":
		var install *string
		if id, ok := c.object()["installId"].(string); ok {
			if id = strings.TrimSpace(id); acctLength(id) >= 8 && acctLength(id) <= 128 {
				install = &id
			}
		}
		var out *acctAnswer
		if f := acctTry(func() { out = acctReplyJSON(200, r.startSignIn(install)) }); f != nil {
			return acctRefused(f, "Sign-in could not start")
		}
		return out
	case "DELETE sign-in":
		r.cancelSignIn()
		return acctReplyJSON(200, r.status())
	case "POST wake":
		instance, ok := acctField(c.object(), "instanceId", 1, 64)
		if !ok || !acctInstanceID.MatchString(instance) {
			return acctError(400, "Unknown machine", "")
		}
		result := ""
		if f := acctTry(func() { result = r.wake(instance) }); f != nil {
			return acctRefused(f, "Could not wake the machine").private()
		}
		switch result {
		case "woken":
			return acctReplyJSON(202, struct{}{}).private()
		case "rate_limited":
			return acctError(429, "Asked to wake this machine too often", result).private()
		}
		return acctError(404, "No signed-in account here reaches this machine", result).private()
	case "GET keys":
		return acctReplyJSON(200, r.keysAnswer()).private()
	case "POST keys/refresh":
		return acctReplyJSON(200, map[string]any{"accounts": r.refreshKeys()}).private()
	}
	if static[0] == "sync" || at == "GET sign-ins" {
		return r.serveSync(at, c)
	}
	if static[0] != "accounts" || len(static) < 3 {
		return nil
	}
	account, err := url.PathUnescape(segments[1])
	valid := err == nil && acctAccountID.MatchString(account)
	if static[2] == "keys" {
		return r.serveKeys(method, static[3:], segments[3:], account, valid, c)
	}
	if len(static) != 3 {
		return nil
	}
	unknown := acctError(400, "Unknown account", "")
	var out *acctAnswer
	switch method + " " + static[2] {
	case "POST sign-out":
		if !valid {
			return unknown
		}
		if f := acctTry(func() { out = acctReplyJSON(200, map[string]bool{"revoked": r.signOut(account)}) }); f != nil {
			return acctRefused(f, "Sign-out failed")
		}
		return out
	case "GET machines":
		if !valid {
			return unknown
		}
		if f := acctTry(func() {
			if machines := r.machines(account); machines == nil {
				out = acctError(404, "Not signed in to this account", "not_signed_in")
			} else {
				out = acctReplyJSON(200, map[string]any{"machines": machines}).private()
			}
		}); f != nil {
			return acctRefused(f, "Could not read the machines of this account")
		}
		return out
	case "POST connect-grant":
		instance, a := acctField(c.object(), "instanceId", 1, 64)
		device, b := acctField(c.object(), "machineDeviceId", 1, 64)
		if !valid || !a || !b || !acctInstanceID.MatchString(instance) || !acctInstanceID.MatchString(device) {
			return acctError(400, "Unknown account or machine", "")
		}
		lease := r.lease()
		if !c.Local && (c.Account != account || lease == nil || lease.account != account || c.Epoch == nil || float64(*c.Epoch) < lease.epoch) {
			return acctError(403, "Sign in with this account to connect to its machines.", "account_session_required")
		}
		if f := acctTry(func() { out = acctReplyJSON(200, r.connectGrant(account, instance, device)).private() }); f != nil {
			return acctRefused(f, "Could not ask for a connection").private()
		}
		return out
	case "GET avatar":
		if valid && r.unavailable() == "" {
			if row := r.rowOf(account); row != nil && row.Avatar != nil {
				if raw := r.readAvatar(*row); raw != nil {
					return &acctAnswer{200, [][2]string{{"Content-Type", row.Avatar.Type}, {"Cache-Control", "private, max-age=3600"},
						{"X-Content-Type-Options", "nosniff"}, {"Content-Security-Policy", "default-src 'none'"}}, raw}
				}
			}
		}
		return &acctAnswer{status: 404}
	}
	return nil
}

func (r *acctRuntime) serveKeys(method string, static, segments []string, account string, valid bool, c acctCall) *acctAnswer {
	var run func() any
	body := c.object()
	if len(static) >= 3 && static[0] == "enrolments" && method == "POST" {
		id, err := url.PathUnescape(segments[1])
		known := valid && err == nil && acctAccountID.MatchString(id)
		code, typed := acctField(body, "code", 1, 32)
		badCode := "Type the code shown on the new device"
		switch strings.Join(static[2:], "/") {
		case "approve", "check":
			if !known || !typed {
				return acctError(400, badCode, "bad-code").private()
			}
			if static[2] == "check" {
				run = func() any { return map[string]any{"check": r.checkCode(account, id, code)} }
				break
			}
			run = func() any {
				v := r.approve(account, id, code)
				if v.ok {
					return map[string]bool{"approved": true}
				}
				return struct {
					Approved bool `json:"approved"`
					Left     bool `json:"attemptsLeft"`
				}{false, v.left}
			}
		case "match", "deny":
			if !known {
				return acctError(400, "Unknown request", "bad-request").private()
			}
			run = func() any {
				if static[2] == "match" {
					r.startMatch(account, id)
				} else {
					r.denyEnrolment(account, id)
				}
				return nil
			}
		case "match/confirm":
			if !known || !typed || !acctDigits.MatchString(code) {
				return acctError(400, "Pick the code shown on the new device", "bad-code").private()
			}
			run = func() any {
				v := r.confirmMatch(account, id, code)
				if v.ok {
					return map[string]bool{"approved": true}
				}
				return struct {
					Approved bool   `json:"approved"`
					Reason   string `json:"reason"`
				}{false, v.reason}
			}
		default:
			return nil
		}
	} else {
		kit := func(text string) any { return map[string]string{"kit": text} }
		switch method + " " + strings.Join(static, "/") {
		case "POST setup":
			run = func() any { return kit(r.beginSetup(account)) }
		case "POST new-kit":
			run = func() any { return kit(r.beginNewKit(account)) }
		case "GET draft":
			run = func() any {
				d := r.draft(account)
				if d == nil {
					acctRefuse("no-draft", 404, "No recovery kit is waiting")
				}
				return struct {
					Kind string `json:"kind"`
					Kit  string `json:"kit"`
				}{d.kind, d.kit}
			}
		case "DELETE draft":
			run = func() any { r.discardDraft(account); return nil }
		case "POST draft/confirm":
			run = func() any {
				check, ok := acctField(body, "check", 1, 16)
				if !ok {
					acctRefuse("wrong-check", 400, "Type the last four characters of the kit")
				}
				r.confirmDraft(account, check)
				return nil
			}
		case "POST enrol":
			run = func() any {
				var code *string
				parsed := c.parsed()
				if _, object := parsed.(map[string]any); parsed != nil && !object {
					acctRefuse("bad-code", 400, "The code is 12 letters and digits")
				}
				if v, found := body["code"]; found {
					text, ok := v.(string)
					if !ok || acctLength(text) > 32 {
						acctRefuse("bad-code", 400, "The code is 12 letters and digits")
					}
					code = &text
				}
				if started := r.enrol(account, code); started != nil {
					return started
				}
				return nil
			}
		case "DELETE enrol":
			run = func() any { r.cancelEnrol(account); return nil }
		case "POST enrol/match-seen":
			run = func() any { r.confirmMatchHere(account); return nil }
		case "POST invitation":
			run = func() any { r.openInvitation(account); return nil }
		case "DELETE invitation":
			run = func() any { r.closeInvitation(account); return nil }
		case "POST restore":
			run = func() any {
				text, ok := acctField(body, "kit", 1, 128)
				if !ok {
					acctRefuse("bad-kit", 400, "Paste the recovery kit code")
				}
				r.restore(account, text)
				return nil
			}
		case "POST rejoin":
			run = func() any { r.rejoin(account); return nil }
		default:
			return nil
		}
		if !valid {
			return acctError(400, "Unknown account", "unknown_account").private()
		}
	}
	var out any
	if f := acctTry(func() {
		if out = run(); out == nil {
			out = r.keysAnswer()
		}
	}); f != nil {
		return acctKeysRefused(f).private()
	}
	return acctReplyJSON(200, out).private()
}

type acctKind struct {
	Enabled bool `json:"enabled"`
	Secret  bool `json:"secret"`
}

func acctWireItem(item *syncItem) any {
	if item == nil {
		return nil
	}
	return struct {
		Kind string         `json:"contentType"`
		Meta map[string]any `json:"meta"`
		Body string         `json:"body"`
	}{item.ContentType, item.Meta, base64.StdEncoding.EncodeToString(item.Body)}
}

func (r *acctRuntime) syncStatus() any {
	policy := r.sync.policy
	kinds := acctMap[acctKind]{}
	for _, a := range r.sync.adapters {
		kinds.set(a.ns, acctKind{r.kindEnabled(a.ns), acctSecretSpaces[a.ns]})
	}
	var status any
	if engine := r.sync.engine; engine != nil {
		shown := engine.board.snapshot()
		for _, a := range r.sync.adapters {
			row, found := shown.Spaces.m[a.ns]
			if !found || a.bound == nil || !r.kindEnabled(a.ns) || !policy.sync || !policy.secrets && acctSecretSpaces[a.ns] {
				continue
			}
			acctTry(func() {
				skipped := slices.Clone(row.Skipped)
				for _, key := range a.bound() {
					skipped = append(skipped, acctTitle{key, key, "machine-bound"})
				}
				row.Skipped = skipped
				shown.Spaces.set(a.ns, row)
			})
		}
		status = shown
	}
	return struct {
		Configured bool              `json:"configured"`
		Policy     acctWirePolicy    `json:"policy"`
		Kinds      acctMap[acctKind] `json:"kinds"`
		Status     any               `json:"status"`
	}{r.sync.engine != nil, acctWirePolicy{policy.sync, policy.secrets}, kinds, status}
}

type acctWirePolicy struct {
	Sync    bool `json:"accountSync"`
	Secrets bool `json:"accountSyncSecrets"`
}

func (r *acctRuntime) serveSync(at string, c acctCall) *acctAnswer {
	s := r.sync
	policy := s.policy
	body := c.object()
	blocked := func() *acctAnswer {
		return acctSyncError(403, "enterprise_mode", "Account sync is disabled by policy")
	}
	expected := func(text string) *acctAnswer {
		if s.engine == nil {
			text = "Account sync is off"
		}
		return acctError(400, text, "")
	}
	done := func() *acctAnswer { return acctReplyJSON(200, map[string]bool{"ok": true}) }
	fields := func(names ...string) []string {
		out := []string{}
		for _, name := range names {
			v, ok := body[name].(string)
			if !ok {
				return nil
			}
			out = append(out, v)
		}
		return out
	}
	query := acctQuery(c.Query)
	switch at {
	case "GET sign-ins":
		if !policy.sync {
			return blocked().private()
		}
		logins := []any{}
		a := s.adapter("sign-ins")
		if s.engine != nil && r.kindEnabled("sign-ins") && a != nil && a.missing != nil {
			if f := acctTry(func() { logins = a.missing() }); f != nil {
				return acctError(503, "Synced sign-ins are unavailable", "").private()
			}
		}
		return acctReplyJSON(200, map[string]any{"logins": logins}).private()
	case "POST sync/export":
		run := s.running
		if run == nil {
			return acctSyncError(409, "sync_off", "This machine does not hold the account key").private()
		}
		secrets, ok := false, c.parsed() == nil || body != nil
		if v, found := body["includeSecrets"]; found {
			secrets, ok = v.(bool)
		}
		if !ok {
			return acctSyncError(400, "bad_request", "Expected { includeSecrets: boolean }").private()
		}
		if !policy.sync {
			return blocked().private()
		}
		var raw []byte
		stamp := ""
		if f := acctTry(func() {
			raw, stamp = r.exportAccount(run, &acctTransport{r, run.keys.e.token}, secrets && policy.secrets)
		}); f != nil {
			acctWarn(acctSyncName, "export failed: "+f.msg)
			return acctSyncError(502, "export_failed", "The account data could not be read to the end; nothing was exported").private()
		}
		return &acctAnswer{200, [][2]string{{"Content-Type", "application/gzip"},
			{"Content-Disposition", `attachment; filename="openchamber-export-` + stamp + `.tar.gz"`}, {"Cache-Control", "no-store"}}, raw}
	case "GET sync/status":
		return acctReplyJSON(200, r.syncStatus())
	case "PUT sync/kinds":
		kinds, ok := acctReadKinds([]byte(c.Body))
		if !ok || c.parsed() == nil {
			return acctError(400, "Expected { namespace: boolean }", "")
		}
		next := acctMap[bool]{}
		for _, ns := range s.kinds.keys {
			next.set(ns, s.kinds.m[ns])
		}
		for _, ns := range kinds.keys {
			next.set(ns, kinds.m[ns])
		}
		s.kinds = next
		acctDurable(r.syncFile("kinds.json"), acctJSON(next))
		for _, ns := range kinds.keys {
			if kinds.m[ns] && s.sched != nil {
				s.sched.pull(ns)
				r.queueIdle(ns)
			}
		}
		return acctReplyJSON(200, map[string]any{"kinds": next})
	case "POST sync/first-sync":
		choice, _ := body["choice"].(string)
		if s.engine == nil || choice != "account" && choice != "local" {
			return expected(`Expected { choice: "account" | "local" }`)
		}
		s.engine.chooseFirst(choice)
		if s.sched != nil {
			s.sched.pull("")
		}
		r.queueIdle("")
		return done()
	case "POST sync/resolve":
		v := fields("namespace", "key", "token")
		if v == nil || s.engine == nil {
			return expected("Expected { namespace, key, token }")
		}
		if s.engine.resolve(v[0], v[1], v[2], nil) != "resolved" {
			return acctError(409, "This conflict is no longer the one shown", "")
		}
		r.personDirty(v[0])
		return done()
	case "POST sync/retire":
		ns, named := body["namespace"].(string)
		retired, told := body["retired"].(bool)
		engine := s.engine
		if !named || !told || engine == nil || s.adapter(ns) == nil {
			return expected("Expected { namespace, retired }")
		}
		if !policy.sync || acctSecretSpaces[ns] && !policy.secrets {
			return blocked()
		}
		if on, found := s.kinds.m[ns]; !retired && found && !on {
			s.kinds.set(ns, true)
			acctDurable(r.syncFile("kinds.json"), acctJSON(s.kinds))
		}
		if f := acctTry(func() { engine.setRetired(ns, retired) }); f != nil {
			acctWarn(acctSyncName, "could not change "+ns+" on the account: "+f.msg)
			return acctSyncError(502, "retire_failed", "The account could not be changed; try again")
		}
		return done()
	case "POST sync/confirm-deletes":
		v := fields("namespace", "token")
		if v == nil || s.engine == nil {
			return expected("Expected { namespace, token }")
		}
		s.engine.confirm(v[0], v[1])
		r.personDirty(v[0])
		return done()
	case "GET sync/conflict":
		ns, key := query("namespace"), query("key")
		var shown *acctConflict
		if s.engine != nil && !acctSecretSpaces[ns] {
			shown = s.engine.conflict(ns, key)
		}
		if shown == nil {
			return acctError(404, "No conflict for this item", "")
		}
		return acctReplyJSON(200, struct {
			Space  string `json:"namespace"`
			Key    string `json:"key"`
			Token  string `json:"token"`
			Base   any    `json:"base"`
			Local  any    `json:"local"`
			Remote any    `json:"remote"`
		}{ns, key, shown.token, acctWireItem(shown.base), acctWireItem(shown.local), acctWireItem(shown.remote)})
	case "GET sync/plan-conflict":
		key := query("key")
		var shown *acctConflict
		if policy.sync && r.kindEnabled("plans") && s.engine != nil {
			shown = s.engine.conflict("plans", key)
		}
		var chunks any
		if shown != nil && shown.local != nil && shown.remote != nil {
			chunks = syncMergeText(shown.base, shown.local, shown.remote)["chunks"]
		}
		if chunks == nil {
			return acctError(404, "No conflicting plan text for this item", "")
		}
		return acctReplyJSON(200, struct {
			Key    string `json:"key"`
			Token  string `json:"token"`
			Local  string `json:"local"`
			Chunks any    `json:"chunks"`
		}{key, shown.token, acctRevision(shown.local.Body), chunks})
	case "POST sync/plan-resolve":
		v := fields("key", "token", "local", "text")
		a := s.adapter("plans")
		if v == nil || acctLength(v[3]) > acctPlanBytes || s.engine == nil || a == nil {
			return expected("Expected { key, token, local, text }")
		}
		if !policy.sync {
			return blocked()
		}
		switch s.engine.resolve("plans", v[0], v[1], func(a *acctAdapter, local *syncItem) bool {
			return local != nil && acctRevision(local.Body) == v[2] && a.resolve != nil && a.resolve(v[0], v[3], string(local.Body))
		}) {
		case "gone":
			return acctSyncError(409, "conflict_changed", "This conflict is no longer the one shown")
		case "changed":
			return acctSyncError(409, "plan_changed", "The plan changed on this machine; open it again")
		}
		r.personDirty("plans")
		return done()
	case "POST sync/now":
		ns, named := body["namespace"].(string)
		_, has := body["namespace"]
		if s.engine == nil || has && !named || c.parsed() != nil && body == nil {
			return acctError(400, "Account sync is off", "")
		}
		engine := s.engine
		if ns != "" {
			engine.syncSpace(ns, true)
		} else {
			engine.syncAll()
		}
		return acctReplyJSON(200, map[string]any{"status": engine.board.snapshot()})
	}
	return nil
}

const acctPlanBytes = 1 << 20

func (r *acctRuntime) personDirty(ns string) {
	if r.sync.sched != nil {
		r.sync.sched.dirty(ns, true)
	}
}

// express reads the first value of a name; a list prints joined by commas.
func acctQuery(raw string) func(string) string {
	values, _ := url.ParseQuery(raw)
	return func(name string) string { return strings.Join(values[name], ",") }
}

// The one running set of accounts of this process.
var (
	acctHost    *acctRuntime
	acctHostMu  sync.Mutex
	acctReplies = struct {
		sync.Mutex
		last uint64
		held map[uint64][]byte
	}{held: map[uint64][]byte{}}
)

func acctCurrent() *acctRuntime {
	acctHostMu.Lock()
	defer acctHostMu.Unlock()
	return acctHost
}

func (r *acctRuntime) facts(f acctFacts) {
	setLoginProxy(f.Proxy)
	acctOutside.Store(&f.Outside)
	r.sync.policy = acctPolicy{f.Sync, f.Secrets}
	r.openCode.Store(&acctOpenCode{f.OpenCode, f.Auth})
	r.host.Active = f.Active
	r.chatEdits.Store(f.Chats)
	r.loginEdits.Store(f.Logins)
	if r.blocked != f.Blocked {
		r.blocked = f.Blocked
		r.policyChanged()
	}
}

// watchPolicy of runtime.ts.
func (r *acctRuntime) policyChanged() {
	r.announce()
	r.checkLease()
	r.beat()
}

func acctInput(input *C.char, n C.uint64_t, out any) bool {
	return n < 1<<26 && json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), out) == nil
}

//export oc_account_start
func oc_account_start(input *C.char, n C.uint64_t) C.int32_t {
	var q struct {
		acctFacts
		Dir, Config, Code, Home, API, Relay, Version, Name, Kind, Platform string
	}
	if !acctInput(input, n, &q) {
		return 0
	}
	acctHostMu.Lock()
	defer acctHostMu.Unlock()
	if acctHost != nil {
		return 0
	}
	agent := "OpenChamber/" + acctCut(q.Version, 40)
	loginAgent.Store(&agent)
	r := &acctRuntime{dir: q.Dir, configDir: q.Config, code: q.Code, home: q.Home, api: q.API, relay: q.Relay, blocked: q.Blocked,
		device: acctDeviceInfo{q.Name, q.Kind, q.Platform, acctCut(q.Version, 40)}, reachable: true,
		roots: map[string]acctRoot{}, heads: map[string]string{}, refused: map[string]bool{}, channels: map[string]*acctChannel{},
		sync: &acctSync{}, woken: make(chan struct{}, 1)}
	os.Remove(r.dir + "/projects/.account-sync/this-device.json")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.facts(q.acctFacts)
	acctHost = r
	if r.api != "" {
		if f := acctTry(r.start); f != nil {
			acctWarn("openchamber-account", "not started: "+f.msg)
		}
	}
	return 1
}

func (r *acctRuntime) start() {
	r.checkLease()
	r.after(acctFirstCheck, "openchamber-account", func() { r.validate(false) })
	r.repeat(acctRevalidate, func() { r.validate(false) })
	r.repeat(acctKeysPollEvery, func() { r.refreshKeys() })
	r.reconcile(false)
}

func (r *acctRuntime) repeat(d time.Duration, run func()) {
	tick := time.NewTicker(d)
	r.every = append(r.every, tick)
	go func() {
		for range tick.C {
			r.mu.Lock()
			if r.stopped {
				r.mu.Unlock()
				return
			}
			if f := acctTry(run); f != nil {
				acctWarn("openchamber-account", f.msg)
			}
			r.mu.Unlock()
		}
	}()
}

//export oc_account_update
func oc_account_update(input *C.char, n C.uint64_t) {
	var q struct {
		acctFacts
		Host *acctHostFacts
	}
	r := acctCurrent()
	if r == nil || !acctInput(input, n, &q) {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	before := string(acctJSON(r.host))
	if q.Host != nil {
		first := r.hosted
		r.hosted = true
		r.host = *q.Host
		r.host.Active = q.Active
		was := acctHostFacts{}
		json.Unmarshal([]byte(before), &was)
		was.Active = q.Active
		if r.api != "" && (!first || !bytes.Equal(acctJSON(was), acctJSON(r.host))) {
			acctTry(func() { r.beat() })
		}
	}
	acctTry(func() { r.facts(q.acctFacts) })
}

//export oc_account_call
func oc_account_call(input *C.char, n C.uint64_t) C.uint64_t {
	var c acctCall
	r := acctCurrent()
	if r == nil || !acctInput(input, n, &c) {
		return 0
	}
	var out *acctAnswer
	func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if f := acctTry(func() { r.facts(c.acctFacts); out = r.serve(c) }); f != nil {
			acctWarn("openchamber-account", "request failed: "+f.msg)
			out = acctError(500, "Internal server error", "")
		}
	}()
	head := struct {
		Status int         `json:"status"`
		Head   [][2]string `json:"head"`
	}{Head: [][2]string{}}
	var body []byte
	if out != nil {
		head.Status, body = out.status, out.body
		if out.head != nil {
			head.Head = out.head
		}
	}
	raw := append(append(acctJSON(head), '\n'), body...)
	acctReplies.Lock()
	defer acctReplies.Unlock()
	acctReplies.last++
	acctReplies.held[acctReplies.last] = raw
	return C.uint64_t(acctReplies.last)
}

// oc_account_take copies a waiting answer out. A buffer that is too small gets
// the size and the answer stays; the size 0 drops it.
//
//export oc_account_take
func oc_account_take(id C.uint64_t, out *C.char, limit C.uint64_t) C.uint64_t {
	acctReplies.Lock()
	defer acctReplies.Unlock()
	raw := acctReplies.held[uint64(id)]
	if len(raw) <= int(limit) {
		copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), raw)
		delete(acctReplies.held, uint64(id))
	}
	return C.uint64_t(len(raw))
}

// oc_account_next waits for what the accounts want the server to do and
// returns an id of JSON lines for oc_account_take, or 0 when nothing came.
//
//export oc_account_next
func oc_account_next(wait C.uint64_t) C.uint64_t {
	r := acctCurrent()
	if r == nil {
		return 0
	}
	take := func() []string {
		r.mu.Lock()
		defer r.mu.Unlock()
		out := r.events
		r.events = nil
		return out
	}
	lines := take()
	if len(lines) == 0 {
		select {
		case <-r.woken:
		case <-time.After(time.Duration(wait) * time.Millisecond):
		}
		if lines = take(); len(lines) == 0 {
			return 0
		}
	}
	acctReplies.Lock()
	defer acctReplies.Unlock()
	acctReplies.last++
	acctReplies.held[acctReplies.last] = []byte(strings.Join(lines, "\n") + "\n")
	return C.uint64_t(acctReplies.last)
}

//export oc_account_stop
func oc_account_stop() {
	acctHostMu.Lock()
	r := acctHost
	acctHost = nil
	acctHostMu.Unlock()
	if r == nil {
		return
	}
	r.mu.Lock()
	r.stopped = true
	done := r.stopSync()
	for _, tick := range r.every {
		tick.Stop()
	}
	r.stopFlow()
	r.project()
	for token := range r.channels {
		r.closeChannel(token)
	}
	r.mu.Unlock()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		os.Stderr.WriteString("[account-sync] stopped before the last round ended\n")
	}
}
