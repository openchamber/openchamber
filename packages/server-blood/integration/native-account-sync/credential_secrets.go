package main

import (
	"context"
	"encoding/json"
	"strings"
)

// Each supplementary scope needs its own complete read. A nil map, missing
// project or ambiguous provider must not become an inferred local deletion.
type secretAuthority interface {
	secretProjects
	credentialOwner
	SyncEnvironmentEmpty(accountBinding) bool
	SyncSecretScope(context.Context, string) (syncListing, error)
	SyncSecretValid(string, *syncItem) bool
	SyncSecretImport(context.Context, string, *syncItem, *syncItem) error
}

func variableItem(v *syncVariable) *syncItem {
	if v == nil {
		return nil
	}
	fields := syncMap{}
	if v.Secret != nil {
		fields["secret"] = *v.Secret
	}
	if v.Variable != nil {
		fields["variable"] = *v.Variable
	}
	return credentialItem(fields)
}

func providerID(component string) string {
	id := strings.NewReplacer("%25", "%", "%2F", "/").Replace(component)
	if id == secretSSHIntegration || signinComponent(id) != component {
		return ""
	}
	return id
}

func (a *credentialAdapter) validSecret(k string, i *syncItem) bool {
	s := a.p.source.(secretAuthority)
	parts := strings.Split(k, "/")
	switch parts[0] {
	case "env":
		name := parts[len(parts)-1]
		if !environmentName.MatchString(name) || name == "__proto__" {
			return false
		}
		if !(len(parts) == 3 && parts[1] == "user" || len(parts) == 4 && parts[1] == "project" &&
			parts[2] != "__proto__" && environmentIdentity.MatchString(parts[2]) && s.SyncHasProject(parts[2])) {
			return false
		}
		if i == nil {
			return true
		}
		var v syncVariable
		return json.Unmarshal(i.Body, &v) == nil && (v.Secret != nil || v.Variable != nil) &&
			(v.Secret == nil || environmentText(*v.Secret, 32000)) && (v.Variable == nil || environmentText(*v.Variable, 32000)) &&
			signinSame(i, variableItem(&v))
	case "provider":
		if len(parts) != 2 || providerID(parts[1]) == "" {
			return false
		}
		var v storedAPIKey
		return i == nil || json.Unmarshal(i.Body, &v) == nil && v.Key != "" && signinSame(i, credentialItem(v))
	case "git-identity", "extension", "config":
		return s.SyncSecretValid(k, i)
	}
	return false
}

func (a *credentialAdapter) secretList(ctx context.Context) (syncListing, error) {
	s := a.p.source.(secretAuthority)
	out := syncListing{}
	for _, scope := range []string{"git-identity", "extension", "config"} {
		if !a.live() {
			return nil, accountUnavailable
		}
		items, err := s.SyncSecretScope(ctx, scope)
		if err != nil || items == nil || !a.live() {
			return nil, accountUnavailable
		}
		for k, v := range items {
			if !strings.HasPrefix(k, scope+"/") {
				return nil, accountUnavailable
			}
			out[k] = v
		}
	}
	env, err := a.secrets.readSyncEntries(ctx)
	if err != nil || !a.live() {
		return nil, accountUnavailable
	}
	add := func(prefix string, e environmentEntry) {
		for _, values := range []map[string]string{e.Variables, e.Secrets} {
			for name := range values {
				out[prefix+name] = variableItem(&syncVariable{variablePart(e.Variables, name), variablePart(e.Secrets, name)})
			}
		}
	}
	if env.User != nil {
		add("env/user/", *env.User)
	}
	for id, e := range env.Projects {
		if !s.SyncHasProject(id) {
			return nil, accountUnavailable
		}
		add("env/project/"+id+"/", e)
	}
	keys, err := a.secrets.readStoredApiKeys(ctx)
	if err != nil || keys.Keys == nil || len(keys.Ambiguous) > 0 {
		return nil, accountUnavailable
	}
	for id, v := range keys.Keys {
		k := signinComponent(id)
		if providerID(k) != id {
			return nil, accountUnavailable
		}
		out["provider/"+k] = credentialItem(v)
	}
	return out, nil
}

func credentialChange[T any](a *credentialAdapter, before, after *syncItem, encode func(*T) *syncItem) secretChange[T] {
	return func(current *T) (secretDecision[T], error) {
		var d secretDecision[T]
		if !a.live() {
			return d, accountUnavailable
		}
		now := encode(current)
		if signinSame(now, after) {
			return d, nil
		}
		if !signinSame(now, before) {
			return d, syncChanged
		}
		if after != nil && json.Unmarshal(after.Body, &d.Next) != nil {
			return d, accountUnavailable
		}
		d.Write = true
		return d, nil
	}
}

func (a *credentialAdapter) applySecret(ctx context.Context, k string, before, after *syncItem) error {
	parts := strings.Split(k, "/")
	switch parts[0] {
	case "env":
		var project *string
		if parts[1] == "project" {
			project = &parts[2]
		}
		return a.secrets.importVariable(ctx, project, parts[len(parts)-1], credentialChange(a, before, after, variableItem))
	case "provider":
		return a.secrets.importStoredApiKey(ctx, providerID(parts[1]), credentialChange(a, before, after, func(v *storedAPIKey) *syncItem {
			if v == nil {
				return nil
			}
			return credentialItem(v)
		}))
	default:
		return a.p.source.(secretAuthority).SyncSecretImport(ctx, k, before, after)
	}
}
