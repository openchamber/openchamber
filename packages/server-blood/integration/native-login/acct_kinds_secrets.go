package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// secrets.ts, ssh-keys.ts and sign-ins.ts.

func acctSecretKind(ns string) *acctAdapter {
	return &acctAdapter{ns: ns, delay: 2 * time.Second, hashOnly: true, pad: true}
}

// withSourceControlFileLock: the lock file every version of this server takes.
func acctFileLock(file string, run func()) {
	lock := file + ".lock"
	if err := os.MkdirAll(filepath.Dir(file), 0777); err != nil {
		panic(err)
	}
	host, _ := os.Hostname()
	body := append(acctJSON(map[string]any{"pid": os.Getpid(), "host": host, "at": time.Now().UnixMilli(), "nonce": acctUUID()}), '\n')
	until, tried := time.Now().Add(2*time.Second), false
	for {
		out, err := os.OpenFile(lock, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			_, err = out.Write(body)
			if err = errors.Join(err, out.Close()); err != nil {
				os.Remove(lock)
				panic(err)
			}
			break
		}
		if !errors.Is(err, os.ErrExist) {
			panic(err)
		}
		if !tried {
			tried = true
			if acctReclaim(lock, host, until) {
				continue
			}
		}
		if time.Now().After(until) {
			panic(err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if own, err := os.Lstat(lock); err == nil {
		defer func() {
			if now, err := os.Lstat(lock); err == nil && os.SameFile(now, own) {
				os.Remove(lock)
			}
		}()
	}
	run()
}

// Removes the lock of an owner that is gone. Everybody does it under the guard,
// so a lock somebody took meanwhile stays.
func acctReclaim(lock, host string, until time.Time) bool {
	guard := lock + ".guard"
	for {
		out, err := os.OpenFile(guard, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			out.Close()
			break
		}
		if !errors.Is(err, os.ErrExist) {
			return false
		}
		if stat, err := os.Lstat(guard); err != nil || time.Since(stat.ModTime()) > 10*time.Second && os.Remove(guard) == nil {
			continue
		}
		if time.Now().After(until) {
			return false
		}
		time.Sleep(2 * time.Millisecond)
	}
	defer os.Remove(guard)
	seen, err := os.Lstat(lock)
	if err != nil || !seen.Mode().IsRegular() || !acctAbandoned(lock, host) {
		return false
	}
	now, err := os.Lstat(lock)
	return err == nil && os.SameFile(now, seen) && os.Remove(lock) == nil
}

func acctAbandoned(lock, host string) bool {
	raw, err := os.ReadFile(lock)
	stat, failed := os.Stat(lock)
	if err != nil || failed != nil {
		return false
	}
	var owner struct {
		PID      int
		Host     string
		Released bool
	}
	if json.Unmarshal(raw, &owner) == nil {
		if owner.Released {
			return true
		}
		if owner.PID > 0 && owner.Host == host {
			return errors.Is(syscall.Kill(owner.PID, 0), syscall.ESRCH)
		}
	}
	return time.Since(stat.ModTime()) > 5*time.Minute
}

// The credentials OpenCode holds.
func (r *acctRuntime) credentials() managedCredentialOwner {
	at := r.openCode.Load()
	if at == nil || at.url == "" {
		acctMissing("OpenCode is not connected yet")
	}
	return managedCredentialOwner{Generation: at.url, ConnectionID: func() string {
		if now := r.openCode.Load(); now != nil {
			return now.url
		}
		return ""
	}, Request: func(ctx context.Context, _, method, path string, body []byte) (int, []byte, error) {
		ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, method, at.url+path, bytes.NewReader(body))
		if err != nil {
			return 0, nil, err
		}
		if at.auth != "" {
			req.Header.Set("Authorization", at.auth)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := acctLocalClient.Do(req)
		if err != nil {
			return 0, nil, err
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(io.LimitReader(res.Body, 32<<20))
		return res.StatusCode, raw, err
	}}
}

var acctLocalClient = &http.Client{Transport: &http.Transport{Proxy: nil, IdleConnTimeout: 30 * time.Second}}

func (r *acctRuntime) credentialList() (rows []credentialEntry) {
	owner := r.credentials()
	r.await(func() { rows = acctMust(owner.CredentialList(context.Background())) })
	return rows
}

func acctProviderKeys(rows []credentialEntry) (pairs acctMap[storedKeyPair], ambiguous bool) {
	var groups acctMap[[]credentialEntry]
	for _, row := range rows {
		if row.IntegrationID != secretSSHIntegration {
			groups.set(row.IntegrationID, append(groups.m[row.IntegrationID], row))
		}
	}
	for _, id := range groups.keys {
		if pair, ok := storedPair(groups.m[id]); !ok {
			ambiguous = true
		} else if pair.current != nil {
			pairs.set(id, pair)
		}
	}
	return pairs, ambiguous
}

func acctProviderKey(v any) any {
	m, _ := v.(map[string]any)
	if text, _ := m["key"].(string); text == "" || len(m) != 1 {
		return nil
	}
	return m
}

func (r *acctRuntime) importProvider(op acctOp, id string) acctResult {
	if id == secretSSHIntegration {
		acctMissing("Invalid provider integration")
	}
	owner, rows := r.credentials(), []credentialEntry{}
	remove := func(row *credentialEntry) {
		r.await(func() {
			if err := owner.CredentialRemove(context.Background(), row.ID); err != nil {
				panic(err)
			}
		})
	}
	for _, row := range r.credentialList() {
		if row.IntegrationID == id {
			rows = append(rows, row)
		}
	}
	pair, ok := storedPair(rows)
	if !ok {
		acctMissing("Integration has multiple stored API keys")
	}
	if pair.stale != nil {
		remove(pair.stale)
	}
	var current any
	before := pair.current
	if before != nil {
		current = map[string]any{"key": before.Value.Key}
	}
	result, next, proceed := op.checked(current, acctProviderKey)
	if !proceed {
		return result
	}
	if next != nil {
		key := next.(map[string]any)["key"].(string)
		if before != nil && before.Value.Key == key {
			return result
		}
		create := credentialCreate{IntegrationID: id, Label: "API key", Activate: !pair.activeLogin, Value: credentialValue{Type: "key", Key: key}}
		if before != nil {
			create.Label, create.ID = before.Label, successorKeyID(before.ID)
		}
		r.await(func() {
			if err := owner.CredentialCreate(context.Background(), create); err != nil {
				panic(err)
			}
		})
	}
	if before != nil {
		remove(before)
	}
	return result
}

// environment/store.ts.
var (
	acctVariable  = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	acctProjectID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,512}$`)
)

func acctVariableName(name string) bool {
	return len(name) <= 256 && acctVariable.MatchString(name) && name != "__proto__"
}

func (r *acctRuntime) environmentFile() string { return filepath.Join(r.dir, "environment.json") }

func (r *acctRuntime) environment() map[string]any {
	raw := acctOptional(r.environmentFile())
	if raw == nil {
		return map[string]any{"version": float64(1)}
	}
	v, _ := acctParse(raw)
	document, _ := v.(map[string]any)
	s := acctShape{}
	values := func(entry map[string]any, field string) {
		if entry[field] == nil {
			return
		}
		rows := s.object(entry[field])
		for name, v := range rows {
			if text, ok := v.(string); !ok || !acctVariableName(name) || acctLength(text) > 32000 {
				s.fail()
			}
		}
		if len(rows) > 200 {
			s.fail()
		}
	}
	if document["version"] != float64(1) {
		s.fail()
	}
	if document["user"] != nil {
		user := s.object(document["user"])
		values(user, "variables")
		values(user, "secrets")
	}
	if document["projects"] != nil {
		for id, v := range s.object(document["projects"]) {
			entry := s.object(v)
			values(entry, "variables")
			values(entry, "secrets")
			if !acctProjectID.MatchString(id) || id == "__proto__" {
				s.fail()
			}
		}
	}
	if s.bad {
		acctMissing("environment.json does not match the expected shape")
	}
	return document
}

func acctVariables(entry any) (out acctMap[map[string]any]) {
	for _, field := range []string{"secrets", "variables"} {
		v, _ := acctOwn(entry, field)
		rows, _ := v.(map[string]any)
		for _, name := range acctSorted(rows) {
			row := out.m[name]
			if row == nil {
				row = map[string]any{}
			}
			row[strings.TrimSuffix(field, "s")] = rows[name]
			out.set(name, row)
		}
	}
	return out
}

// Which repositories are open on this machine: project-identities.json.
func (r *acctRuntime) identities() []string {
	out := []string{}
	v, _ := acctParse(acctOptional(filepath.Join(r.dir, "project-identities.json")))
	projects, _ := acctOwn(v, "projects")
	rows, _ := projects.(map[string]any)
	for _, project := range acctSorted(rows) {
		identity, _ := acctOwn(rows[project], "identity")
		id, _ := acctOwn(identity, "id")
		if text, _ := id.(string); text != "" && !slices.Contains(out, text) {
			out = append(out, text)
		}
	}
	return out
}

func acctVariableValue(v any) any {
	m, ok := v.(map[string]any)
	for key, v := range m {
		if _, text := v.(string); !text || key != "variable" && key != "secret" {
			ok = false
		}
	}
	if !ok || len(m) == 0 {
		return nil
	}
	return m
}

// importVariable changes a file requests change too.
func (r *acctRuntime) importVariable(op acctOp, identity, name string) (result acctResult) {
	r.withWrites(func() { result = r.saveVariable(op, identity, name) })
	return result
}

func (r *acctRuntime) saveVariable(op acctOp, identity, name string) acctResult {
	absent := acctResultOf(op.key, "deferred", "Project is absent on this device")
	if identity != "" && !slices.Contains(r.identities(), identity) {
		return absent
	}
	if !acctVariableName(name) || identity != "" && !acctProjectID.MatchString(identity) {
		acctMissing("Invalid environment key")
	}
	document := r.environment()
	projects, _ := document["projects"].(map[string]any)
	entry, _ := document["user"].(map[string]any)
	if identity != "" {
		entry, _ = projects[identity].(map[string]any)
	}
	var current any
	if rows := acctVariables(entry); rows.has(name) {
		current = rows.m[name]
	}
	result, next, proceed := op.checked(current, acctVariableValue)
	if !proceed {
		return result
	}
	edited := map[string]any{}
	for key, v := range entry {
		edited[key] = v
	}
	for _, field := range []string{"variables", "secrets"} {
		rows := map[string]any{}
		old, _ := edited[field].(map[string]any)
		for key, v := range old {
			rows[key] = v
		}
		delete(rows, name)
		if value, found := acctOwn(next, strings.TrimSuffix(field, "s")); found {
			if acctLength(value.(string)) > 32000 {
				acctMissing("Invalid environment update")
			}
			rows[name] = value
		}
		if delete(edited, field); len(rows) > 200 {
			acctMissing("At most 200 variables")
		} else if len(rows) > 0 {
			edited[field] = rows
		}
	}
	put := func(at map[string]any, key string) {
		if delete(at, key); len(edited) > 0 {
			at[key] = edited
		}
	}
	if identity == "" {
		put(document, "user")
	} else {
		if projects == nil {
			projects = map[string]any{}
		}
		put(projects, identity)
		if delete(document, "projects"); len(projects) > 0 {
			document["projects"] = projects
		}
	}
	acctWrite(r.environmentFile(), acctPretty(document))
	return result
}

// git/identity-storage.ts.
var (
	acctIdentityKeys = strings.Fields("id name userName userEmail account transport sshCredentialId signCommits signingKey color icon")
	acctProvider     = regexp.MustCompile(`^[a-z][a-z0-9-]{0,31}$`)
)

func acctExtension(id string) bool {
	rest, ok := strings.CutPrefix(id, "ext-")
	return ok && acctProvider.MatchString(id) && acctProvider.MatchString(rest)
}

func acctShort(v any, required bool) string {
	text, ok := v.(string)
	if !ok || acctLength(text) > 512 || required && strings.TrimSpace(text) == "" {
		return ""
	}
	return text
}

func acctIdentityAccount(v any) (out map[string]any, ok bool) {
	if v == nil {
		return nil, true
	}
	m, _ := v.(map[string]any)
	provider, instance, id := acctShort(m["provider"], true), acctShort(m["instance"], true), acctShort(m["accountId"], true)
	if len(m) != 3 || instance == "" || id == "" || !acctProvider.MatchString(provider) {
		return nil, false
	}
	if !acctExtension(provider) {
		id = strings.TrimSpace(id)
	}
	return map[string]any{"provider": provider, "instance": strings.TrimSpace(instance), "accountId": id}, true
}

// toPublicGitIdentityProfile.
func acctPublicIdentity(v map[string]any) map[string]any {
	account, _ := acctIdentityAccount(v["account"])
	transport, _ := v["transport"].(string)
	key := ""
	if transport == "ssh" {
		key = acctShort(v["sshCredentialId"], true)
	}
	if !slices.Contains([]string{"account", "ssh", "anonymous"}, transport) || transport == "account" && account == nil || transport == "ssh" && key == "" {
		transport, key = "system", ""
	}
	name := acctShort(v["name"], true)
	if name == "" {
		name = v["userName"].(string)
	}
	out := map[string]any{"id": v["id"], "name": name, "userName": v["userName"], "userEmail": v["userEmail"], "account": nil, "transport": transport}
	if account != nil {
		out["account"] = account
	}
	if key != "" {
		out["sshCredentialId"] = key
	}
	if on, ok := v["signCommits"].(bool); ok {
		out["signCommits"] = on
	}
	for _, field := range []string{"signingKey", "color", "icon"} {
		value, found := v[field]
		if text, ok := value.(string); ok && acctLength(text) <= 512 || found && value == nil {
			if out[field] = nil; ok {
				out[field] = text
			}
		}
	}
	return out
}

// parsePublicGitIdentityProfile.
func acctParseIdentity(v map[string]any, id string) map[string]any {
	bad := func() { acctMissing("Invalid public Git identity profile") }
	for key := range v {
		if !slices.Contains(acctIdentityKeys, key) {
			bad()
		}
	}
	out := map[string]any{"transport": "system", "account": nil}
	for _, field := range []string{"id", "name", "userName", "userEmail"} {
		text := acctShort(v[field], true)
		if text == "" || field == "id" && (acctLength(text) > 200 || text != id) {
			bad()
		}
		out[field] = strings.TrimSpace(text)
	}
	account, ok := acctIdentityAccount(v["account"])
	if !ok {
		bad()
	}
	if account != nil {
		out["account"] = account
	}
	if transport, found := v["transport"]; found {
		if name, _ := transport.(string); !slices.Contains([]string{"account", "ssh", "system", "anonymous"}, name) {
			bad()
		}
		out["transport"] = transport
	}
	key := ""
	if raw := v["sshCredentialId"]; raw != nil {
		text, ok := raw.(string)
		if !ok {
			bad()
		}
		key = strings.TrimSpace(text)
	}
	if out["transport"] == "account" && account == nil || (out["transport"] == "ssh") != (key != "") {
		bad()
	}
	if key != "" {
		out["sshCredentialId"] = key
	}
	if on, found := v["signCommits"]; found {
		if _, ok := on.(bool); !ok {
			bad()
		}
		out["signCommits"] = on
	}
	for _, field := range []string{"signingKey", "color", "icon"} {
		if value, found := v[field]; found {
			text, ok := value.(string)
			if value != nil && (!ok || acctLength(text) > 512) {
				bad()
			}
			if out[field] = nil; ok {
				out[field] = strings.TrimSpace(text)
			}
		}
	}
	return out
}

func acctIdentityList(file string) (rows []any, mode os.FileMode, found bool) {
	stat := acctLstat(file)
	if stat == nil {
		return nil, 0, false
	}
	if !stat.Mode().IsRegular() {
		acctMissing("Git identity profile store is invalid")
	}
	v, _ := acctParse(acctMust(os.ReadFile(file)))
	m, _ := v.(map[string]any)
	rows, ok := m["profiles"].([]any)
	if !ok || len(m) != 1 || len(rows) > 256 {
		acctMissing("Git identity profile store is invalid")
	}
	seen := map[string]bool{}
	for _, row := range rows {
		id := ""
		for _, field := range []string{"userName", "userEmail", "id"} {
			v, _ := acctOwn(row, field)
			if id, _ = v.(string); id == "" {
				acctMissing("Git identity profile store is invalid")
			}
		}
		if seen[id] {
			acctMissing("Git identity profile store is invalid")
		}
		seen[id] = true
	}
	return rows, stat.Mode().Perm(), true
}

func (r *acctRuntime) identityFiles() (file, legacy string) {
	return filepath.Join(r.dir, "git-identities.json"), filepath.Join(r.home, ".config", "openchamber", "git-identities.json")
}

func (r *acctRuntime) saveIdentities(rows []any) {
	file, _ := r.identityFiles()
	acctWrite(file, acctPretty(map[string]any{"profiles": append([]any{}, rows...)}))
}

// Called with the lock of the store held.
func (r *acctRuntime) gitIdentities() []any {
	file, legacy := r.identityFiles()
	rows, mode, found := acctIdentityList(file)
	if found {
		if mode&077 != 0 {
			r.saveIdentities(rows)
		}
		return rows
	}
	if legacy != file {
		acctFileLock(legacy, func() {
			if rows, _, found = acctIdentityList(legacy); found {
				r.saveIdentities(rows)
			}
		})
	}
	return rows
}

// Nothing for a profile that names a key only this machine has.
func (r *acctRuntime) identityValue(stored map[string]any) any {
	if v, found := stored["sshKey"]; found && v != nil && v != false && v != "" {
		return nil
	}
	profile := acctPublicIdentity(stored)
	key, _ := profile["signingKey"].(string)
	if key == "" || !acctAbsolute(key) {
		return profile
	}
	relative, err := filepath.Rel(r.home, key)
	if !filepath.IsAbs(key) || err != nil || relative == "." || relative == ".." || strings.HasPrefix(relative, "../") {
		return nil
	}
	profile["signingKey"] = "~/" + relative
	return profile
}

func (r *acctRuntime) importIdentity(op acctOp, id string) (result acctResult) {
	file, _ := r.identityFiles()
	acctFileLock(file, func() {
		rows := r.gitIdentities()
		at := slices.IndexFunc(rows, func(row any) bool { return row.(map[string]any)["id"] == id })
		var stored map[string]any
		var current any
		if at >= 0 {
			stored = rows[at].(map[string]any)
			if current = r.identityValue(stored); current == nil {
				result = acctResultOf(op.key, "deferred", "Git identity has a local key path")
				return
			}
		}
		res, next, proceed := op.checked(current, func(v any) any {
			if m, ok := v.(map[string]any); ok {
				return m
			}
			return nil
		})
		if result = res; !proceed {
			return
		}
		rows = slices.Clone(rows)
		if at >= 0 {
			rows = slices.Delete(rows, at, at+1)
		}
		if next != nil {
			profile := acctParseIdentity(next.(map[string]any), id)
			if key, _ := profile["signingKey"].(string); key != "" {
				relative, home := strings.CutPrefix(key, "~/")
				if acctAbsolute(key) || home && slices.Contains(strings.FieldsFunc(relative, func(c rune) bool { return c == '/' || c == '\\' }), "..") {
					result = acctResultOf(op.key, "rejected", "Invalid Git identity key path")
					return
				}
				if home {
					profile["signingKey"] = filepath.Join(r.home, relative)
				}
			}
			for key, v := range stored {
				if !slices.Contains(acctIdentityKeys, key) {
					profile[key] = v
				}
			}
			rows = append(rows, profile)
		}
		r.saveIdentities(rows)
	})
	return result
}

// source-control/auth-storage.ts.
func (r *acctRuntime) sourceControlFile() string {
	return filepath.Join(r.dir, "source-control-auth.json")
}

// The sections by provider. An absent file holds none.
func (r *acctRuntime) sourceControl() (providers map[string]any) {
	raw := acctOptional(r.sourceControlFile())
	if raw == nil {
		return map[string]any{"gitlab": map[string]any{"instances": map[string]any{}}, "github": map[string]any{"instances": map[string]any{}}}
	}
	v, _ := acctParse(raw)
	m, _ := v.(map[string]any)
	version, _ := m["version"].(float64)
	providers, ok := m["providers"].(map[string]any)
	if !ok || len(m) != 2 || version < 2 || version > 5 || version != float64(int(version)) {
		acctMissing("Source control auth storage is invalid")
	}
	if version == 2 {
		providers["github"] = map[string]any{"instances": map[string]any{}}
	}
	return providers
}

func acctInstances(providers map[string]any, provider string) map[string]any {
	section, found := providers[provider]
	if !found {
		return map[string]any{}
	}
	v, _ := acctOwn(section, "instances")
	instances, ok := v.(map[string]any)
	if !ok {
		acctMissing("Source control auth storage is invalid")
	}
	return instances
}

func acctCredentialRows(instance any) (out []map[string]any) {
	v, _ := acctOwn(instance, "credentials")
	rows, ok := v.([]any)
	if !ok {
		acctMissing("Source control auth storage is invalid")
	}
	for _, row := range rows {
		m, ok := row.(map[string]any)
		if id, _ := m["credentialId"].(string); !ok || id == "" {
			acctMissing("Source control auth storage is invalid")
		}
		out = append(out, m)
	}
	return out
}

func acctExtensionValue(origin string, row map[string]any) map[string]any {
	return map[string]any{"origin": origin, "token": row["token"], "user": row["user"], "scope": row["scope"]}
}

func (r *acctRuntime) extensionTokens() (out acctMap[any]) {
	acctFileLock(r.sourceControlFile(), func() {
		providers := r.sourceControl()
		for _, provider := range acctSorted(providers) {
			if !acctExtension(provider) {
				continue
			}
			instances := acctInstances(providers, provider)
			for _, origin := range acctSorted(instances) {
				for _, row := range acctCredentialRows(instances[origin]) {
					if token, _ := row["token"].(string); row["source"] == "pat" && token != "" {
						out.set(acctKey("extension", provider, row["credentialId"].(string)), acctExtensionValue(origin, row))
					}
				}
			}
		}
	})
	return out
}

func acctToken(v any) any {
	m, ok := v.(map[string]any)
	user, _ := m["user"].(map[string]any)
	for _, field := range []string{"origin", "token", "scope"} {
		if _, text := m[field].(string); !text {
			ok = false
		}
	}
	_, number := user["id"].(float64)
	_, text := user["id"].(string)
	if _, login := user["login"].(string); !ok || len(m) != 4 || !login || !number && !text {
		return nil
	}
	for key, v := range user {
		if _, text := v.(string); key != "id" && (!text || !slices.Contains([]string{"login", "avatarUrl", "name", "email"}, key)) {
			return nil
		}
	}
	return m
}

func acctSolid(v any) bool {
	text, ok := v.(string)
	return ok && text != "" && strings.TrimSpace(text) == text && !strings.ContainsAny(text, "\x00\r\n")
}

func acctExtensionOrigin(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.User != nil || origin != u.Scheme+"://"+strings.ToLower(u.Host) {
		return false
	}
	if u.Port() == "" && strings.HasSuffix(u.Host, ":") || u.Scheme == "https" && u.Port() == "443" || u.Scheme == "http" && u.Port() == "80" {
		return false
	}
	host := u.Hostname()
	return u.Scheme == "https" || u.Scheme == "http" && (host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasSuffix(host, ".localhost"))
}

func acctChooseActive(instance map[string]any) {
	first, any := any(nil), false
	for _, row := range acctCredentialRows(instance) {
		if row["status"] == "valid" && row["credentialId"] == instance["activeCredentialId"] {
			return
		}
		if first == nil || !any && row["status"] == "valid" {
			first, any = row["credentialId"], row["status"] == "valid"
		}
	}
	instance["activeCredentialId"] = first
}

func (r *acctRuntime) importToken(op acctOp, provider, id string) (result acctResult) {
	acctFileLock(r.sourceControlFile(), func() {
		providers := r.sourceControl()
		instances := acctInstances(providers, provider)
		at, previous := "", map[string]any(nil)
		for _, origin := range acctSorted(instances) {
			for _, row := range acctCredentialRows(instances[origin]) {
				if row["credentialId"] == id {
					at, previous = origin, row
				}
			}
		}
		if !acctSolid(id) || previous != nil && previous["source"] != "pat" {
			acctMissing("Source control auth storage is invalid")
		}
		var current any
		if previous != nil {
			current = acctExtensionValue(at, previous)
		}
		res, v, proceed := op.checked(current, acctToken)
		if result = res; !proceed {
			return
		}
		active := false
		if previous != nil {
			instance := instances[at].(map[string]any)
			active = instance["activeCredentialId"] == id
			instance["credentials"] = slices.DeleteFunc(slices.Clone(instance["credentials"].([]any)), func(row any) bool {
				return row.(map[string]any)["credentialId"] == id
			})
			acctChooseActive(instance)
			if len(instance["credentials"].([]any)) == 0 && instance["cliDisabled"] != true && instance["cliActive"] != true && instance["sshUrl"] == nil {
				delete(instances, at)
			}
		}
		if v != nil {
			next := v.(map[string]any)
			origin := next["origin"].(string)
			user := next["user"].(map[string]any)
			if !acctExtensionOrigin(origin) || !acctSolid(next["token"]) || !acctSolid(user["login"]) {
				acctMissing("Source control auth storage is invalid")
			}
			person := fmt.Sprint(user["id"])
			if number, ok := user["id"].(float64); ok {
				if person = strconv.FormatFloat(number, 'f', -1, 64); number <= 0 || number != float64(int64(number)) {
					acctMissing("Source control auth storage is invalid")
				}
			} else if person == "" || len(person) > 256 {
				acctMissing("Source control auth storage is invalid")
			}
			instance, _ := instances[origin].(map[string]any)
			if instance == nil {
				instance = map[string]any{"activeCredentialId": nil, "credentials": []any{}, "cliDisabled": false, "cliActive": false}
			}
			revision := float64(1)
			if held, ok := previous["revision"].(float64); ok {
				revision = held + 1
			}
			instance["credentials"] = append(slices.Clone(instance["credentials"].([]any)), map[string]any{"credentialId": id, "revision": revision,
				"providerUserId": origin + "#" + person, "token": next["token"], "user": user, "source": "pat", "scope": next["scope"], "status": "valid"})
			if instance["activeCredentialId"] == nil || active && at == origin {
				instance["activeCredentialId"] = id
			}
			instances[origin] = instance
		}
		if delete(providers, provider); len(instances) > 0 {
			providers[provider] = map[string]any{"instances": instances}
		}
		// serializeState: the lowest version that can say what is stored.
		version, addressed := 2, false
		for name, section := range providers {
			rows := map[string]any{}
			if v, _ := acctOwn(section, "instances"); v != nil {
				rows, _ = v.(map[string]any)
			}
			for _, instance := range rows {
				if link, _ := acctOwn(instance, "sshUrl"); link != nil {
					addressed = true
				}
			}
			if name == "github" && len(rows) > 0 {
				version = max(version, 3)
			} else if name != "github" && name != "gitlab" {
				version = 4
			}
		}
		if addressed {
			version = 5
		}
		if version == 2 {
			delete(providers, "github")
		}
		acctWrite(r.sourceControlFile(), acctPretty(struct {
			Version   int            `json:"version"`
			Providers map[string]any `json:"providers"`
		}{version, providers}))
	})
	return result
}

func (r *acctRuntime) secretsKind(config *acctConfigStore) *acctAdapter {
	identityFile, legacy := r.identityFiles()
	type source struct {
		scopes []string
		list   func() acctMap[any]
	}
	scopeOf := func(key string) string {
		parts := acctParts(key)
		if parts[0] != "env" {
			return parts[0]
		}
		if len(parts) > 2 && parts[1] == "project" && parts[2] != "" {
			return acctKey("env", "project", parts[2])
		}
		return "env/user"
	}
	environment := func() (out acctMap[any]) {
		document := r.environment()
		add := func(entry any, at ...string) {
			rows := acctVariables(entry)
			for _, name := range rows.keys {
				out.set(acctKey(append(slices.Clone(at), name)...), rows.m[name])
			}
		}
		add(document["user"], "env", "user")
		known := r.identities()
		projects, _ := document["projects"].(map[string]any)
		for _, identity := range acctSorted(projects) {
			if slices.Contains(known, identity) {
				add(projects[identity], "env", "project", identity)
			}
		}
		return out
	}
	identities := func(bound bool) (out acctMap[any]) {
		acctFileLock(identityFile, func() {
			for _, row := range r.gitIdentities() {
				stored := row.(map[string]any)
				if v := r.identityValue(stored); (v == nil) == bound {
					out.set(acctKey("git-identity", stored["id"].(string)), v)
				}
			}
		})
		return out
	}
	providers := func() (out acctMap[any], ambiguous bool) {
		pairs, ambiguous := acctProviderKeys(r.credentialList())
		for _, id := range pairs.keys {
			out.set(acctKey("provider", id), map[string]any{"key": pairs.m[id].current.Value.Key})
		}
		return out, ambiguous
	}
	secrets := func() (out acctMap[any], complete bool) {
		rows, complete := config.secrets()
		for _, key := range rows.keys {
			out.set(key, map[string]any{"value": rows.m[key]})
		}
		return out, complete
	}
	sources := func() []source {
		scopes := []string{"env/user"}
		for _, identity := range r.identities() {
			scopes = append(scopes, acctKey("env", "project", identity))
		}
		return []source{{scopes, environment},
			{[]string{"git-identity"}, func() acctMap[any] { return identities(false) }},
			{[]string{"extension"}, r.extensionTokens}}
	}
	a := acctSecretKind("secrets")
	a.scopeOf = scopeOf
	a.bound = func() []string { bound := identities(true); return bound.keys }
	a.list = func() acctListing {
		out := acctListing{scopes: map[string]bool{}}
		add := func(rows acctMap[any]) {
			for _, key := range rows.keys {
				out.items = append(out.items, acctListedAs(key, scopeOf(key), rows.m[key]))
			}
		}
		for _, from := range sources() {
			var rows acctMap[any]
			complete := acctTry(func() {
				if rows = from.list(); from.scopes[0] == "git-identity" && len(a.bound()) > 0 {
					panic(acctPartial)
				}
			})
			for _, scope := range from.scopes {
				out.scopes[scope] = complete == nil
			}
			add(rows)
		}
		acctTry(func() {
			rows, ambiguous := providers()
			add(rows)
			out.scopes["provider"] = !ambiguous
		})
		acctTry(func() {
			rows, complete := secrets()
			add(rows)
			out.scopes["config"] = complete
		})
		for _, scope := range []string{"provider", "config"} {
			out.scopes[scope] = out.scopes[scope]
		}
		return out
	}
	a.read = func(key string) (item *syncItem, revision string) {
		kind := acctParts(key)[0]
		var rows acctMap[any]
		if acctTry(func() {
			switch kind {
			case "provider":
				rows, _ = providers()
			case "config":
				rows, _ = secrets()
			case "env":
				rows = environment()
			case "git-identity":
				rows = identities(false)
			case "extension":
				rows = r.extensionTokens()
			}
		}) != nil {
			acctMissing("Secret store could not be read")
		}
		if !rows.has(key) {
			acctMissing("Secret is no longer available")
		}
		return acctRecord(rows.m[key])
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEach(ops, "Secret store could not apply the item", func(op acctOp) acctResult {
			parts := acctParts(op.key)
			n := len(parts)
			switch {
			case parts[0] == "provider" && n == 2 && parts[1] != "":
				return r.importProvider(op, parts[1])
			case parts[0] == "env" && n == 3 && parts[1] == "user" && parts[2] != "":
				return r.importVariable(op, "", parts[2])
			case parts[0] == "env" && n == 4 && parts[1] == "project" && parts[2] != "" && parts[3] != "":
				return r.importVariable(op, parts[2], parts[3])
			case parts[0] == "git-identity" && n == 2 && parts[1] != "":
				return r.importIdentity(op, parts[1])
			case parts[0] == "extension" && n == 3 && acctExtension(parts[1]) && parts[2] != "":
				return r.importToken(op, parts[1], parts[2])
			case parts[0] == "config":
				return config.applySecret(op)
			}
			return acctResultOf(op.key, "rejected", "Invalid secret key")
		})
	}
	a.print = func() string {
		return itoa(int(r.loginEdits.Load())) + acctStamps(r.environmentFile(), identityFile, r.sourceControlFile(), filepath.Join(r.dir, "project-identities.json"), legacy) + config.print()
	}
	return a
}

// Some of a scope was left out: it is not complete, but what is there counts.
var acctPartial = errors.New("partial")

// ssh-keys.ts.
func (r *acctRuntime) sshKind() *acctAdapter {
	file := filepath.Join(r.dir, sshIndex)
	store := func() managedSSHStore {
		return managedSSHStore{DataDir: r.dir, Home: r.home, Credentials: r.credentials(), Current: func() bool { return true },
			Approved: func(string) bool { return true }, Empty: func() bool { return true }}
	}
	// The index alone needs no OpenCode.
	records := func() []sshRecord {
		raw := acctOptional(file)
		if raw == nil {
			return nil
		}
		var state sshState
		stat := acctMust(os.Lstat(file))
		if !stat.Mode().IsRegular() || stat.Mode()&077 != 0 || json.Unmarshal(raw, &state) != nil || state.Version != 1 || state.Keys == nil {
			acctMissing("Managed SSH credential store is invalid")
		}
		return state.Keys
	}
	parse := func(v any) any {
		m, ok := v.(map[string]any)
		id, _ := m["id"].(string)
		key, _ := m["privateKey"].(string)
		phrase, text := m["passphrase"].(string)
		if !ok || len(m) != 3 || !sshID.MatchString(id) || key == "" || len(key) > 64<<10 || m["passphrase"] != nil && (!text || !sshPhraseOK(&phrase)) {
			return nil
		}
		if _, err := base64.StdEncoding.DecodeString(key); err != nil {
			return nil
		}
		return m
	}
	locked := func(run func(*sshAccess, sshState, []byte)) {
		at := store()
		r.await(func() {
			if err := at.locked(context.Background(), func(access *sshAccess) error {
				state, raw, err := access.state()
				if err == nil {
					run(access, state, raw)
				}
				return err
			}); err != nil {
				panic(err)
			}
		})
	}
	a := acctSecretKind("ssh-keys")
	a.scopeOf = func(string) string { return "ssh-keys" }
	a.list = func() acctListing {
		out := acctListing{scopes: map[string]bool{"ssh-keys": true}}
		seen := map[string]bool{}
		for _, record := range records() {
			stat, err := os.Lstat(record.Path)
			if err != nil || !stat.Mode().IsRegular() {
				out.scopes["ssh-keys"] = false
				continue
			}
			key := acctKey(record.Fingerprint)
			if seen[key] {
				acctMissing("Multiple SSH credentials use the same fingerprint")
			}
			seen[key] = true
			out.items = append(out.items, acctLocal{key, "ssh-keys", fmt.Sprintf("%s:%s:%d:%d", record.ID, record.Phrase, stat.ModTime().UnixNano(), stat.Size())})
		}
		return out
	}
	a.read = func(key string) (item *syncItem, revision string) {
		found := false
		if acctTry(func() {
			locked(func(access *sshAccess, state sshState, _ []byte) {
				for _, record := range state.Keys {
					if acctKey(record.Fingerprint) == key {
						found = true
						item, revision = acctRecord(acctMust(access.read(record)))
					}
				}
			})
		}) != nil {
			acctMissing("SSH credential could not be read")
		}
		if !found {
			acctMissing("SSH credential is no longer available")
		}
		return item, revision
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEach(ops, "SSH credential could not be imported", func(op acctOp) (result acctResult) {
			parts := acctParts(op.key)
			if len(parts) != 1 || !sshFingerprint.MatchString(parts[0]) {
				return acctResultOf(op.key, "rejected", "Invalid SSH fingerprint")
			}
			locked(func(access *sshAccess, state sshState, raw []byte) {
				var held *managedSSHValue
				var current any
				rest := []sshRecord{}
				for _, record := range state.Keys {
					if record.Fingerprint != parts[0] {
						rest = append(rest, record)
						continue
					}
					held = acctMust(access.read(record))
					current, _ = acctParse(acctJSON(held))
				}
				res, v, proceed := op.checked(current, parse)
				if result = res; !proceed {
					return
				}
				if v == nil {
					if err := access.publish(raw, rest, parts[0], held); err != nil {
						panic(err)
					}
					return
				}
				var next managedSSHValue
				if err := json.Unmarshal(acctJSON(v), &next); err != nil {
					panic(err)
				}
				if held != nil && held.ID != next.ID {
					result = acctResultOf(op.key, "deferred", "SSH key already has a local credential ID")
					return
				}
				key := acctMust(base64.StdEncoding.Strict().DecodeString(next.PrivateKey))
				if base64.StdEncoding.EncodeToString(key) != next.PrivateKey || len(rest) >= 256 || !access.verify(key, next.Passphrase, parts[0]) {
					acctMissing("Synced SSH fingerprint could not be verified")
				}
				if err := access.install(raw, rest, parts[0], held, &next, key); err != nil {
					panic(err)
				}
			})
			return result
		})
	}
	a.print = func() string { return acctStamp(file) }
	return a
}

// sign-ins.ts: which sign-ins each machine has, never what is in them.
var (
	acctForges   = []string{"github", "gitlab", "gitea", "forgejo"}
	acctCoders   = []string{"chatgpt", "openai", "xai", "opencode"}
	acctDeviceID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
)

func acctSignin(v any) any {
	m, ok := v.(map[string]any)
	s := acctShape{}
	provider := s.text(m, "provider")
	if !ok || !slices.Contains(slices.Concat(acctForges, acctCoders, []string{"linear", "claude-code"}), provider) {
		return nil
	}
	for key, v := range m {
		text, isText := v.(string)
		limit := map[string]int{"provider": 512, "account": 512, "label": 512, "instance": 512, "method": 128}[key]
		if limit == 0 || acctLength(text) > limit || key != "instance" && text == "" || key == "instance" && v != nil && !isText {
			return nil
		}
	}
	_, instance := m["instance"]
	if m["account"] == nil || m["label"] == nil || !instance {
		return nil
	}
	return m
}

func acctForgeLogins(provider string, instances map[string]any) (out []map[string]any) {
	for _, instance := range acctSorted(instances) {
		for _, row := range acctCredentialRows(instances[instance]) {
			if row["source"] == "oauth" && row["status"] == "valid" {
				login, _ := acctOwn(row["user"], "login")
				out = append(out, map[string]any{"provider": provider, "instance": instance, "account": row["providerUserId"], "label": login})
			}
		}
	}
	return out
}

func (r *acctRuntime) linearLogins(file string) (out []map[string]any) {
	raw := acctOptional(file)
	if raw == nil {
		return nil
	}
	v, _ := acctParse(raw)
	m, ok := v.(map[string]any)
	if !ok {
		acctMissing("Linear auth is unavailable")
	}
	entries, listed := m["workspaces"].([]any)
	if !listed {
		entries = []any{m}
	}
	text := func(v any, key string) string {
		field, _ := acctOwn(v, key)
		out, _ := field.(string)
		return strings.TrimSpace(out)
	}
	seen := map[string]bool{}
	for _, entry := range entries {
		if text(entry, "accessToken") == "" {
			acctMissing("Linear auth is unavailable")
		}
		organization, _ := acctOwn(entry, "organization")
		user, _ := acctOwn(entry, "user")
		id := ""
		for _, v := range []string{text(entry, "workspaceId"), text(organization, "id"), text(user, "id"), "legacy"} {
			if id == "" {
				id = v
			}
		}
		if seen[id] {
			continue
		}
		seen[id] = true
		label := text(organization, "name")
		if label == "" {
			label = text(user, "displayName")
		}
		if label == "" {
			label = id
		}
		out = append(out, map[string]any{"provider": "linear", "instance": nil, "account": id, "label": label})
	}
	return out
}

var acctMail = regexp.MustCompile(`^[^\s@]+@[^\s@]+$`)

func (r *acctRuntime) claudeLogins() (out []map[string]any) {
	r.await(func() {
		env := slices.DeleteFunc(os.Environ(), func(row string) bool {
			name, _, _ := strings.Cut(row, "=")
			return name == "ANTHROPIC_API_KEY" || name == "ANTHROPIC_AUTH_TOKEN" || name == "CLAUDE_CODE_OAUTH_TOKEN"
		})
		run := func(name string, args ...string) (string, error) {
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			defer cancel()
			cmd := exec.CommandContext(ctx, name, args...)
			cmd.Env = env
			raw, err := cmd.Output()
			return strings.TrimSpace(string(raw)), err
		}
		text, err := run("claude", "auth", "status", "--json")
		if text == "" && err != nil {
			shell := os.Getenv("SHELL")
			if shell == "" {
				shell = "/bin/zsh"
			}
			found, _ := run(shell, "-lic", "command -v claude")
			if fields := strings.Fields(found); len(fields) > 0 {
				text, err = run(fields[len(fields)-1], "auth", "status", "--json")
			}
		}
		if text == "" {
			if errors.Is(err, exec.ErrNotFound) || errors.Is(err, os.ErrNotExist) {
				return
			}
			acctMissing("Claude login could not be read")
		}
		v, _ := acctParse([]byte(text))
		m, _ := v.(map[string]any)
		on, ok := m["loggedIn"].(bool)
		if !ok {
			acctMissing("Claude login could not be read")
		}
		if !on {
			return
		}
		account, label := "claude-code", "Claude Agent"
		if email, _ := m["email"].(string); acctMail.MatchString(email) {
			account = strings.ToLower(email)
			label = account
		}
		out = append(out, map[string]any{"provider": "claude-code", "instance": nil, "account": account, "label": label})
	})
	return out
}

func (r *acctRuntime) signinsKind(at acctPlace) *acctAdapter {
	device := at.device
	cacheFile := r.syncFile("sign-ins-" + acctRevision([]byte(acctKey(at.inc, device))) + ".json")
	githubFile, linearFile := filepath.Join(r.dir, "github-auth.json"), filepath.Join(r.dir, "linear-auth.json")
	claude := os.Getenv("CLAUDE_CONFIG_DIR")
	if claude == "" {
		claude = filepath.Join(r.home, ".claude")
	}
	type source struct {
		providers []string
		list      func() []map[string]any
	}
	sources := []source{
		{[]string{"github"}, func() (out []map[string]any) {
			acctFileLock(githubFile, func() {
				raw := acctOptional(githubFile)
				if raw == nil {
					return
				}
				v, _ := acctParse(raw)
				if version, _ := acctOwn(v, "version"); version != float64(2) && version != float64(3) {
					acctMissing("GitHub auth storage is invalid")
				}
				m, ok := v.(map[string]any)
				instances, listed := m["instances"].(map[string]any)
				if !listed {
					providers, _ := m["providers"].(map[string]any)
					instances = acctInstances(providers, "github")
				}
				if ok {
					out = acctForgeLogins("github", instances)
				}
			})
			return out
		}},
		{acctForges, func() (out []map[string]any) {
			acctFileLock(r.sourceControlFile(), func() {
				providers := r.sourceControl()
				for _, provider := range acctForges {
					out = append(out, acctForgeLogins(provider, acctInstances(providers, provider))...)
				}
			})
			return out
		}},
		{[]string{"linear"}, func() []map[string]any { return r.linearLogins(linearFile) }},
		{acctCoders, func() (out []map[string]any) {
			for _, row := range r.credentialList() {
				if !slices.Contains(acctCoders, row.IntegrationID) || row.Value.Type != "oauth" {
					continue
				}
				account, _ := row.Value.Metadata["accountID"].(string)
				if account == "" {
					if account, _ = row.Value.Metadata["orgID"].(string); account == "" {
						account = row.IntegrationID
					}
				}
				out = append(out, map[string]any{"provider": row.IntegrationID, "account": account, "label": account, "method": row.Value.MethodID, "instance": nil})
			}
			return out
		}},
		{[]string{"claude-code"}, r.claudeLogins},
	}
	local := func(provider string) (scopes map[string]bool, entries acctMap[any]) {
		scopes = map[string]bool{}
		for _, from := range sources {
			if provider != "" && !slices.Contains(from.providers, provider) {
				continue
			}
			var rows []map[string]any
			whole := acctTry(func() {
				rows = from.list()
				for _, row := range rows {
					if acctSignin(row) == nil {
						acctMissing("Invalid sign-in")
					}
				}
			}) == nil
			for _, name := range from.providers {
				scope := acctKey(device, name)
				held, found := scopes[scope]
				scopes[scope] = whole && (held || !found)
			}
			if whole {
				for _, row := range rows {
					entries.set(acctKey(row["provider"].(string), row["account"].(string), device), row)
				}
			}
		}
		return scopes, entries
	}
	cached := func() map[string]any {
		raw := acctOptional(cacheFile)
		if raw == nil {
			return map[string]any{}
		}
		v, _ := acctParse(raw)
		rows, ok := v.(map[string]any)
		for _, row := range rows {
			ok = ok && acctSignin(row) != nil
		}
		if !ok {
			acctMissing("Synced sign-ins are unavailable")
		}
		return rows
	}
	scopeOf := func(key string) string {
		parts := acctParts(key)
		if len(parts) > 2 && parts[2] == device && parts[0] != "" {
			return acctKey(device, parts[0])
		}
		return "other-devices"
	}
	a := &acctAdapter{ns: "sign-ins", delay: acctUsual, scopeOf: scopeOf}
	a.list = func() acctListing {
		scopes, entries := local("")
		scopes["other-devices"] = false
		out := acctListing{scopes: scopes}
		acctTry(func() {
			rows := cached()
			for _, key := range acctSorted(rows) {
				entries.set(key, rows[key])
			}
		})
		for _, key := range entries.keys {
			out.items = append(out.items, acctListedAs(key, scopeOf(key), entries.m[key]))
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		var entry any
		if scopeOf(key) == "other-devices" {
			entry = cached()[key]
		} else {
			_, entries := local(acctParts(key)[0])
			entry = entries.m[key]
		}
		if entry == nil {
			acctMissing("Sign-in is no longer available")
		}
		return acctRecord(entry)
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		var rows map[string]any
		if acctTry(func() { rows = cached() }) != nil {
			for _, op := range ops {
				out = append(out, acctResultOf(op.key, "deferred", "Synced sign-ins are unavailable"))
			}
			return out
		}
		updated := false
		for _, op := range ops {
			parts := acctParts(op.key)
			if len(parts) != 3 || parts[0] == "" || parts[1] == "" || !acctDeviceID.MatchString(parts[2]) || parts[2] == device {
				out = append(out, acctResultOf(op.key, "rejected", "Sign-in belongs to an invalid or local device"))
				continue
			}
			result, next, proceed := op.checked(rows[op.key], func(v any) any {
				m, ok := acctSignin(v).(map[string]any)
				if !ok || acctKey(m["provider"].(string), m["account"].(string), parts[2]) != op.key {
					return nil
				}
				return m
			})
			out = append(out, result)
			if !proceed {
				continue
			}
			if updated = true; next != nil {
				rows[op.key] = next
			} else {
				delete(rows, op.key)
			}
		}
		if updated {
			acctDurable(cacheFile, acctJSON(rows))
		}
		return out
	}
	a.print = func() string {
		return itoa(int(r.loginEdits.Load())) + acctStamps(githubFile, r.sourceControlFile(), linearFile, filepath.Join(claude, ".credentials.json"), filepath.Join(r.home, ".claude.json"))
	}
	a.missing = func() []any {
		scopes, entries := local("")
		present := map[string]bool{}
		for _, v := range entries.m {
			row := v.(map[string]any)
			present[acctKey(row["provider"].(string), row["account"].(string))] = true
		}
		var logins acctMap[map[string]any]
		rows := cached()
		for _, key := range acctSorted(rows) {
			parts, row := acctParts(key), rows[key].(map[string]any)
			provider := row["provider"].(string)
			id := acctKey(provider, row["account"].(string))
			if len(parts) < 3 || parts[2] == device || present[id] || !scopes[acctKey(device, provider)] {
				continue
			}
			login := logins.m[id]
			if login == nil {
				action := map[string]any{"type": "opencode", "integrationId": provider}
				if method := row["method"]; method != nil {
					action["methodId"] = method
				}
				switch {
				case slices.Contains(acctForges, provider):
					action = map[string]any{"type": "source-control", "provider": provider, "instance": row["instance"]}
				case provider == "linear":
					action = map[string]any{"type": "linear"}
				case provider == "claude-code":
					action = map[string]any{"type": "claude-cli"}
				}
				login = map[string]any{"devices": []any{}, "action": action}
				for key, v := range row {
					login[key] = v
				}
			}
			login["devices"] = append(login["devices"].([]any), parts[2])
			logins.set(id, login)
		}
		out := []any{}
		for _, id := range logins.keys {
			out = append(out, logins.m[id])
		}
		return out
	}
	return a
}
