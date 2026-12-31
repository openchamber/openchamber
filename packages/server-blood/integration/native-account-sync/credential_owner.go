package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"sync"
	"unicode/utf8"
)

// Hold across the whole read/decide/write operation, including stale cleanup.
var credentialWrites sync.Mutex
var credentialUnavailable = errors.New("credential owner unavailable")

type credentialOwner interface {
	CredentialConnectionID() string
	CredentialList(context.Context) ([]credentialEntry, error)
	CredentialCreate(context.Context, credentialCreate) error
	CredentialRemove(context.Context, string) error
}

type credentialEntry struct {
	ID            string          `json:"id"`
	IntegrationID string          `json:"integrationID"`
	Label         string          `json:"label"`
	Active        bool            `json:"active"`
	Value         credentialValue `json:"value"`
}

// OAuth access and refresh tokens never enter the projection.
type credentialValue struct {
	Type     string         `json:"type"`
	Key      string         `json:"key"`
	MethodID string         `json:"methodID,omitempty"`
	Metadata map[string]any `json:"metadata,omitempty"`
}

type credentialCreate struct {
	ID            string          `json:"id,omitempty"`
	IntegrationID string          `json:"integrationID"`
	Label         string          `json:"label"`
	Activate      bool            `json:"activate"`
	Value         credentialValue `json:"value"`
}

// Embed in the linked host source. Request belongs to the managed OpenCode
// connection and must reject a mismatched generation at dispatch. Never use
// the account service transport or discover a connection from the environment.
type managedCredentialOwner struct {
	ConnectionID func() string
	Generation   string
	Request      func(ctx context.Context, generation, method, path string, body []byte) (int, []byte, error)
}

func (o managedCredentialOwner) CredentialConnectionID() string {
	if o.ConnectionID == nil || o.Request == nil || o.ConnectionID() != o.Generation {
		return ""
	}
	return o.Generation
}

func (o managedCredentialOwner) call(ctx context.Context, method, path string, body []byte) ([]byte, error) {
	if ctx.Err() != nil || o.CredentialConnectionID() == "" {
		return nil, credentialUnavailable
	}
	code, data, err := o.Request(ctx, o.Generation, method, path, body)
	if err != nil || ctx.Err() != nil || o.CredentialConnectionID() == "" ||
		(code != 200 && !(method == "DELETE" && code == 204)) || !utf8.Valid(data) {
		clear(data)
		return nil, credentialUnavailable
	}
	if method == "DELETE" {
		return data, nil
	}
	defer clear(data)
	var envelope map[string]json.RawMessage
	if json.Unmarshal(data, &envelope) != nil || len(envelope) != 1 || envelope["data"] == nil {
		return nil, credentialUnavailable
	}
	return envelope["data"], nil
}

func credentialDecode(raw []byte) (credentialEntry, error) {
	var row struct {
		ID, IntegrationID string
		Label             *string
		Active            *bool
		Value             struct {
			Type, MethodID string
			Key            *string
			Metadata       map[string]any
		}
	}
	if json.Unmarshal(raw, &row) != nil || row.ID == "" || row.IntegrationID == "" || row.Label == nil || row.Active == nil {
		return credentialEntry{}, credentialUnavailable
	}
	v := credentialValue{Type: row.Value.Type, MethodID: row.Value.MethodID, Metadata: row.Value.Metadata}
	switch v.Type {
	case "key":
		if row.Value.Key == nil {
			return credentialEntry{}, credentialUnavailable
		}
		v = credentialValue{Type: "key", Key: *row.Value.Key}
	case "oauth", "external":
		if v.MethodID == "" {
			return credentialEntry{}, credentialUnavailable
		}
		meta := map[string]any{}
		for _, k := range []string{"accountID", "orgID"} {
			if s, ok := v.Metadata[k].(string); ok {
				meta[k] = s
			}
		}
		v = credentialValue{Type: v.Type, MethodID: v.MethodID, Metadata: meta}
	default:
		return credentialEntry{}, credentialUnavailable
	}
	return credentialEntry{row.ID, row.IntegrationID, *row.Label, *row.Active, v}, nil
}

func (o managedCredentialOwner) CredentialList(ctx context.Context) ([]credentialEntry, error) {
	data, err := o.call(ctx, "GET", "/api/credential", nil)
	defer clear(data)
	var rows []json.RawMessage
	if err != nil || json.Unmarshal(data, &rows) != nil || rows == nil {
		return nil, credentialUnavailable
	}
	out := make([]credentialEntry, 0, len(rows))
	seen := map[string]bool{}
	for _, raw := range rows {
		e, err := credentialDecode(raw)
		clear(raw)
		if err != nil || seen[e.ID] {
			return nil, credentialUnavailable
		}
		seen[e.ID] = true
		out = append(out, e)
	}
	return out, nil
}

func (o managedCredentialOwner) CredentialCreate(ctx context.Context, in credentialCreate) error {
	if in.IntegrationID == "" || in.Value.Type != "key" || in.Value.MethodID != "" || in.Value.Metadata != nil {
		return credentialUnavailable
	}
	body, err := json.Marshal(in)
	if err != nil {
		return credentialUnavailable
	}
	defer clear(body)
	data, err := o.call(ctx, "POST", "/api/credential", body)
	defer clear(data)
	if err != nil {
		return err
	}
	e, err := credentialDecode(data)
	if err != nil || e.IntegrationID != in.IntegrationID || (in.ID != "" && e.ID != in.ID) ||
		e.Value.Type != "key" || e.Value.Key != in.Value.Key {
		return credentialUnavailable
	}
	return nil
}

func (o managedCredentialOwner) CredentialRemove(ctx context.Context, id string) error {
	if id == "" || id == "." || id == ".." || strings.ContainsAny(id, "/\\\x00") {
		return credentialUnavailable
	}
	data, err := o.call(ctx, "DELETE", "/api/credential/"+url.PathEscape(id), nil)
	clear(data)
	return err
}
