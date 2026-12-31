package main

import (
	"context"
	"encoding/json"
	"sync"
	"unicode/utf8"
)

// Blood owns the profile writer. Each borrow gets one set of public rows,
// never a shared activation cache. An empty array requires a successful read.
func managedCatalogBindings(ctx context.Context, b accountBinding, current func(accountBinding, string) string,
	acquire func(accountBinding, string) pairedStatusOwner) (credentialBindings, bool) {
	var github, scm []signinRecord
	var linear []signinWorkspace
	var ready bool
	var live func() bool
	var claude nativeClaudeStatus
	var claudeErr error
	var readClaude sync.Once
	providers := nativeProviderCatalogs{
		GitHub:        func(context.Context) ([]signinRecord, error) { return github, nil },
		SourceControl: func(context.Context) ([]signinRecord, error) { return scm, nil },
	}
	local := nativeLocalCatalogs{
		Linear: func(context.Context) ([]signinWorkspace, error) { return linear, nil },
		Claude: func(ctx context.Context) (nativeClaudeStatus, error) {
			if !ready || !live() {
				return nativeClaudeStatus{}, accountUnavailable
			}
			// List, missing and apply must observe the same CLI invocation.
			readClaude.Do(func() { claude, claudeErr = managedClaudeCatalog(ctx, live) })
			if ctx.Err() != nil || !live() {
				return nativeClaudeStatus{}, accountUnavailable
			}
			return claude, claudeErr
		},
	}
	owners, ok := managedSigninBindings(ctx, b, current, acquire, providers, local)
	if !ok {
		return credentialBindings{}, false
	}
	g := owners.Grant(b, "sign-ins")
	if g == "" {
		return credentialBindings{}, false
	}
	live = func() bool { return ctx.Err() == nil && owners.Grant(b, "sign-ins") == g }
	owners.Catalogs = &syncCatalogs{current: live, receive: func(a, s, l []byte) bool {
		if ready || !live() {
			return false
		}
		gh := publicRows[signinRecord](a, "provider", "account", "instance", "label")
		sc := publicRows[signinRecord](s, "provider", "account", "instance", "label")
		ws := publicRows[signinWorkspace](l, "workspaceID", "organization", "displayName")
		if !validProviderRows("github", gh) || !validProviderRows("source-control", sc) || ws == nil {
			return false
		}
		seen := make(map[string]bool, len(ws))
		for _, row := range ws {
			id := signinComponent(row.WorkspaceID)
			if id == "" || seen[id] {
				return false
			}
			seen[id] = true
		}
		if !live() {
			return false
		}
		github, scm, linear, ready = gh, sc, ws, true
		return true
	}}
	return owners, true
}

func publicRows[T signinRecord | signinWorkspace](raw []byte, fields ...string) []T {
	var rows []json.RawMessage
	if len(raw) > 8<<20 || !utf8.Valid(raw) || json.Unmarshal(raw, &rows) != nil || rows == nil {
		return nil
	}
	out := make([]T, len(rows))
	for i, row := range rows {
		count := 0
		if !signinObject(row, func(key string, value json.RawMessage) bool {
			for _, name := range fields {
				if key == name {
					count++
					var text string
					return len(value) > 0 && value[0] == '"' && json.Unmarshal(value, &text) == nil && signinText(text, 512)
				}
			}
			return false
		}) || count != len(fields) || json.Unmarshal(row, &out[i]) != nil {
			return nil
		}
	}
	return out
}
