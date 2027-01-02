package main

import (
	"context"
	"crypto/ecdh"
	"encoding/json"
	"net/url"
	"sync"
	"time"
)

// The unlock owner resolves the original client fingerprint against its live
// registry, including issuer liveness. Revision must change on replacement.
type pageGrant struct {
	Client, Account, Method, Revision string
	ExpiresAt                         int64
	Revoked                           bool
}

type pageGrantSource interface {
	PageGrant(client string) (pageGrant, bool)
}

// Atomically compare the verified sequence of digests with the persisted
// contact and email binding. A failed read or update is not a first contact.
type pageContactSource interface {
	PageCheckRecipients(accountLease, []pageRecipientPin) bool
	PagePinRecipients(accountLease, []pageRecipientPin, func() bool) bool
	PagePin(lease accountLease, account string, chain []string, incarnation string) bool
	PagePinReceived(lease accountLease, account, label string, chain []string, incarnation string) bool
}

type pageBinding struct {
	proof pageProof
	grant pageGrant
}

type pageCall struct{ session, call string }
type managedPages struct {
	mu        sync.Mutex
	proposed  pageBinding
	committed map[pageCall]pageBinding
}

func init() {
	pageAuthority = &managedPages{committed: make(map[pageCall]pageBinding)}
}

func pageIdentity(l accountLease) (pageProof, bool) {
	b := l.Binding()
	if b.Relay == "" || b.Keyspace != "acct:"+b.Account || len(pageBytes(b.Root)) != 32 ||
		len(pageBytes(b.Digest)) != 32 || len(pageBytes(b.Incarnation)) != 16 || !l.Current() {
		return pageProof{}, false
	}
	return pageProof{Account: b.Account, Machine: b.Device, Root: b.Root, Name: b.Name, generation: l.g.lifetime.Done()}, true
}

func (*managedPages) Identity() (pageProof, bool) {
	l, ok := pageAccountAcquire()
	if !ok {
		return pageProof{}, false
	}
	defer l.Close()
	return pageIdentity(l)
}

func livePageGrant(l accountLease, client string) (pageGrant, bool) {
	src, ok := l.g.source.(pageGrantSource)
	if !ok || !l.Current() {
		return pageGrant{}, false
	}
	g, ok := src.PageGrant(client)
	return g, ok && g.Method == "account-grant" && g.Client == client && g.Account == l.g.binding.Account &&
		g.Revision != "" && !g.Revoked && (g.ExpiresAt == 0 || g.ExpiresAt > parityNow().UnixMilli()) && l.Current()
}

func (b pageBinding) live(l accountLease) bool {
	if b.proof.generation != l.g.lifetime.Done() {
		return false
	}
	if b.proof.local {
		id, ok := pageIdentity(l)
		return ok && localPageOwner(l) && id.Account == b.proof.Owner && id.Machine == b.proof.Device && id.Root == b.proof.Root
	}
	g, ok := livePageGrant(l, b.proof.Client)
	return ok && g == b.grant
}

// The private dispatcher serializes render calls. Only an authenticated
// local Core invocation or a live remote grant can bind a page.
func (a *managedPages) Propose(p pageProof) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.proposed = pageBinding{}
	if p.SessionID == "" || p.CallID == "" || p.Execution == "" || len(a.committed) >= 65536 {
		return false
	}
	if _, exists := a.committed[pageCall{p.SessionID, p.CallID}]; exists {
		return false
	}
	l, ok := pageAccountAcquire()
	if !ok {
		return false
	}
	defer l.Close()
	id, ok := pageIdentity(l)
	if !ok {
		return false
	}
	var g pageGrant
	if p.local {
		if !localPageOwner(l) || p.Client != "" || p.Owner != "" || p.Device != "" || id.Account == "" || id.Machine == "" {
			return false
		}
		p.Owner, p.Device = id.Account, id.Machine
	} else {
		if p.Client == "" || p.Owner == "" || p.Device == "" {
			return false
		}
		g, ok = livePageGrant(l, p.Client)
		if !ok {
			return false
		}
	}
	p.Account, p.Machine, p.Root, p.Name, p.generation = id.Account, id.Machine, id.Root, id.Name, id.generation
	a.proposed = pageBinding{p, g}
	return true
}

// A managed render returns the draft before Core confirms the execution.
// Reject an existing conflict here, then check again under the write lock.
func (a *managedPages) StageRecipients(p pageProof, pins []pageRecipientPin) bool {
	l, ok := pageAccountAcquire()
	if !ok {
		return false
	}
	defer l.Close()
	store, ok := l.g.source.(pageContactSource)
	if !ok || p.selection == nil || !a.check(l, p, true) || !store.PageCheckRecipients(l, pins) {
		return false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.proposed.proof.selection != p.selection || !a.proposed.live(l) {
		return false
	}
	p.selection.pins = pins
	return true
}

func (a *managedPages) Commit(execution string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	b := a.proposed
	a.proposed = pageBinding{}
	if execution == "" || b.proof.Execution != execution {
		return false
	}
	l, ok := pageAccountAcquire()
	if !ok {
		return false
	}
	defer l.Close()
	if !b.live(l) {
		return false
	}
	if selection := b.proof.selection; selection != nil {
		store, ok := l.g.source.(pageContactSource)
		if !ok || len(selection.pins) == 0 || !store.PagePinRecipients(l, selection.pins, func() bool { return b.live(l) }) {
			return false
		}
		b.proof.selection = nil
	}
	a.committed[pageCall{b.proof.SessionID, b.proof.CallID}] = b
	return true
}

func (a *managedPages) Current(session, call string) (pageProof, bool) {
	l, ok := pageAccountAcquire()
	if !ok {
		return pageProof{}, false
	}
	defer l.Close()
	a.mu.Lock()
	b, exists := a.committed[pageCall{session, call}]
	a.mu.Unlock()
	if !exists || !b.live(l) {
		return pageProof{}, false
	}
	return b.proof, true
}

func (a *managedPages) check(l accountLease, p pageProof, draft bool) bool {
	if p.SessionID == "" {
		id, ok := pageIdentity(l)
		return ok && !draft && id == p
	}
	a.mu.Lock()
	b := a.committed[pageCall{p.SessionID, p.CallID}]
	if draft {
		b = a.proposed
		// pageDraft passes the pre-identity proof during email resolution.
		if p.local {
			p.Owner, p.Device = b.proof.Owner, b.proof.Device
		}
		p.Account, p.Machine, p.Root, p.Name, p.generation = b.proof.Account, b.proof.Machine, b.proof.Root, b.proof.Name, b.proof.generation
	}
	a.mu.Unlock()
	return b.proof == p && b.live(l)
}

func (a *managedPages) key(p pageProof, op string, input []byte) ([]byte, bool) {
	l, ok := pageAccountAcquire()
	if !ok {
		return nil, false
	}
	defer l.Close()
	if !a.check(l, p, false) {
		return nil, false
	}
	var out []byte
	switch op {
	case "sign":
		if len(input) != 32 {
			return nil, false
		}
		out, ok = l.Sign(input)
		ok = ok && len(out) == 64
	case "derive":
		if _, err := ecdh.P256().NewPublicKey(input); err != nil || p.SessionID != "" {
			return nil, false
		}
		out, ok = l.Derive(input)
		ok = ok && len(out) == 32
	case "public":
		out, ok = l.EncryptionPublic()
		_, err := ecdh.P256().NewPublicKey(out)
		ok = ok && err == nil
	default:
		return nil, false
	}
	if !ok || !a.check(l, p, false) {
		clear(out)
		return nil, false
	}
	return out, true
}
func (a *managedPages) Sign(p pageProof, msg []byte) ([]byte, bool) { return a.key(p, "sign", msg) }
func (a *managedPages) Derive(p pageProof, peer []byte) ([]byte, bool) {
	return a.key(p, "derive", peer)
}
func (a *managedPages) EncryptionPublic(p pageProof) ([]byte, bool) { return a.key(p, "public", nil) }

func (a *managedPages) Directory(p pageProof, email, account string, send bool) (pageHead, bool) {
	l, ok := pageAccountAcquire()
	if !ok {
		return pageHead{}, false
	}
	defer l.Close()
	draft := email != ""
	live := func() bool { return a.check(l, p, draft) }
	get := func(path string, target any) bool {
		if !live() {
			return false
		}
		ctx, cancel := context.WithTimeout(l.ctx, 30*time.Second)
		defer cancel()
		status, data, err := l.Request(ctx, "GET", path, nil)
		return err == nil && status >= 200 && status < 300 && live() && json.Unmarshal(data, target) == nil
	}
	if !live() || draft == (account != "") || draft && !send || send && p.SessionID == "" {
		return pageHead{}, false
	}
	if send {
		var flags struct {
			Account struct {
				PageDelivery bool `json:"pageDelivery"`
			} `json:"account"`
		}
		if !get("/v1/account", &flags) || !flags.Account.PageDelivery {
			return pageHead{}, false
		}
	}
	var directory pageDirectory
	if draft {
		var lookup struct {
			AccountID       string        `json:"accountId"`
			DeliveryAllowed bool          `json:"deliveryAllowed"`
			Keyspace        pageDirectory `json:"keyspace"`
		}
		if !pageEmail.MatchString(email) || !get("/v1/people?email="+url.QueryEscape(email), &lookup) || !lookup.DeliveryAllowed {
			return pageHead{}, false
		}
		account, directory = lookup.AccountID, lookup.Keyspace
	} else if !pageAccountID.MatchString(account) || !get("/v1/people/"+account+"/heads?after=0", &directory) {
		return pageHead{}, false
	}
	head, chain, ok := directory.verify(account)
	if !ok || !live() {
		return pageHead{}, false
	}
	b := l.Binding()
	if account == b.Account {
		if head.Root != b.Root || head.Digest != b.Digest || head.Incarnation != b.Incarnation ||
			head.Devices[b.Device].Enc == nil {
			return pageHead{}, false
		}
	}
	if draft {
		head.chain = chain
	} else if !send && p.SessionID == "" && account != b.Account {
		// A directory lookup alone cannot enroll a new contact. Only the
		// inbox can confirm this exact chain after opening the signed page.
		head.confirmSender = a.senderConfirmation(p, account, chain, head.Incarnation)
	} else if send || account != b.Account {
		store, ok := l.g.source.(pageContactSource)
		if !ok || !live() || !store.PagePin(l, account, chain, head.Incarnation) {
			return pageHead{}, false
		}
	}
	if !live() {
		return pageHead{}, false
	}
	return head, true
}

func (a *managedPages) senderConfirmation(p pageProof, account string, chain []string, incarnation string) func(string) bool {
	return func(label string) bool {
		lease, ok := pageAccountAcquire()
		if !ok {
			return false
		}
		defer lease.Close()
		store, ok := lease.g.source.(pageContactSource)
		return ok && a.check(lease, p, false) && store.PagePinReceived(lease, account, label, chain, incarnation) && a.check(lease, p, false)
	}
}
