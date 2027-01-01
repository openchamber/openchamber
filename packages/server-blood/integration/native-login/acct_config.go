package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Editing JSON a person also edits, then opencode.json as synced data:
// config-files.ts, config-secret-fields.ts, config-staging.ts and config-values.ts.

func acctClone(v any) any {
	switch v := v.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for key, child := range v {
			out[key] = acctClone(child)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for i, child := range v {
			out[i] = acctClone(child)
		}
		return out
	}
	return v
}

type acctDocument struct {
	raw     []byte
	node    *configNode // nil when the file holds no object yet
	comment bool
	value   map[string]any
}

// A missing or blank file is an empty object.
func acctOpen(file string) acctDocument {
	doc := acctDocument{raw: acctOptional(file), value: map[string]any{}}
	text := bytes.TrimPrefix(doc.raw, []byte("\xef\xbb\xbf"))
	if len(bytes.TrimSpace(text)) == 0 {
		return doc
	}
	node, err := configDecode(doc.raw)
	if err != nil {
		if doc.comment = acctOnlyComments(text); doc.comment {
			return doc
		}
		panic(errors.New(filepath.Base(file) + " is not a JSON object"))
	}
	doc.node = node
	doc.value = acctClone(node.value).(map[string]any)
	return doc
}

func acctOnlyComments(raw []byte) bool {
	masked, err := configMask(append(bytes.Clone(raw), []byte("\n{}")...))
	return err == nil && string(bytes.TrimSpace(masked)) == "{}"
}

// The text main would write: what did not change keeps its place, and a file
// without comments keeps the two-space layout.
func (doc acctDocument) text() []byte {
	pretty := func(raw []byte) []byte {
		var out bytes.Buffer
		if json.Indent(&out, raw, "", "  ") != nil {
			return raw
		}
		return out.Bytes()
	}
	if doc.node == nil {
		fresh := pretty(acctCanonical(doc.value))
		if doc.comment {
			return append(append(bytes.TrimRight(doc.raw, " \t\r\n"), '\n'), fresh...)
		}
		return fresh
	}
	var out bytes.Buffer
	out.Write(doc.raw[:doc.node.start])
	doc.node.render(&out, doc.raw, doc.value)
	out.Write(doc.raw[doc.node.end:])
	if json.Valid(doc.raw) {
		tail := doc.raw[len(bytes.TrimRight(doc.raw, " \t\r\n")):]
		return append(pretty(bytes.TrimSpace(out.Bytes())), tail...)
	}
	return out.Bytes()
}

var (
	acctSecretFields = strings.Fields("apikey clientsecret password passphrase token secret authorization accesstoken refreshtoken idtoken privatekey authtoken bearertoken secretaccesskey sessiontoken")
	acctSecretMaps   = []string{"headers", "env", "environment"}
	acctSafeFlags    = []string{"-y", "--yes", "--stdio"}
	acctOAuthState   = strings.Fields("accesstoken refreshtoken idtoken expiresat token tokens verifier codeverifier")
	acctCallbacks    = []string{"redirecturi", "callbackport"}
	acctEndpoints    = strings.Fields("api url baseurl endpoint server authorizationendpoint tokenendpoint authservermetadataurl")
	acctConfigRef    = regexp.MustCompile(`(?i)\{(?:env|file):[^}]+\}`)
	acctFileRef      = regexp.MustCompile(`^\{file:(.+)\}$`)
	acctURLStart     = regexp.MustCompile(`(?i)^(https?|file)://`)
	acctURLSecret    = regexp.MustCompile(`(?i)token|secret|password|key|auth`)
	acctDrive        = regexp.MustCompile(`^[A-Za-z]:[\\/]`)
	acctAuthority    = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
)

func acctFieldName(field string) string {
	return strings.NewReplacer("-", "", "_", "").Replace(strings.ToLower(field))
}
func acctSecretMap(field string) bool { return slices.Contains(acctSecretMaps, acctFieldName(field)) }
func acctSecretField(field, parent string) bool {
	return acctSecretMap(parent) || slices.Contains(acctSecretFields, acctFieldName(field)) || acctFieldName(parent) == "tls" && acctFieldName(field) == "key"
}
func acctAbsolute(value string) bool {
	return strings.HasPrefix(value, "/") || strings.HasPrefix(value, `\`) || acctDrive.MatchString(value)
}
func acctOpaqueCommand(args []any) bool {
	for _, arg := range args[min(1, len(args)):] {
		if text, ok := arg.(string); !ok || !slices.Contains(acctSafeFlags, text) && !acctAbsolute(text) {
			return true
		}
	}
	return false
}

func acctHasSecrets(v any, field, parent string) bool {
	if acctSecretField(field, parent) {
		return true
	}
	switch v := v.(type) {
	case []any:
		if acctFieldName(field) == "command" && acctOpaqueCommand(v) {
			return true
		}
		for _, child := range v {
			if acctHasSecrets(child, "", field) {
				return true
			}
		}
	case map[string]any:
		for key, child := range v {
			if acctHasSecrets(child, key, field) {
				return true
			}
		}
	}
	return false
}

// writeConfig.
func acctSaveConfig(file string, doc acctDocument) {
	if stat, err := os.Stat(file); err == nil {
		if stat.Mode().Perm()&0200 == 0 {
			acctMissing("OpenCode configuration at " + file + " is read-only")
		}
		if doc.node == nil || !acctHasSecrets(doc.node.value, "", "") {
			backup := file + ".openchamber.backup"
			os.Remove(backup)
			if err := os.WriteFile(backup, doc.raw, stat.Mode().Perm()); err != nil {
				panic(err)
			}
		}
	}
	if acctHasSecrets(doc.value, "", "") {
		target := file
		if real, err := filepath.EvalSymlinks(file); err == nil {
			target = real
		}
		acctWriteUser(target, doc.text(), 0600)
		return
	}
	acctReplace(file, doc.text(), 0644)
}

type acctGone struct{} // undefined

// The visitor answers with another value, acctGone{}, or the value itself and false.
func acctWalkValue(v any, parts []string, visit func(any, []string) (any, bool)) any {
	if next, replaced := visit(v, parts); replaced {
		return next
	}
	at := func(key string) []string { return append(slices.Clone(parts), key) }
	switch v := v.(type) {
	case []any:
		out := make([]any, len(v))
		for i, child := range v {
			if out[i] = acctWalkValue(child, at(strconv.Itoa(i)), visit); out[i] == (any)(acctGone{}) {
				out[i] = nil
			}
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for key, child := range v {
			next := acctWalkValue(child, at(key), visit)
			if _, gone := next.(acctGone); !gone {
				out[key] = next
			}
		}
		return out
	}
	return v
}

func acctLast(parts []string, back int) string {
	if len(parts) < back {
		return ""
	}
	return parts[len(parts)-back]
}
func acctCredentialAt(parts []string) bool {
	return acctSecretField(acctLast(parts, 1), acctLast(parts, 2))
}
func acctSafePart(part string) bool {
	return part != "__proto__" && part != "constructor" && part != "prototype"
}

func acctOwn(v any, key string) (any, bool) {
	switch v := v.(type) {
	case map[string]any:
		child, found := v[key]
		return child, found
	case []any:
		if i, err := strconv.Atoi(key); err == nil && i >= 0 && i < len(v) && strconv.Itoa(i) == key {
			return v[i], true
		}
	}
	return nil, false
}

// A path under the home folder travels as {$home}. Any other path does not travel.
func acctPortable(value, home string) (any, bool) {
	if !acctAbsolute(value) {
		return value, true
	}
	if !filepath.IsAbs(value) {
		return nil, false
	}
	relative, err := filepath.Rel(home, value)
	if err != nil || relative == ".." || strings.HasPrefix(relative, "../") {
		return nil, false
	}
	return map[string]any{"$home": relative}, true
}

type acctProjection struct {
	value   map[string]any
	bound   bool
	secrets acctMap[string]
}

type acctConfigStore struct {
	r         *acctRuntime
	json      string
	home      string
	stageFile string
	key       []byte
}

func (r *acctRuntime) configStore(at acctPlace) *acctConfigStore {
	return &acctConfigStore{r, filepath.Join(r.code, "opencode.json"), r.home,
		filepath.Join(r.dir, "opencode-config-secrets-"+acctRevision([]byte(at.inc+"/"+at.device))+".enc"), at.staging}
}

func (s *acctConfigStore) secretsAllowed() bool { return s.r.sync.policy.secrets }

func (s *acctConfigStore) file() string {
	if acctLstat(s.json) != nil || acctLstat(s.json+"c") == nil {
		return s.json
	}
	return s.json + "c"
}
func (s *acctConfigStore) read() map[string]any { return acctOpen(s.file()).value }
func (s *acctConfigStore) print() string        { return acctStamps(s.json, s.json+"c", s.stageFile) }

type acctStaged struct{ value, deletion *string }

func (s *acctConfigStore) stage() map[string]acctStaged {
	out := map[string]acctStaged{}
	raw := acctOptional(s.stageFile)
	if raw == nil {
		return out
	}
	bad := func() { panic(errors.New("Pending configuration secrets are unavailable")) }
	parts := strings.Split(string(raw), ".")
	if len(parts) != 4 || parts[0] != "v1" {
		bad()
	}
	box := make([][]byte, 3)
	for i, part := range parts[1:] {
		var err error
		if box[i], err = base64.RawURLEncoding.DecodeString(part); err != nil {
			bad()
		}
	}
	if len(box[0]) != 12 || len(box[1]) != 16 {
		bad()
	}
	gcm := acctMust(cipher.NewGCM(acctMust(aes.NewCipher(s.key))))
	plain, err := gcm.Open(nil, box[0], append(slices.Clone(box[2]), box[1]...), nil)
	if err != nil {
		bad()
	}
	var rows map[string]any
	if json.Unmarshal(plain, &rows) != nil {
		bad()
	}
	for key, v := range rows {
		if text, ok := v.(string); ok {
			out[key] = acctStaged{value: &text}
		} else if m, _ := v.(map[string]any); m != nil {
			text, ok := m["deletion"].(string)
			if !ok {
				bad()
			}
			out[key] = acctStaged{deletion: &text}
		}
	}
	return out
}

func (s *acctConfigStore) saveStage(rows map[string]acctStaged) {
	if len(rows) == 0 {
		if err := os.Remove(s.stageFile); err != nil && !errors.Is(err, os.ErrNotExist) {
			panic(err)
		}
		return
	}
	plain := map[string]any{}
	for key, row := range rows {
		if row.value != nil {
			plain[key] = *row.value
		} else {
			plain[key] = map[string]any{"deletion": *row.deletion}
		}
	}
	gcm := acctMust(cipher.NewGCM(acctMust(aes.NewCipher(s.key))))
	nonce := pageRandom(12)
	sealed := gcm.Seal(nil, nonce, acctJSON(plain), nil)
	body, tag := sealed[:len(sealed)-16], sealed[len(sealed)-16:]
	acctDurable(s.stageFile, []byte("v1."+page64(nonce)+"."+page64(tag)+"."+page64(body)))
}

func acctFullPart(parts []string) []string {
	out := make([]string, len(parts))
	for i, part := range parts {
		if out[i] = part; part == "" {
			out[i] = "\x00"
		}
	}
	return out
}

func (s *acctConfigStore) reference(document any, parts []string) string {
	parent, found := document, true
	if parts[0] != "mcp" && len(parts) > 1 && parts[1] != "" {
		parent, found = acctOwn(document, parts[1])
		if len(parts) > 2 && parts[2] != "" && (parts[1] == "providers" || parts[1] == "provider") {
			parent, found = acctOwn(parent, parts[2])
		}
	}
	endpoints := map[string]any{}
	if found {
		acctWalkValue(parent, nil, func(child any, at []string) (any, bool) {
			field := acctFieldName(acctLast(at, 1))
			if acctCredentialAt(at) {
				return acctGone{}, true
			}
			if slices.Contains(acctEndpoints, field) || parts[0] == "mcp" && (field == "command" || field == "cwd") {
				endpoints[string(acctJSON(slices.Concat([]string{}, at)))] = acctWalkValue(child, nil, func(part any, _ []string) (any, bool) {
					if text, ok := part.(string); ok {
						if next, ok := acctPortable(text, s.home); ok {
							return next, true
						}
					}
					return part, false
				})
				return acctGone{}, true
			}
			return child, false
		})
	}
	return acctKey(append(append([]string{"config"}, acctFullPart(parts)...), acctRevision(acctCanonical(endpoints)))...)
}

func (s *acctConfigStore) project(value map[string]any, root ...string) (out acctProjection) {
	result := acctWalkValue(value, root, func(child any, parts []string) (any, bool) {
		field, parent := acctFieldName(acctLast(parts, 1)), acctFieldName(acctLast(parts, 2))
		if parts[0] == "mcp" && len(parts) > 2 && !acctSecretMap(parent) &&
			(slices.Contains(acctOAuthState, field) || parent == "oauth" && slices.Contains(acctCallbacks, field)) {
			return acctGone{}, true
		}
		if list, ok := child.([]any); ok && field == "command" && acctOpaqueCommand(list) {
			out.bound = true
		}
		if _, ok := child.(map[string]any); ok && field == "tls" {
			out.bound = true
		}
		text, isText := child.(string)
		if acctCredentialAt(parts) {
			if !isText {
				out.bound = true
				return child, true
			}
			key := s.reference(value, parts)
			out.secrets.set(key, text)
			return map[string]any{"$secret": key}, true
		}
		if !isText {
			return child, false
		}
		if slices.Contains(acctEndpoints, field) && acctConfigRef.MatchString(text) {
			out.bound = true
		}
		if found := acctFileRef.FindStringSubmatch(text); found != nil && acctAbsolute(found[1]) {
			if at, ok := acctPortable(found[1], s.home); ok {
				return map[string]any{"$file": at.(map[string]any)["$home"]}, true
			}
			out.bound = true
		}
		if acctURLStart.MatchString(text) {
			u, err := url.Parse(text)
			if err != nil || strings.EqualFold(u.Scheme, "file") || u.User != nil {
				out.bound = true
			} else {
				for key := range u.Query() {
					if acctURLSecret.MatchString(key) {
						out.bound = true
					}
				}
			}
		}
		next, ok := acctPortable(text, s.home)
		if !ok {
			out.bound = true
			return child, false
		}
		return next, true
	})
	out.value, _ = result.(map[string]any)
	if out.value == nil {
		acctMissing("Invalid configuration")
	}
	return out
}

func acctConfigRest(config map[string]any) map[string]any {
	out := map[string]any{}
	for key, v := range config {
		if key != "mcp" {
			out[key] = v
		}
	}
	return out
}

// readMcpEntries.
func acctServers(config map[string]any) (out acctMap[any]) {
	mcp, _ := config["mcp"].(map[string]any)
	for _, name := range acctSorted(mcp) {
		v, _ := mcp[name].(map[string]any)
		if name != "servers" && name != "timeout" && acctIsServer(v) {
			out.set(name, v)
		}
	}
	servers, _ := mcp["servers"].(map[string]any)
	for _, name := range acctSorted(servers) {
		out.set(name, servers[name])
	}
	return out
}
func acctIsServer(v map[string]any) bool { return v["type"] == "local" || v["type"] == "remote" }
func acctPutServer(config map[string]any, name string, v any) {
	mcp, ok := config["mcp"].(map[string]any)
	if !ok {
		mcp = map[string]any{}
		config["mcp"] = mcp
	}
	servers, ok := mcp["servers"].(map[string]any)
	if !ok {
		servers = map[string]any{}
		mcp["servers"] = servers
	}
	servers[name] = v
	if name != "servers" && name != "timeout" {
		delete(mcp, name)
	}
}

func acctDropServer(config map[string]any, name string) {
	mcp, ok := config["mcp"].(map[string]any)
	if !ok {
		return
	}
	if servers, ok := mcp["servers"].(map[string]any); ok {
		if _, found := servers[name]; found {
			if delete(servers, name); len(servers) == 0 {
				delete(mcp, "servers")
			}
		}
	}
	if name != "servers" && name != "timeout" {
		delete(mcp, name)
	}
	if len(mcp) == 0 {
		delete(config, "mcp")
	}
}

func (s *acctConfigStore) collect(config map[string]any) (values acctMap[string], complete bool) {
	complete = true
	add := func(p acctProjection) {
		if p.bound {
			complete = false
			return
		}
		for _, key := range p.secrets.keys {
			values.set(key, p.secrets.m[key])
		}
	}
	add(s.project(acctConfigRest(config), "document"))
	servers := acctServers(config)
	for _, name := range servers.keys {
		if v, ok := servers.m[name].(map[string]any); ok {
			add(s.project(v, "mcp", name))
		}
	}
	return values, complete
}

func (s *acctConfigStore) materialize(value map[string]any, current map[string]any, root ...string) (out map[string]any, missing bool, used map[string]bool) {
	var values *acctMap[string]
	var staged map[string]acctStaged
	used = map[string]bool{}
	result := acctWalkValue(value, root, func(child any, parts []string) (any, bool) {
		for _, part := range parts {
			if !acctSafePart(part) {
				acctMissing("Invalid synced configuration field")
			}
		}
		if ref, found := acctOwn(child, "$secret"); found {
			if !acctCredentialAt(parts) || ref != s.reference(value, parts) {
				acctMissing("Invalid synced secret reference")
			}
			if !s.secretsAllowed() {
				missing = true
				return acctGone{}, true
			}
			if values == nil {
				all, _ := s.collect(current)
				values, staged = &all, s.stage()
			}
			key := ref.(string)
			if text, found := values.m[key]; found {
				used[key] = true
				return text, true
			}
			if row := staged[key]; row.value != nil {
				used[key] = true
				return *row.value, true
			}
			missing = true
			return acctGone{}, true
		}
		at, isHome := acctOwn(child, "$home")
		if at == nil {
			at, _ = acctOwn(child, "$file")
			isHome = false
		}
		if _, found := acctOwn(child, "$file"); at != nil || found {
			relative, ok := at.(string)
			if !ok || acctAbsolute(relative) || slices.Contains(strings.FieldsFunc(relative, func(c rune) bool { return c == '/' || c == '\\' }), "..") {
				acctMissing("Invalid synced home path")
			}
			path := filepath.Join(s.home, relative)
			if isHome {
				return path, true
			}
			return "{file:" + path + "}", true
		}
		if _, ok := child.(string); ok && acctCredentialAt(parts) {
			acctMissing("Inline credential in synced configuration")
		}
		return child, false
	})
	out, _ = result.(map[string]any)
	return out, missing, used
}

func (s *acctConfigStore) deletion(key, value string) string {
	mac := hmac.New(sha256.New, s.key)
	mac.Write(acctCanonical([]string{key, value}))
	return page64(mac.Sum(nil))
}

func (s *acctConfigStore) allowsRemoval(values acctMap[string], kept map[string]bool) bool {
	var staged map[string]acctStaged
	for _, key := range values.keys {
		if kept[key] {
			continue
		}
		if !s.secretsAllowed() {
			return false
		}
		if staged == nil {
			staged = s.stage()
		}
		if row := staged[key]; row.deletion == nil || *row.deletion != s.deletion(key, values.m[key]) {
			return false
		}
	}
	return true
}

func (s *acctConfigStore) cleanup(used map[string]bool) {
	rows, changed := s.stage(), false
	for key := range used {
		if rows[key].value != nil {
			delete(rows, key)
			changed = true
		}
	}
	if changed {
		s.saveStage(rows)
	}
}

func (s *acctConfigStore) secrets() (out acctMap[string], complete bool) {
	values, complete := s.collect(s.read())
	staged, changed := s.stage(), false
	for _, key := range values.keys {
		out.set(key, values.m[key])
	}
	for _, key := range acctSorted(staged) {
		row := staged[key]
		if row.value != nil && !values.has(key) {
			out.set(key, *row.value)
			continue
		}
		if row.value == nil && values.has(key) {
			continue
		}
		delete(staged, key)
		changed = true
	}
	if changed {
		s.saveStage(staged)
	}
	return out, complete
}

func acctValueOnly(v any) any {
	m, ok := v.(map[string]any)
	if _, text := m["value"].(string); !ok || !text || len(m) != 1 {
		return nil
	}
	return m
}

func (s *acctConfigStore) applySecret(op acctOp) acctResult {
	parts := acctParts(op.key)
	bad := acctResultOf(op.key, "rejected", "Invalid configuration secret key")
	if len(parts) < 4 {
		return bad
	}
	group, encoded, authority := parts[1], parts[2:len(parts)-1], parts[len(parts)-1]
	at := slices.Clone(encoded)
	for i, part := range at {
		if part == "\x00" {
			at[i] = ""
		}
		if !acctSafePart(at[i]) {
			return bad
		}
	}
	if !acctAuthority.MatchString(authority) || group != "document" && group != "mcp" || group == "mcp" && len(at) < 2 || at[0] == "" ||
		!acctCredentialAt(append([]string{group}, at...)) || group == "document" && at[0] == "mcp" {
		return bad
	}
	file := s.file()
	doc := acctOpen(file)
	config := doc.value
	root, owner := []string{group}, any(acctConfigRest(config))
	if group == "mcp" {
		servers := acctServers(config)
		root, owner = []string{group, at[0]}, servers.m[at[0]]
	}
	if local, ok := owner.(map[string]any); ok && s.project(local, root...).bound {
		return acctResultOf(op.key, "deferred", "Local configuration is machine-bound")
	}
	values, _ := s.collect(config)
	inline, isInline := values.m[op.key]
	staged := s.stage()
	saved, isSaved := staged[op.key]
	var current any
	if isInline {
		current = map[string]any{"value": inline}
	} else if saved.value != nil {
		current = map[string]any{"value": *saved.value}
	}
	result, next, proceed := op.checked(current, acctValueOnly)
	if !proceed {
		return result
	}
	if !isInline {
		if next != nil {
			staged[op.key] = acctStaged{value: acctText(next.(map[string]any)["value"].(string))}
		} else {
			delete(staged, op.key)
		}
		s.saveStage(staged)
		return result
	}
	if next == nil {
		digest := s.deletion(op.key, inline)
		if saved.deletion == nil || *saved.deletion != digest {
			staged[op.key] = acctStaged{deletion: &digest}
			s.saveStage(staged)
		}
		return acctResultOf(op.key, "deferred", "Waiting for the configuration to remove this credential")
	}
	if isSaved {
		delete(staged, op.key)
		s.saveStage(staged)
	}
	want := append([]string{group}, encoded...)
	replace := func(v any, root ...string) any {
		return acctWalkValue(v, root, func(child any, here []string) (any, bool) {
			if slices.Equal(acctFullPart(here), want) {
				return next.(map[string]any)["value"], true
			}
			return child, false
		})
	}
	if group == "mcp" {
		acctPutServer(config, at[0], replace(owner, root...))
	} else if previous, found := config[at[0]]; found {
		config[at[0]] = replace(previous, group, at[0])
	} else {
		return acctResultOf(op.key, "changed", "")
	}
	acctSaveConfig(file, doc)
	return result
}

// opencode-config.ts.
func (s *acctConfigStore) documentKind() *acctAdapter {
	const key = "opencode.json"
	parse := func(v any) any {
		m, ok := v.(map[string]any)
		if _, found := m["mcp"]; !ok || found {
			return nil
		}
		return m
	}
	local := func(config map[string]any) acctProjection { return s.project(acctConfigRest(config), "document") }
	a := s.kind("opencode-config")
	a.scopeOf = func(string) string { return key }
	a.list = func() acctListing {
		p := local(s.read())
		out := acctListing{scopes: map[string]bool{key: !p.bound}}
		if !p.bound && len(p.value) > 0 {
			out.items = []acctLocal{acctListedAs(key, key, p.value)}
		}
		return out
	}
	a.read = func(at string) (*syncItem, string) {
		p := local(s.read())
		if at != key || p.bound || len(p.value) == 0 {
			acctMissing("OpenCode configuration is unavailable for sync")
		}
		return acctRecord(p.value)
	}
	apply := func(op acctOp) acctResult {
		if op.key != key {
			return acctResultOf(op.key, "rejected", "Invalid configuration key")
		}
		file := s.file()
		doc := acctOpen(file)
		mine := local(doc.value)
		if mine.bound {
			return acctResultOf(op.key, "deferred", "Local OpenCode configuration is machine-bound")
		}
		var current any
		if len(mine.value) > 0 {
			current = mine.value
		}
		result, next, proceed := op.checked(current, parse)
		if !proceed {
			return result
		}
		wanted, _ := next.(map[string]any)
		resolved, missing, used := s.materialize(wanted, doc.value, "document")
		if missing {
			return acctResultOf(op.key, "deferred", "Configuration is waiting for its secrets")
		}
		if !s.allowsRemoval(mine.secrets, used) {
			return acctResultOf(op.key, "deferred", "A local configuration credential must be reconciled first")
		}
		if again := s.project(resolved, "document"); again.bound || next != nil && !acctAlikeCanonical(again.value, next) {
			return acctResultOf(op.key, "rejected", "Configuration contains unsupported values")
		}
		for name := range mine.value {
			delete(doc.value, name)
		}
		for name, v := range resolved {
			doc.value[name] = v
		}
		acctSaveConfig(file, doc)
		s.cleanup(used)
		return result
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEach(ops, "OpenCode configuration could not be updated", apply)
	}
	a.merge = func(m acctMerge) acctMerged {
		return acctMerged{take: "merged", item: acctJSONItem(m.fields(func(item *syncItem) map[string]any {
			if item == nil {
				return map[string]any{}
			}
			return acctItemObject(item)
		}))}
	}
	a.bound = func() []string {
		if local(s.read()).bound {
			return []string{key}
		}
		return nil
	}
	a.snapshot = func(dir string) {
		if p := local(s.read()); !p.bound && len(p.value) > 0 {
			acctDurable(filepath.Join(dir, key), acctCanonical(p.value))
		}
	}
	return a
}

func acctAlikeCanonical(a, b any) bool { return bytes.Equal(acctCanonical(a), acctCanonical(b)) }

func (s *acctConfigStore) kind(ns string) *acctAdapter {
	return &acctAdapter{ns: ns, delay: acctUsual, print: s.print}
}

// mcp.ts.
var acctServerName = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$`)

func (s *acctConfigStore) serversKind() *acctAdapter {
	parse := func(v any) any {
		if m, ok := v.(map[string]any); ok && acctIsServer(m) {
			return m
		}
		return nil
	}
	type definition struct {
		key string
		acctProjection
	}
	definitions := func() (out []definition) {
		servers := acctServers(s.read())
		for _, name := range servers.keys {
			m, _ := servers.m[name].(map[string]any)
			if !acctIsServer(m) {
				acctMissing("Invalid MCP server")
			}
			out = append(out, definition{acctKey(name), s.project(m, "mcp", name)})
		}
		return out
	}
	a := s.kind("mcp")
	a.scopeOf = func(string) string { return "mcp" }
	a.list = func() acctListing {
		out := acctListing{scopes: map[string]bool{"mcp": true}}
		for _, d := range definitions() {
			if d.bound {
				out.scopes["mcp"] = false
			} else {
				out.items = append(out.items, acctListedAs(d.key, "mcp", d.value))
			}
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		for _, d := range definitions() {
			if d.key == key && !d.bound {
				return acctRecord(d.value)
			}
		}
		acctMissing("MCP server is unavailable for sync")
		return nil, ""
	}
	apply := func(op acctOp) acctResult {
		parts := acctParts(op.key)
		name := parts[0]
		file := s.file()
		doc := acctOpen(file)
		servers := acctServers(doc.value)
		previous, existing := servers.m[name].(map[string]any)
		if servers.has(name) && !acctIsServer(previous) {
			acctMissing("Invalid MCP server")
		}
		var mine acctProjection
		var current any
		if existing {
			mine = s.project(previous, "mcp", name)
			if mine.bound {
				return acctResultOf(op.key, "deferred", "Local MCP server is machine-bound")
			}
			current = mine.value
		}
		result, next, proceed := op.checked(current, parse)
		if !proceed {
			return result
		}
		wanted, _ := next.(map[string]any)
		resolved, missing, used := s.materialize(wanted, doc.value, "mcp", name)
		if missing {
			return acctResultOf(op.key, "deferred", "MCP server is waiting for its secrets")
		}
		if existing && !s.allowsRemoval(mine.secrets, used) {
			return acctResultOf(op.key, "deferred", "A local MCP credential must be reconciled first")
		}
		if next != nil {
			if again := s.project(resolved, "mcp", name); again.bound || !acctAlikeCanonical(again.value, next) {
				return acctResultOf(op.key, "rejected", "MCP server contains unsupported values")
			}
			saved, _ := previous["oauth"].(map[string]any)
			if incoming, ok := resolved["oauth"].(map[string]any); ok {
				for key, v := range saved {
					if slices.Contains(acctCallbacks, acctFieldName(key)) {
						incoming[key] = v
					}
				}
			}
			acctPutServer(doc.value, name, resolved)
		} else {
			acctDropServer(doc.value, name)
			used = nil
		}
		acctSaveConfig(file, doc)
		s.cleanup(used)
		return result
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEach(ops, "MCP server could not be updated", func(op acctOp) acctResult {
			if parts := acctParts(op.key); len(parts) != 1 || !acctServerName.MatchString(parts[0]) {
				return acctResultOf(op.key, "rejected", "Invalid MCP server name")
			}
			return apply(op)
		})
	}
	a.bound = func() (out []string) {
		for _, d := range definitions() {
			if d.bound {
				out = append(out, d.key)
			}
		}
		return out
	}
	a.snapshot = func(dir string) {
		out := map[string]any{}
		for _, d := range definitions() {
			if !d.bound {
				out[d.key] = d.value
			}
		}
		acctDurable(filepath.Join(dir, "servers.json"), acctCanonical(out))
	}
	return a
}
