package main

import (
	"context"
	"encoding/json"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// The pinned owners supply public workspace metadata and CLI status only.
// Neither a missing reader nor an unconfirmed logout is an empty catalog.
type nativeLocalCatalogs struct {
	Linear func(context.Context) ([]signinWorkspace, error)
	Claude func(context.Context) (nativeClaudeStatus, error)
}

type nativeClaudeStatus struct {
	LoggedIn     *bool
	Email        string
	NotInstalled bool
}

func parseNativeClaudeStatus(raw []byte) (nativeClaudeStatus, error) {
	var s nativeClaudeStatus
	if len(raw) > 1<<20 || !utf8.Valid(raw) || !signinObject(raw, func(k string, v json.RawMessage) bool {
		switch k {
		case "loggedIn":
			return json.Unmarshal(v, &s.LoggedIn) == nil
		case "email":
			// Web falls back to Claude Agent when the CLI omits a usable email.
			_ = json.Unmarshal(v, &s.Email)
		}
		return true
	}) || s.LoggedIn == nil {
		return nativeClaudeStatus{}, accountUnavailable
	}
	return s, nil
}

func (c nativeLocalCatalogs) read(ctx context.Context, scope string) ([]byte, error) {
	if ctx.Err() != nil {
		return nil, accountUnavailable
	}
	var data any
	switch scope {
	case "linear":
		if c.Linear == nil {
			return nil, accountUnavailable
		}
		workspaces, err := c.Linear(ctx)
		if err != nil || workspaces == nil {
			return nil, accountUnavailable
		}
		rows := make([]signinRecord, 0, len(workspaces))
		seen := map[string]bool{}
		for _, w := range workspaces {
			label := w.Organization
			if label == "" {
				label = w.DisplayName
			}
			if label == "" {
				label = w.WorkspaceID
			}
			row := signinRecord{Provider: scope, Account: w.WorkspaceID, Label: label}
			if !row.valid() || seen[row.id()] {
				return nil, accountUnavailable
			}
			seen[row.id()] = true
			rows = append(rows, row)
		}
		data = rows
	case "claude-code":
		if c.Claude == nil {
			return nil, accountUnavailable
		}
		ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
		defer cancel()
		s, err := c.Claude(ctx)
		if err != nil || ctx.Err() != nil || s.NotInstalled != (s.LoggedIn == nil) {
			return nil, accountUnavailable
		}
		status := syncMap{"connected": false, "reason": "logged-out"}
		if s.NotInstalled {
			status["reason"] = "not-installed"
		} else if *s.LoggedIn {
			status["connected"], status["reason"] = true, "logged-in"
			user, host, ok := strings.Cut(s.Email, "@")
			if ok && user != "" && host != "" && !strings.Contains(host, "@") &&
				strings.IndexFunc(s.Email, unicode.IsSpace) == -1 && !strings.ContainsRune(s.Email, '\ufeff') {
				email := strings.ToLower(s.Email)
				if !signinText(email, 512) {
					return nil, accountUnavailable
				}
				status["account"] = email
			}
		}
		data = status
	default:
		return nil, accountUnavailable
	}
	raw, err := json.Marshal(syncMap{"scope": scope, "complete": true, "data": data})
	if err != nil || len(raw) > 8<<20 || ctx.Err() != nil {
		return nil, accountUnavailable
	}
	return raw, nil
}
