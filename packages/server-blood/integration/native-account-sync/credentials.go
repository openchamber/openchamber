package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"sort"
	"strings"
)

// The linked owner returns an opaque, non-secret grant generation. It must
// change on rebinding or revocation and be empty while any scope is missing.
type credentialAuthority interface {
	CredentialConnectionID() string
	SyncGrant(accountBinding, string) string
}

type sshAuthority interface {
	credentialOwner
	SyncSSH(accountBinding) (data, home string, approved func(string) bool, empty func() bool)
}

type credentialAdapter struct {
	p                       *syncAccount
	name, connection, grant string
	owner                   credentialAuthority
	ssh                     managedSSHStore
	sshFilesOnly            bool
	secrets                 *secretStore
}

func credentialSpace(ns string) bool {
	return ns == "secrets" || ns == "ssh-keys" || ns == "sign-ins"
}

func (a *credentialAdapter) live() bool { return a.p.t.round.check(a.admitted) }

func (a *credentialAdapter) admitted() bool {
	p := a.p
	if !p.binding.Allowed || !p.permitted(a.name) || p.t.blocked || !p.t.current() || p.lease.Binding() != p.binding {
		return false
	}
	raw, err := syncRead(p.t.dir, "kinds.json")
	enabled := a.name != "ssh-keys"
	if err != nil || raw != nil && !signinObject(raw, func(k string, b json.RawMessage) bool {
		if string(b) != "true" && string(b) != "false" {
			return false
		}
		if k == a.name {
			enabled = string(b) == "true"
		}
		return true
	}) {
		return false
	}
	return enabled && a.owner.SyncGrant(p.binding, a.name) == a.grant &&
		a.owner.CredentialConnectionID() == a.connection && p.lease.Current()
}

// Admission is per transaction. A generic syncStorage cannot opt into
// credential namespaces, even if it implements all of its own methods.
func (p *syncAccount) syncRegister(name string) {
	delete(p.adapters, name)
	delete(p.credentials, name)
	o, ok := p.source.(*credentialHost)
	if !ok || !p.binding.Allowed || !p.permitted(name) || p.t.blocked || !p.t.current() {
		return
	}
	a := &credentialAdapter{p: p, name: name, owner: o, grant: o.SyncGrant(p.binding, name), connection: o.CredentialConnectionID()}
	if a.grant == "" || a.connection == "" || !a.live() {
		return
	}
	switch name {
	case "sign-ins":
		if !signinAvailable(p) {
			return
		}
	case "ssh-keys":
		s, ok := p.source.(sshAuthority)
		if !ok {
			return
		}
		data, home, approved, empty := s.SyncSSH(p.binding)
		if approved == nil || empty == nil {
			return
		}
		a.sshFilesOnly = o.sshFilesOnly
		a.ssh = managedSSHStore{DataDir: data, Home: home, Approved: approved, Empty: empty, Current: a.live, Credentials: s}
	case "secrets":
		if _, ok := p.source.(secretAuthority); !ok {
			return
		}
		a.secrets = openSecretStore(p)
	default:
		return
	}
	p.credentials[name] = a
	if _, _, err := a.list(); err != nil {
		delete(p.credentials, name)
		return
	}
	p.adapters[name] = true
}

func credentialItem(value any) *syncItem {
	return &syncItem{signinJSON(value), "application/json", syncMap{}}
}

// Field order is the web adapter's sorted JSON, including null passphrases.
type sshWire struct {
	ID         string  `json:"id"`
	Passphrase *string `json:"passphrase"`
	PrivateKey string  `json:"privateKey"`
}

func sshValue(i *syncItem) *managedSSHValue {
	if i == nil {
		return nil
	}
	var w sshWire
	if json.Unmarshal(i.Body, &w) != nil || !signinSame(i, credentialItem(w)) || !sshID.MatchString(w.ID) ||
		!sshPhraseOK(w.Passphrase) || len(w.PrivateKey) == 0 || len(w.PrivateKey) > 65536 {
		return nil
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(w.PrivateKey)
	defer clear(raw)
	if err != nil || base64.StdEncoding.EncodeToString(raw) != w.PrivateKey {
		return nil
	}
	return &managedSSHValue{ID: w.ID, Passphrase: w.Passphrase, PrivateKey: w.PrivateKey}
}

func (a *credentialAdapter) valid(k string, i *syncItem) bool {
	if len(k) > 1024 || syncPath(a.name, k) == "" || i != nil && (i.ContentType != "application/json" || i.Meta == nil || len(i.Meta) != 0 || len(i.Body) > 5000000) {
		return false
	}
	switch a.name {
	case "ssh-keys":
		fp := strings.ReplaceAll(k, "%2F", "/")
		if !sshFingerprint.MatchString(fp) || signinComponent(fp) != k {
			return false
		}
		if i == nil {
			return true
		}
		// Reject an unsupported import before journaling or staging any files.
		v := sshValue(i)
		return v != nil && (v.Passphrase == nil || !a.sshFilesOnly)
	case "sign-ins":
		parts := strings.Split(k, "/")
		if len(parts) != 3 || signinRoute(parts[0]) == "" || parts[1] == "" || !syncDevice.MatchString(parts[2]) {
			return false
		}
		if i == nil {
			return true
		}
		var r signinRecord
		return json.Unmarshal(i.Body, &r) == nil && r.valid() && k == r.id()+"/"+parts[2] && signinSame(i, credentialItem(r))
	case "secrets":
		return a.validSecret(k, i)
	}
	return false
}

func (a *credentialAdapter) list() (syncListing, []string, error) {
	if !a.live() {
		return nil, nil, accountUnavailable
	}
	ctx := a.p.lease.ctx
	var items syncListing
	var replicas []string
	var err error
	switch a.name {
	case "sign-ins":
		items, replicas, err = signinList(ctx, a.p)
	case "ssh-keys":
		var rows map[string]managedSSHValue
		rows, err = a.ssh.List(ctx)
		if rows != nil {
			items = syncListing{}
			for fp, v := range rows {
				items[signinComponent(fp)] = credentialItem(sshWire{v.ID, v.Passphrase, v.PrivateKey})
			}
		}
	case "secrets":
		items, err = a.secretList(ctx)
	}
	if err != nil || items == nil || !a.live() {
		return nil, nil, accountUnavailable
	}
	for k, i := range items {
		if i == nil || !a.valid(k, i) {
			return nil, nil, accountUnavailable
		}
	}
	return items, replicas, nil
}

func (a *credentialAdapter) apply(before, after syncListing) error {
	if before == nil || after == nil || !a.live() {
		return accountUnavailable
	}
	ctx := a.p.lease.ctx
	for k := range before {
		if _, ok := after[k]; !ok {
			return accountUnavailable
		} // Deletes are explicit nulls.
	}
	var keys []string
	for k, i := range after {
		if !a.valid(k, i) || !a.valid(k, before[k]) {
			return accountUnavailable
		}
		if !signinSame(i, before[k]) {
			keys = append(keys, k)
		}
	}
	if a.name == "sign-ins" {
		if err := signinApply(ctx, a.p, before, after); err != nil {
			return err
		}
	} else {
		if a.name == "secrets" {
			// A scope can disappear between snapshot and replay. Check the
			// whole namespace before the first write, then CAS in each owner.
			current, _, err := a.list()
			if err != nil {
				return accountUnavailable
			}
			for _, k := range keys {
				if !signinSame(current[k], before[k]) && !signinSame(current[k], after[k]) {
					return syncChanged
				}
			}
		}
		sort.Strings(keys)
		for _, k := range keys {
			if !a.live() {
				return accountUnavailable
			}
			var err error
			if a.name == "ssh-keys" {
				err = a.ssh.Apply(ctx, strings.ReplaceAll(k, "%2F", "/"), sshValue(before[k]), sshValue(after[k]))
			} else {
				err = a.applySecret(ctx, k, before[k], after[k])
			}
			if err != nil {
				return accountUnavailable
			}
		}
	}
	if !a.live() {
		return accountUnavailable
	}
	return nil
}

func (p *syncAccount) storageList(ns string) (syncListing, []string, error) {
	if a := p.credentials[ns]; a != nil {
		return a.list()
	}
	if credentialSpace(ns) || p.storage == nil {
		return nil, nil, accountUnavailable
	}
	return p.storage.SyncList(p.lease.ctx, ns)
}

func (p *syncAccount) storageApply(ns string, before, after syncListing) error {
	if ns == "tasks" {
		return accountUnavailable // Schedule commits synchronously in its own writer.
	}
	if a := p.credentials[ns]; a != nil {
		return a.apply(before, after)
	}
	if credentialSpace(ns) || p.storage == nil {
		return accountUnavailable
	}
	return p.storage.SyncApply(p.lease.ctx, ns, before, after)
}

// Bind replay to the same authority, including its revocation generation.
func (a *credentialAdapter) stamp() []byte {
	return syncJSON([]string{a.connection, a.grant})
}

func (p *syncAccount) credentialLive(ns string) bool {
	return !credentialSpace(ns) || p.credentials[ns] != nil && p.credentials[ns].live()
}

func (p *syncAccount) credentialReplay(op syncWriteOp) bool {
	ns, ok := strings.CutPrefix(op.Name, "commit:")
	if !ok {
		ns, ok = strings.CutPrefix(op.Name, "apply:")
	}
	if !ok || !credentialSpace(ns) {
		return true
	}
	a := p.credentials[ns]
	return a != nil && a.live() && bytes.Equal(op.Authority, a.stamp())
}

func (p *syncAccount) credentialMissing(ctx context.Context) ([]syncMap, error) {
	if !p.credentialLive("sign-ins") {
		return nil, accountUnavailable
	}
	items, err := signinMissing(ctx, p)
	if err != nil || !p.credentialLive("sign-ins") {
		return nil, accountUnavailable
	}
	return items, nil
}
