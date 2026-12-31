package main

import (
	"bytes"
	"encoding/json"
	"unicode/utf8"
)

// Keep duplicate or null fields from replacing an identity or turning a
// failed read into an authoritative empty snapshot.
type oauthField[T any] struct {
	set bool
	val T
}

func (f *oauthField[T]) UnmarshalJSON(raw []byte) error {
	if f.set || bytes.Equal(raw, []byte("null")) {
		return accountUnavailable
	}
	f.set = true
	return json.Unmarshal(raw, &f.val)
}

type oauthMetadata struct {
	Account oauthField[string] `json:"accountID"`
	Org     oauthField[string] `json:"orgID"`
}

type oauthPublicValue struct {
	Type     oauthField[string]        `json:"type"`
	Method   oauthField[string]        `json:"methodID"`
	Metadata oauthField[oauthMetadata] `json:"metadata"`
}

type oauthPublicEntry struct {
	ID       oauthField[string]           `json:"id"`
	Provider oauthField[string]           `json:"integrationID"`
	Label    oauthField[string]           `json:"label"`
	Active   oauthField[bool]             `json:"active"`
	Value    oauthField[oauthPublicValue] `json:"value"`
}

// Check the exact response envelope without retaining a second wire buffer.
type skippedOAuthData struct{}

func (*skippedOAuthData) UnmarshalJSON([]byte) error { return nil }

// Called inside the authorized SDK connection on the GET /api/credential
// envelope. encoding/json skips unselected fields without decoding values
// into maps, strings or RawMessages. The connection clears its wire buffer.
func projectNativeOAuth(raw []byte) ([]signinRecord, error) {
	var envelope struct {
		Data oauthField[[]oauthPublicEntry] `json:"data"`
	}
	var fields map[string]skippedOAuthData
	if len(raw) > 8<<20 || !utf8.Valid(raw) || json.Unmarshal(raw, &fields) != nil || len(fields) != 1 {
		return nil, accountUnavailable
	}
	if _, ok := fields["data"]; !ok || json.Unmarshal(raw, &envelope) != nil || !envelope.Data.set {
		return nil, accountUnavailable
	}
	ids, accounts := map[string]bool{}, map[string]bool{}
	out := []signinRecord{}
	for _, row := range envelope.Data.val {
		id, provider, value := row.ID.val, row.Provider.val, row.Value.val
		if id == "" || ids[id] || provider == "" || !row.Label.set || !row.Active.set {
			return nil, accountUnavailable
		}
		ids[id] = true
		if value.Type.val == "key" {
			continue
		}
		method := value.Method.val
		if method == "" {
			return nil, accountUnavailable
		}
		if value.Type.val == "external" {
			continue
		}
		if value.Type.val != "oauth" {
			return nil, accountUnavailable
		}
		if signinRoute(provider) != "opencode" {
			continue
		}
		account, meta := provider, value.Metadata.val
		if meta.Account.set {
			account = meta.Account.val
		} else if meta.Org.set {
			account = meta.Org.val
		}
		record := signinRecord{Provider: provider, Account: account, Label: account, Method: &method}
		if !record.valid() || accounts[record.id()] {
			return nil, accountUnavailable
		}
		accounts[record.id()] = true
		out = append(out, record)
	}
	return out, nil
}
