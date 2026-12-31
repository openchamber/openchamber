package main

import (
	"context"
	"regexp"
	"sort"
	"strconv"
	"unicode/utf8"
)

const secretSSHIntegration = "openchamber-git-ssh"

type storedAPIKey struct {
	Key string `json:"key"`
}

type storedAPIKeys struct {
	Keys      map[string]storedAPIKey
	Ambiguous []string
}

type storedKeyPair struct {
	current, stale *credentialEntry
	activeLogin    bool
}

var keySuffix = regexp.MustCompile(`^(.*)-sync-([0-9]+)$`)

func successorKeyID(id string) string {
	m := keySuffix.FindStringSubmatch(id)
	if m == nil {
		return id + "-sync-1"
	}
	n, err := strconv.ParseUint(m[2], 10, 53)
	if err != nil || n >= (1<<53)-1 {
		return ""
	}
	return m[1] + "-sync-" + strconv.FormatUint(n+1, 10)
}

func storedPair(entries []credentialEntry) (storedKeyPair, bool) {
	var p storedKeyPair
	for i := range entries {
		row := &entries[i]
		if row.Value.Type != "key" {
			p.activeLogin = p.activeLogin || row.Active
			continue
		}
		switch {
		case p.current == nil:
			p.current = row
		case p.stale != nil:
			return storedKeyPair{}, false
		case successorKeyID(p.current.ID) == row.ID:
			p.stale, p.current = p.current, row
		case successorKeyID(row.ID) == p.current.ID:
			p.stale = row
		default:
			return storedKeyPair{}, false
		}
	}
	return p, true
}

func (s *secretStore) connected(ctx context.Context) bool {
	return s.credentials != nil && s.connection != "" &&
		s.credentials.CredentialConnectionID() == s.connection && s.current(ctx)
}

func (s *secretStore) keyGroups(ctx context.Context) (map[string][]credentialEntry, error) {
	if !s.connected(ctx) {
		return nil, accountUnavailable
	}
	entries, err := s.credentials.CredentialList(ctx)
	if err != nil || entries == nil || !s.connected(ctx) {
		return nil, accountUnavailable
	}
	groups := map[string][]credentialEntry{}
	seen := map[string]bool{}
	for _, row := range entries {
		if row.ID == "" || seen[row.ID] || row.IntegrationID == "" {
			return nil, accountUnavailable
		}
		seen[row.ID] = true
		if row.IntegrationID == secretSSHIntegration {
			continue
		}
		switch row.Value.Type {
		case "key":
			if row.Value.Key == "" || !utf8.ValidString(row.Value.Key) {
				return nil, accountUnavailable
			}
		case "oauth", "external":
		default:
			return nil, accountUnavailable
		}
		groups[row.IntegrationID] = append(groups[row.IntegrationID], row)
	}
	return groups, nil
}

func (s *secretStore) readStoredApiKeys(ctx context.Context) (*storedAPIKeys, error) {
	credentialWrites.Lock()
	defer credentialWrites.Unlock()
	groups, err := s.keyGroups(ctx)
	if err != nil {
		return nil, err
	}
	out := &storedAPIKeys{Keys: map[string]storedAPIKey{}}
	for id, rows := range groups {
		if pair, ok := storedPair(rows); !ok {
			out.Ambiguous = append(out.Ambiguous, id)
		} else if pair.current != nil {
			out.Keys[id] = storedAPIKey{pair.current.Value.Key}
		}
	}
	sort.Strings(out.Ambiguous)
	if !s.connected(ctx) {
		return nil, accountUnavailable
	}
	return out, nil
}

func (s *secretStore) importStoredApiKey(ctx context.Context, id string, change secretChange[storedAPIKey]) error {
	if id == "" || !utf8.ValidString(id) || id == secretSSHIntegration || change == nil {
		return accountUnavailable
	}
	credentialWrites.Lock()
	defer credentialWrites.Unlock()
	groups, err := s.keyGroups(ctx)
	if err != nil {
		return err
	}
	pair, ok := storedPair(groups[id])
	if !ok {
		return accountUnavailable
	}
	remove := func(row *credentialEntry) error {
		if !s.connected(ctx) || s.credentials.CredentialRemove(ctx, row.ID) != nil || !s.connected(ctx) {
			return accountUnavailable
		}
		return nil
	}
	if pair.stale != nil {
		if err := remove(pair.stale); err != nil {
			return err
		}
	}
	before := pair.current
	var current *storedAPIKey
	if before != nil {
		current = &storedAPIKey{before.Value.Key}
	}
	d, err := change(current)
	if err != nil || !s.connected(ctx) {
		return accountUnavailable
	}
	if !d.Write {
		return nil
	}
	if d.Next != nil {
		if d.Next.Key == "" || !utf8.ValidString(d.Next.Key) {
			return accountUnavailable
		}
		create := credentialCreate{IntegrationID: id, Label: "API key", Activate: !pair.activeLogin,
			Value: credentialValue{Type: "key", Key: d.Next.Key}}
		if before != nil {
			if d.Next.Key == before.Value.Key {
				return nil
			}
			create.Label, create.ID = before.Label, successorKeyID(before.ID)
			if create.ID == "" {
				return accountUnavailable
			}
		}
		if !s.connected(ctx) || s.credentials.CredentialCreate(ctx, create) != nil || !s.connected(ctx) {
			return accountUnavailable
		}
	}
	if before != nil {
		return remove(before)
	}
	return nil
}
