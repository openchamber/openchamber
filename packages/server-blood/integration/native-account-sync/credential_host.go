package main

import (
	"context"
	"strings"
)

// Only the active account source can lend these in-process owners. Grant
// generations are opaque, non-secret and never recycled after revocation.
type credentialProvider interface {
	SyncCredentialOwners(accountBinding) (credentialBindings, bool)
}

type credentialBindings struct {
	Catalogs      *syncCatalogs
	Client        managedCredentialOwner
	Grant         func(accountBinding, string) string
	Fresh         func(accountBinding) bool
	Status        *signinStatusPort
	OAuthStatus   func(context.Context, accountBinding, string, string) ([]signinRecord, error)
	ReadStatus    func(context.Context, accountBinding, string, string) ([]byte, error)
	DataDir, Home string
	ApprovePath   func(accountBinding, string, string) bool
	NewIndex      func(accountBinding, string) bool
	SSHFilesOnly  bool
	Scopes        map[string]secretScopeOwner
	// Shared by the owners of this one borrow. Nil asks every time.
	Round *checkRound
}

// The scope owner runs revision checks inside its writer. All three methods
// check the pinned binding and grant, including inside the mutation.
type secretScopeOwner struct {
	Read   func(context.Context, accountBinding, string) (syncListing, error)
	Valid  func(context.Context, accountBinding, string, string, *syncItem) bool
	Import func(context.Context, accountBinding, string, string, *syncItem, *syncItem) error
}

type credentialHost struct {
	accountSyncSource
	*secretSource
	managedSSHSource
	signinSources
	lease        accountLease
	binding      accountBinding
	connection   string
	sshFilesOnly bool
	grant        func(accountBinding, string) string
	generations  map[string]string
	scopes       map[string]secretScopeOwner
	oauthStatus  func(context.Context, accountBinding, string, string) ([]signinRecord, error)
}

func (p *syncAccount) bindCredentials() {
	provider, ok := p.lease.g.source.(credentialProvider)
	if !ok || p.t.blocked || !p.lease.Current() || !p.binding.Allowed {
		return
	}
	b := p.binding
	owners, ok := provider.SyncCredentialOwners(b)
	if !ok || owners.Grant == nil || !p.lease.Current() {
		return
	}
	if owner, ok := provider.(supervisedProfile); ok {
		bindProfile(owner, b, p.t.profile, &owners)
	}
	p.t.round, p.lease.round = owners.Round, owners.Round
	h := &credentialHost{accountSyncSource: p.source, lease: p.lease, binding: b, grant: owners.Grant,
		sshFilesOnly: owners.SSHFilesOnly,
		connection:   owners.Client.CredentialConnectionID(), generations: map[string]string{}, scopes: map[string]secretScopeOwner{}}
	current := func(pin accountBinding) bool {
		return pin == b && h.lease.Current() && h.lease.Binding() == b
	}
	h.secretSource = newSecretSource(b, p.t.profile, owners.Client, current, owners.Fresh)
	if h.secretSource == nil || h.CredentialConnectionID() == "" {
		return
	}
	for _, ns := range []string{"sign-ins", "ssh-keys", "secrets"} {
		if p.permitted(ns) {
			h.generations[ns] = owners.Grant(b, ns)
		}
	}
	for _, scope := range []string{"git-identity", "extension", "config"} {
		h.scopes[scope] = owners.Scopes[scope]
	}
	h.managedSSHSource = managedSSHSource{Pinned: b, Grant: h.generations["ssh-keys"], DataDir: owners.DataDir, Home: owners.Home,
		ApprovePath: owners.ApprovePath, NewIndex: owners.NewIndex,
		CurrentGrant: func(pin accountBinding, g string) bool { return h.currentGrant(pin, "ssh-keys", g) }}
	if port := owners.Status; port != nil {
		owners.ReadStatus = nil
		if owners.OAuthStatus != nil && port.matches(b, h.generations["sign-ins"], h.connection) {
			h.oauthStatus = owners.OAuthStatus
			owners.ReadStatus = port.readStatus
			grant := h.grant
			h.grant = func(pin accountBinding, ns string) string {
				g := grant(pin, ns)
				if ns == "sign-ins" && !port.matches(pin, g, h.connection) {
					return ""
				}
				return g
			}
		}
	}
	h.signinSources = signinSources{Pinned: b, Grant: h.generations["sign-ins"], ReadStatus: owners.ReadStatus,
		CurrentGrant: func(pin accountBinding, g string) bool { return h.currentGrant(pin, "sign-ins", g) }, authority: h, lease: p.lease}
	if h.CredentialConnectionID() != "" {
		p.source = h
		switch p.t.selection {
		case "", "sign-ins", "!sign-ins", syncStatusSelection:
			if owners.Catalogs != nil && h.SigninReady() {
				p.t.catalogs = owners.Catalogs
			}
		}
	}
}

// A status-only activation must never fetch the general credential inventory.
func (h *credentialHost) SigninOAuth(ctx context.Context) ([]signinRecord, error) {
	g := h.SyncGrant(h.binding, "sign-ins")
	if ctx.Err() != nil || g == "" {
		return nil, accountUnavailable
	}
	if h.oauthStatus == nil {
		return nil, accountUnavailable
	}
	rows, err := h.oauthStatus(ctx, h.binding, g, h.connection)
	if err != nil || rows == nil || ctx.Err() != nil || !h.currentGrant(h.binding, "sign-ins", g) {
		return nil, accountUnavailable
	}
	return rows, nil
}

func (h *credentialHost) CredentialConnectionID() string {
	if h == nil || h.connection == "" || !h.lease.round.check(func() bool {
		return h.secretSource.CredentialConnectionID() == h.connection && h.lease.Current()
	}) {
		return ""
	}
	return h.connection
}

func (h *credentialHost) currentGrant(b accountBinding, ns, g string) bool {
	return h != nil && b == h.binding && b.Allowed && (ns == "sign-ins" || b.Secrets) &&
		g != "" && h.generations[ns] == g && h.lease.round.check(func() bool {
		return h.CredentialConnectionID() != "" && h.grant(b, ns) == g && h.CredentialConnectionID() != ""
	})
}

func (h *credentialHost) SyncGrant(b accountBinding, ns string) string {
	g := h.generations[ns]
	if !h.lease.round.check(func() bool {
		return h.currentGrant(b, ns, g) && (ns != "sign-ins" || h.SigninReady())
	}) {
		return ""
	}
	switch ns {
	case "sign-ins":
	case "ssh-keys":
		if h.ApprovePath == nil || h.NewIndex == nil || h.Home == "" || h.DataDir == "" {
			return ""
		}
	case "secrets":
		for _, s := range h.scopes {
			if s.Read == nil || s.Valid == nil || s.Import == nil {
				return ""
			}
		}
	default:
		return ""
	}
	return g
}

func (h *credentialHost) SyncSecretScope(ctx context.Context, scope string) (syncListing, error) {
	s, ok := h.scopes[scope]
	g := h.SyncGrant(h.binding, "secrets")
	if !ok || ctx.Err() != nil || g == "" {
		return nil, accountUnavailable
	}
	rows, err := s.Read(ctx, h.binding, g)
	if err != nil || rows == nil || ctx.Err() != nil || !h.currentGrant(h.binding, "secrets", g) {
		return nil, accountUnavailable
	}
	for k, item := range rows {
		if item == nil || !strings.HasPrefix(k, scope+"/") || !h.SyncSecretValid(k, item) {
			return nil, accountUnavailable
		}
	}
	return rows, nil
}

func (h *credentialHost) SyncSecretValid(k string, item *syncItem) bool {
	scope, rest, found := strings.Cut(k, "/")
	s, ok := h.scopes[scope]
	g := h.SyncGrant(h.binding, "secrets")
	return found && rest != "" && ok && g != "" && s.Valid(h.lease.ctx, h.binding, g, k, item) && h.currentGrant(h.binding, "secrets", g)
}

func (h *credentialHost) SyncSecretImport(ctx context.Context, k string, before, after *syncItem) error {
	scope, _, _ := strings.Cut(k, "/")
	g := h.SyncGrant(h.binding, "secrets")
	if ctx.Err() != nil || g == "" || !h.SyncSecretValid(k, before) || !h.SyncSecretValid(k, after) {
		return accountUnavailable
	}
	if h.scopes[scope].Import(ctx, h.binding, g, k, before, after) != nil || ctx.Err() != nil || !h.currentGrant(h.binding, "secrets", g) {
		return accountUnavailable
	}
	return nil
}
