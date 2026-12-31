package main

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"
)

// Embed alongside managedCredentialOwner. Neither the status dispatcher nor
// its grant may follow a profile change. ReadStatus returns a private buffer.
type signinSources struct {
	authority    credentialAuthority
	lease        accountLease
	Pinned       accountBinding
	Grant        string
	CurrentGrant func(accountBinding, string) bool
	ReadStatus   func(context.Context, accountBinding, string, string) ([]byte, error)
}

func (s signinSources) SigninReady() bool {
	b := s.Pinned
	return b.Allowed && b.Epoch != 0 && b.Inode != 0 && b.Account != "" && b.Credential != "" &&
		b.Incarnation != "" && syncDevice.MatchString(b.Device) && s.Grant != "" &&
		s.CurrentGrant != nil && s.ReadStatus != nil && s.CurrentGrant(b, s.Grant)
}

func (s signinSources) live(ctx context.Context) bool {
	return s.lease.round.check(func() bool {
		return ctx.Err() == nil && s.SigninReady() && s.lease.Binding() == s.Pinned &&
			s.authority != nil && s.authority.SyncGrant(s.Pinned, "sign-ins") == s.Grant && s.lease.Current() && ctx.Err() == nil
	})
}

func (s signinSources) status(ctx context.Context, scope string) (json.RawMessage, error) {
	if !s.live(ctx) {
		return nil, accountUnavailable
	}
	raw, err := s.ReadStatus(ctx, s.Pinned, s.Grant, scope)
	defer clear(raw)
	if err != nil || !s.live(ctx) || len(raw) > 8<<20 || !utf8.Valid(raw) {
		return nil, accountUnavailable
	}
	return decodeSigninStatus(raw, scope)
}

func decodeSigninStatus(raw []byte, scope string) (json.RawMessage, error) {
	var data json.RawMessage
	complete, matched := false, false
	if !signinObject(raw, func(field string, b json.RawMessage) bool {
		switch field {
		case "scope":
			matched = string(b) == `"`+scope+`"`
		case "complete":
			complete = string(b) == "true"
		case "data":
			data = b
		default:
			return false
		}
		return true
	}) || !matched || !complete || data == nil {
		return nil, accountUnavailable
	}
	return data, nil
}

// Only the two OAuth catalog APIs may supply SCM entries. Their public rows
// have already excluded PATs, expired credentials and unsupported providers.
func (s signinSources) catalog(ctx context.Context, scope string) ([]signinRecord, error) {
	raw, err := s.status(ctx, scope)
	var rows []json.RawMessage
	if err != nil || json.Unmarshal(raw, &rows) != nil || rows == nil {
		return nil, accountUnavailable
	}
	out := make([]signinRecord, 0, len(rows))
	for _, row := range rows {
		var r signinRecord
		instance := false
		if !signinObject(row, func(field string, b json.RawMessage) bool {
			switch field {
			case "provider", "account", "label":
				return true
			case "instance":
				instance = true
				return true
			default:
				return false
			}
		}) || !instance || json.Unmarshal(row, &r) != nil || !r.valid() {
			return nil, accountUnavailable
		}
		if scope == "linear" {
			if r.Provider != "linear" || r.Instance != nil {
				return nil, accountUnavailable
			}
		} else if signinRoute(r.Provider) != "source-control" || scope == "github" && r.Provider != "github" || r.Instance == nil || *r.Instance == "" {
			return nil, accountUnavailable
		}
		out = append(out, r)
	}
	if !s.live(ctx) {
		return nil, accountUnavailable
	}
	return out, nil
}

func (s signinSources) scm(ctx context.Context, scope string) ([]signinSCM, error) {
	records, err := s.catalog(ctx, scope)
	if err != nil {
		return nil, err
	}
	out := make([]signinSCM, 0, len(records))
	for _, r := range records {
		out = append(out, signinSCM{r.Provider, *r.Instance, "oauth", "valid", r.Account, r.Label})
	}
	return out, nil
}

func (s signinSources) SigninGitHub(ctx context.Context) ([]signinSCM, error) {
	return s.scm(ctx, "github")
}
func (s signinSources) SigninSourceControl(ctx context.Context) ([]signinSCM, error) {
	return s.scm(ctx, "source-control")
}
func (s signinSources) SigninLinear(ctx context.Context) ([]signinWorkspace, error) {
	rows, err := s.catalog(ctx, "linear")
	if err != nil {
		return nil, err
	}
	out := make([]signinWorkspace, 0, len(rows))
	for _, r := range rows {
		out = append(out, signinWorkspace{WorkspaceID: r.Account, Organization: r.Label})
	}
	return out, nil
}
func (s signinSources) SigninClaude(ctx context.Context) (signinCLI, error) {
	data, err := s.status(ctx, "claude-code")
	var cli signinCLI
	connected := false
	if err != nil || !signinObject(data, func(field string, b json.RawMessage) bool {
		switch field {
		case "connected":
			connected = true
			return string(b) == "true" || string(b) == "false"
		case "reason":
			return true
		case "account":
			return string(b) != "null" && string(b) != `""`
		}
		return false
	}) || !connected || json.Unmarshal(data, &cli) != nil || !s.live(ctx) {
		return signinCLI{}, accountUnavailable
	}
	if cli.Connected {
		if cli.Reason != "logged-in" || !signinText(cli.Account, 512) {
			return signinCLI{}, accountUnavailable
		}
		if cli.Account != "" {
			user, host, ok := strings.Cut(cli.Account, "@")
			if !ok || user == "" || host == "" || strings.Contains(host, "@") || len(strings.Fields(cli.Account)) != 1 || strings.TrimSpace(cli.Account) != cli.Account {
				return signinCLI{}, accountUnavailable
			}
		}
	} else if cli.Account != "" || cli.Reason != "logged-out" && cli.Reason != "not-installed" {
		return signinCLI{}, accountUnavailable
	}
	return cli, nil
}
