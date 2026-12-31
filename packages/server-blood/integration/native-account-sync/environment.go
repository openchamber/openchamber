package main

import (
	"bytes"
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"sync"
	"unicode/utf8"
)

var environmentWrites sync.Mutex
var environmentName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,255}$`)
var environmentIdentity = regexp.MustCompile(`^[A-Za-z0-9_-]{1,512}$`)

type syncVariable struct {
	Variable *string `json:"variable,omitempty"`
	Secret   *string `json:"secret,omitempty"`
}

type environmentEntry struct {
	Variables map[string]string `json:"variables,omitempty"`
	Secrets   map[string]string `json:"secrets,omitempty"`
	Command   *string           `json:"command,omitempty"`
	Agents    *bool             `json:"agents,omitempty"`
}

type environmentDocument struct {
	Version  int                         `json:"version"`
	User     *environmentEntry           `json:"user,omitempty"`
	Projects map[string]environmentEntry `json:"projects,omitempty"`
}

// Project keys are portable storage identities. The project owner resolves
// membership again under the writer immediately before publication.
type secretProjects interface {
	SyncHasProject(identity string) bool
}

func environmentText(s string, max int) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		max--
		if r > 0xffff {
			max--
		}
		if max < 0 {
			return false
		}
	}
	return true
}

func validEnvironmentEntry(e environmentEntry, user bool) bool {
	if user && (e.Command != nil || e.Agents != nil) || e.Agents != nil && *e.Agents {
		return false
	}
	if e.Command != nil {
		cmd := strings.TrimSpace(*e.Command)
		if cmd == "" || !environmentText(cmd, 4000) {
			return false
		}
	}
	for _, values := range []map[string]string{e.Variables, e.Secrets} {
		if len(values) > 200 {
			return false
		}
		for name, value := range values {
			if name == "__proto__" || !environmentName.MatchString(name) || !environmentText(value, 32000) {
				return false
			}
		}
	}
	return true
}

// encoding/json accepts null in string fields, duplicate keys and
// case-insensitive struct fields. None may silently erase a stored value.
func environmentObject(d *json.Decoder, level string) bool {
	start, err := d.Token()
	if err != nil || start != json.Delim('{') {
		return false
	}
	seen := map[string]bool{}
	for d.More() {
		token, err := d.Token()
		k, ok := token.(string)
		if err != nil || !ok || seen[k] {
			return false
		}
		seen[k] = true
		switch {
		case level == "root" && (k == "user" || k == "projects"):
			if !environmentObject(d, k) {
				return false
			}
		case level == "projects":
			if k == "__proto__" || !environmentIdentity.MatchString(k) || !environmentObject(d, "project") {
				return false
			}
		case (level == "user" || level == "project") && (k == "variables" || k == "secrets"):
			if !environmentObject(d, "values") {
				return false
			}
		case level == "root" && k == "version", level == "project" && (k == "agents" || k == "command"), level == "values":
			t, err := d.Token()
			if err != nil || t == nil {
				return false
			}
			if _, nested := t.(json.Delim); nested {
				return false
			}
		default:
			return false
		}
	}
	end, err := d.Token()
	return err == nil && end == json.Delim('}')
}

func (s *secretStore) environment(ctx context.Context) (*environmentDocument, []byte, error) {
	if !s.current(ctx) {
		return nil, nil, accountUnavailable
	}
	raw, err := syncRead(s.p.t.profile, "environment.json")
	if owner, ok := s.p.source.(interface{ syncEnvironmentObserved() }); ok && (err != nil || raw != nil) {
		owner.syncEnvironmentObserved()
	}
	if err != nil || !s.current(ctx) {
		clear(raw)
		return nil, nil, accountUnavailable
	}
	if raw == nil {
		owner, ok := s.p.source.(secretAuthority)
		if !ok || !owner.SyncEnvironmentEmpty(s.p.binding) {
			return nil, nil, accountUnavailable
		}
		return &environmentDocument{Version: 1}, nil, nil
	}
	var doc environmentDocument
	if !utf8.Valid(raw) || !environmentObject(json.NewDecoder(bytes.NewReader(raw)), "root") ||
		json.Unmarshal(raw, &doc) != nil || doc.Version != 1 || doc.User != nil && !validEnvironmentEntry(*doc.User, true) {
		clear(raw)
		return nil, nil, accountUnavailable
	}
	for _, e := range doc.Projects {
		if !validEnvironmentEntry(e, false) {
			clear(raw)
			return nil, nil, accountUnavailable
		}
	}
	return &doc, raw, nil
}

func (s *secretStore) readSyncEntries(ctx context.Context) (*environmentDocument, error) {
	environmentWrites.Lock()
	defer environmentWrites.Unlock()
	doc, raw, err := s.environment(ctx)
	clear(raw)
	if err != nil || !s.current(ctx) {
		return nil, accountUnavailable
	}
	return doc, nil
}

func variablePart(values map[string]string, name string) *string {
	v, ok := values[name]
	if !ok {
		return nil
	}
	return &v
}

func setVariablePart(values map[string]string, name string, v *string) map[string]string {
	if v == nil {
		delete(values, name)
	} else {
		if values == nil {
			values = map[string]string{}
		}
		values[name] = *v
	}
	return values
}

func (s *secretStore) importVariable(ctx context.Context, identity *string, name string, change secretChange[syncVariable]) error {
	if !environmentName.MatchString(name) || name == "__proto__" || change == nil {
		return accountUnavailable
	}
	project := ""
	if identity != nil {
		project = *identity
		if project == "__proto__" || !environmentIdentity.MatchString(project) {
			return accountUnavailable
		}
	}
	live := func() bool {
		if !s.current(ctx) {
			return false
		}
		if project == "" {
			return true
		}
		owner, ok := s.p.source.(secretProjects)
		return ok && owner.SyncHasProject(project) && s.current(ctx)
	}
	environmentWrites.Lock()
	defer environmentWrites.Unlock()
	if !live() {
		return accountUnavailable
	}
	doc, raw, err := s.environment(ctx)
	if err != nil {
		return err
	}
	defer clear(raw)
	var e environmentEntry
	if project != "" {
		e = doc.Projects[project]
	} else if doc.User != nil {
		e = *doc.User
	}
	v := syncVariable{variablePart(e.Variables, name), variablePart(e.Secrets, name)}
	var current *syncVariable
	if v.Variable != nil || v.Secret != nil {
		current = &v
	}
	if !live() {
		return accountUnavailable
	}
	d, err := change(current)
	if err != nil || !live() {
		return accountUnavailable
	}
	if !d.Write {
		return nil
	}
	next := syncVariable{}
	if d.Next != nil {
		next = *d.Next
		if next.Variable == nil && next.Secret == nil {
			return accountUnavailable
		}
	}
	e.Variables = setVariablePart(e.Variables, name, next.Variable)
	e.Secrets = setVariablePart(e.Secrets, name, next.Secret)
	if !validEnvironmentEntry(e, project == "") {
		return accountUnavailable
	}
	empty := len(e.Variables) == 0 && len(e.Secrets) == 0 && e.Command == nil && e.Agents == nil
	switch {
	case project == "":
		doc.User = &e
		if empty {
			doc.User = nil
		}
	case empty:
		delete(doc.Projects, project)
	default:
		if doc.Projects == nil {
			doc.Projects = map[string]environmentEntry{}
		}
		doc.Projects[project] = e
	}
	data, err := json.Marshal(doc)
	if err != nil || len(data) >= 64<<20 {
		return accountUnavailable
	}
	data = append(data, '\n')
	defer clear(data)
	if !live() {
		return accountUnavailable
	}
	if owner, ok := s.p.source.(interface{ syncEnvironmentObserved() }); ok {
		owner.syncEnvironmentObserved()
	}
	if syncWriteChecked(s.p.t.profile, "environment.json", raw, data, live) != nil || !live() {
		return accountUnavailable
	}
	return nil
}
