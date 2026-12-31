package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"sort"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// Each read covers all instances, including inactive accounts. A nil slice
// means unavailable. Only the linked owners can establish an empty result.
type signinOwner interface {
	CredentialConnectionID() string
	SigninOAuth(context.Context) ([]signinRecord, error)
	SigninGitHub(context.Context) ([]signinSCM, error)
	SigninSourceControl(context.Context) ([]signinSCM, error)
	SigninLinear(context.Context) ([]signinWorkspace, error)
	SigninClaude(context.Context) (signinCLI, error)
}

type signinSCM struct {
	Provider, Instance, Source, Status, ProviderUserID, Login string
}
type signinWorkspace struct{ WorkspaceID, Organization, DisplayName string }
type signinCLI struct {
	Connected       bool
	Reason, Account string
}

// Field order is the web adapter's sorted JSON order.
type signinRecord struct {
	Account  string  `json:"account"`
	Instance *string `json:"instance"`
	Label    string  `json:"label"`
	Method   *string `json:"method,omitempty"`
	Provider string  `json:"provider"`
}

func signinRoute(provider string) string {
	switch provider {
	case "github", "gitlab", "gitea", "forgejo":
		return "source-control"
	case "linear":
		return "linear"
	case "claude-code":
		return "claude-cli"
	case "chatgpt", "openai", "xai", "opencode":
		return "opencode"
	}
	return ""
}

func signinText(s string, max int) bool {
	return utf8.ValidString(s) && len(s) <= 3*max && len(utf16.Encode([]rune(s))) <= max
}

func (r signinRecord) valid() bool {
	return signinRoute(r.Provider) != "" && r.Account != "" && signinText(r.Account, 512) &&
		r.Label != "" && signinText(r.Label, 512) &&
		(r.Instance == nil || signinText(*r.Instance, 512)) &&
		(r.Method == nil || *r.Method != "" && signinText(*r.Method, 128))
}

func signinComponent(s string) string {
	return strings.NewReplacer("%", "%25", "/", "%2F").Replace(norm.NFC.String(s))
}
func (r signinRecord) id() string { return r.Provider + "/" + signinComponent(r.Account) }

// JSON.stringify leaves line separators literal. Never rewrite a quoted
// backslash followed by the six characters of a JSON escape.
func signinJSON(v any) []byte {
	b := syncJSON(v)
	if !bytes.Contains(b, []byte(`\u202`)) {
		return b
	}
	out := make([]byte, 0, len(b))
	for len(b) > 0 {
		switch {
		case bytes.HasPrefix(b, []byte(`\\`)):
			out = append(out, b[:2]...)
			b = b[2:]
		case bytes.HasPrefix(b, []byte(`\u2028`)), bytes.HasPrefix(b, []byte(`\u2029`)):
			out = append(out, 0xe2, 0x80, 0xa8+b[5]-'8')
			b = b[6:]
		default:
			out = append(out, b[0])
			b = b[1:]
		}
	}
	return out
}

type signinView struct {
	ctx              context.Context
	p                *syncAccount
	connection, file string
	raw              []byte
	items            syncListing
	replicas         []string
	incomplete       map[string]bool
}

func signinAvailable(p *syncAccount) bool {
	_, local := p.source.(signinOwner)
	return local
}

func (v *signinView) current() bool { return v.p.t.round.check(v.admitted) }

func (v *signinView) admitted() bool {
	p := v.p
	if !p.credentialLive("sign-ins") || v.ctx.Err() != nil || !p.current() || !p.t.current() || p.lease.Binding() != p.binding ||
		p.source.(signinOwner).CredentialConnectionID() != v.connection {
		return false
	}
	raw, err := syncRead(p.t.dir, "kinds.json")
	flags := map[string]bool{}
	if err != nil || raw != nil && (json.Unmarshal(raw, &flags) != nil || flags == nil) {
		return false
	}
	enabled, set := flags["sign-ins"]
	return (!set || enabled) && v.ctx.Err() == nil && p.lease.Current()
}

func (v *signinView) add(records []signinRecord, failed bool, providers ...string) {
	for _, r := range records {
		if !r.valid() {
			failed = true
			break
		}
	}
	if failed {
		for _, provider := range providers {
			v.incomplete[provider] = true
		}
		return
	}
	for _, r := range records {
		v.items[r.id()+"/"+v.p.binding.Device] = &syncItem{signinJSON(r), "application/json", syncMap{}}
	}
}

func (v *signinView) local() error {
	owner := v.p.source.(signinOwner)
	for i, list := range []func(context.Context) ([]signinSCM, error){owner.SigninGitHub, owner.SigninSourceControl} {
		if !v.current() {
			return accountUnavailable
		}
		rows, err := list(v.ctx)
		providers := []string{"github"}
		if i == 1 {
			providers = append(providers, "gitlab", "gitea", "forgejo")
		}
		var records []signinRecord
		for _, row := range rows {
			if row.Source != "oauth" || row.Status != "valid" || signinRoute(row.Provider) != "source-control" {
				continue
			}
			if i == 0 && row.Provider != "github" {
				return accountUnavailable
			}
			instance := row.Instance
			records = append(records, signinRecord{row.ProviderUserID, &instance, row.Login, nil, row.Provider})
		}
		v.add(records, err != nil || rows == nil, providers...)
	}
	if !v.current() {
		return accountUnavailable
	}
	workspaces, err := owner.SigninLinear(v.ctx)
	var records []signinRecord
	for _, w := range workspaces {
		label := w.Organization
		if label == "" {
			label = w.DisplayName
		}
		if label == "" {
			label = w.WorkspaceID
		}
		records = append(records, signinRecord{Account: w.WorkspaceID, Label: label, Provider: "linear"})
	}
	v.add(records, err != nil || workspaces == nil, "linear")
	if !v.current() {
		return accountUnavailable
	}
	records, err = owner.SigninOAuth(v.ctx)
	for _, r := range records {
		if signinRoute(r.Provider) != "opencode" || r.Instance != nil {
			return accountUnavailable
		}
	}
	v.add(records, err != nil || records == nil, "chatgpt", "openai", "xai", "opencode")
	if !v.current() {
		return accountUnavailable
	}
	cli, err := owner.SigninClaude(v.ctx)
	records = nil
	if cli.Connected {
		id, label := cli.Account, cli.Account
		if id == "" {
			id, label = "claude-code", "Claude Agent"
		}
		records = []signinRecord{{Account: id, Label: label, Provider: "claude-code"}}
	}
	v.add(records, err != nil || !cli.Connected && cli.Reason != "logged-out" && cli.Reason != "not-installed", "claude-code")
	return nil
}

func signinOpen(ctx context.Context, p *syncAccount) (*signinView, error) {
	if !signinAvailable(p) || ctx.Err() != nil || !p.current() || !p.binding.Allowed || !syncDevice.MatchString(p.binding.Device) || p.binding.Incarnation == "" {
		return nil, accountUnavailable
	}
	connection := p.source.(signinOwner).CredentialConnectionID()
	if connection == "" {
		return nil, accountUnavailable
	}
	id := signinComponent(p.binding.Incarnation)
	if strings.HasPrefix(id, "$") {
		id = "%24" + id[1:]
	}
	v := &signinView{ctx: ctx, p: p, connection: connection, file: "sign-ins-" + syncHash([]byte(id+"/"+p.binding.Device)) + ".json", items: syncListing{}, incomplete: map[string]bool{}}
	if v.local() != nil || !v.current() {
		return nil, accountUnavailable
	}
	raw, err := syncRead(p.t.dir, v.file)
	if err != nil || raw != nil && !v.cache(raw) || !v.current() {
		return nil, accountUnavailable
	}
	v.raw = raw
	return v, nil
}

// Decode objects in insertion order, rejecting duplicate and extra fields.
func signinObject(raw []byte, visit func(string, json.RawMessage) bool) bool {
	d := json.NewDecoder(bytes.NewReader(raw))
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return false
	}
	seen := map[string]bool{}
	for d.More() {
		tok, err := d.Token()
		k, ok := tok.(string)
		var value json.RawMessage
		if err != nil || !ok || seen[k] || d.Decode(&value) != nil || !visit(k, value) {
			return false
		}
		seen[k] = true
	}
	if tok, err := d.Token(); err != nil || tok != json.Delim('}') {
		return false
	}
	_, err := d.Token()
	return err == io.EOF
}

func (v *signinView) remote(key string, r signinRecord) bool {
	device := key[strings.LastIndexByte(key, '/')+1:]
	return r.valid() && syncDevice.MatchString(device) && device != v.p.binding.Device && key == r.id()+"/"+device
}

func (v *signinView) cache(raw []byte) bool {
	return utf8.Valid(raw) && signinObject(raw, func(key string, value json.RawMessage) bool {
		instance := false
		if !signinObject(value, func(field string, b json.RawMessage) bool {
			switch field {
			case "instance":
				instance = true
			case "provider", "label", "account":
			case "method":
				return string(b) != "null"
			default:
				return false
			}
			return true
		}) || !instance {
			return false
		}
		var r signinRecord
		if json.Unmarshal(value, &r) != nil || !v.remote(key, r) {
			return false
		}
		v.items[key] = &syncItem{signinJSON(r), "application/json", syncMap{}}
		v.replicas = append(v.replicas, key)
		return true
	})
}

func signinList(ctx context.Context, p *syncAccount) (syncListing, []string, error) {
	v, err := signinOpen(ctx, p)
	if err != nil || len(v.incomplete) > 0 {
		return nil, nil, accountUnavailable
	}
	return v.items, v.replicas, nil
}

func signinMissing(ctx context.Context, p *syncAccount) ([]syncMap, error) {
	v, err := signinOpen(ctx, p)
	if err != nil {
		return nil, err
	}
	out := []syncMap{}
	byID := map[string]syncMap{}
	for _, key := range v.replicas {
		var r signinRecord
		if json.Unmarshal(v.items[key].Body, &r) != nil {
			return nil, accountUnavailable
		}
		id := r.id()
		if v.incomplete[r.Provider] || v.items[id+"/"+p.binding.Device] != nil {
			continue
		}
		login := byID[id]
		if login == nil {
			action := syncMap{"type": signinRoute(r.Provider)}
			login = syncMap{"account": r.Account, "label": r.Label, "provider": r.Provider, "instance": r.Instance, "action": action, "devices": []string{}}
			if r.Method != nil {
				login["method"] = *r.Method
			}
			switch signinRoute(r.Provider) {
			case "source-control":
				action["provider"], action["instance"] = r.Provider, r.Instance
			case "opencode":
				action["integrationId"] = r.Provider
				if r.Method != nil {
					action["methodId"] = *r.Method
				}
			}
			byID[id] = login
			out = append(out, login)
		}
		login["devices"] = append(login["devices"].([]string), key[len(id)+1:])
	}
	if !v.current() {
		return nil, accountUnavailable
	}
	return out, nil
}

func signinSame(a, b *syncItem) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.ContentType == b.ContentType && a.Meta != nil && b.Meta != nil && len(a.Meta) == 0 && len(b.Meta) == 0 && bytes.Equal(a.Body, b.Body)
}

func signinApply(ctx context.Context, p *syncAccount, before, after syncListing) error {
	if before == nil || after == nil {
		return accountUnavailable
	}
	v, err := signinOpen(ctx, p)
	if err != nil || len(v.incomplete) > 0 {
		return accountUnavailable
	}
	keys := map[string]bool{}
	for _, listing := range []syncListing{before, after, v.items} {
		for key := range listing {
			keys[key] = true
		}
	}
	next := map[string]json.RawMessage{}
	changed := false
	for key := range keys {
		old, newItem, now := before[key], after[key], v.items[key]
		if strings.HasSuffix(key, "/"+p.binding.Device) {
			if !signinSame(old, newItem) || !signinSame(now, old) {
				return syncChanged
			}
			continue
		}
		for _, item := range []*syncItem{old, newItem} {
			if item == nil {
				continue
			}
			var r signinRecord
			if item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 || json.Unmarshal(item.Body, &r) != nil || !v.remote(key, r) || !bytes.Equal(item.Body, signinJSON(r)) {
				return accountUnavailable
			}
		}
		if !signinSame(now, newItem) {
			if !signinSame(now, old) {
				return syncChanged
			}
			changed = true
		}
		if newItem != nil {
			next[key] = newItem.Body
		}
	}
	if !v.current() {
		return accountUnavailable
	}
	if !changed {
		return nil
	}
	order := v.replicas
	var added []string
	for key := range next {
		if v.items[key] == nil {
			added = append(added, key)
		}
	}
	sort.Strings(added)
	var data bytes.Buffer
	data.WriteByte('{')
	for _, key := range append(order, added...) {
		if next[key] == nil {
			continue
		}
		if data.Len() > 1 {
			data.WriteByte(',')
		}
		data.Write(signinJSON(key))
		data.WriteByte(':')
		data.Write(next[key])
	}
	data.WriteByte('}')
	if data.Len() > 64<<20 || !v.current() {
		return accountUnavailable
	}
	if err := syncWriteChecked(p.t.dir, v.file, v.raw, data.Bytes(), v.current); err != nil {
		return err
	}
	if !v.current() {
		return accountUnavailable
	}
	return nil
}
