package main

import "testing"

func TestLocalPageOwner(t *testing.T) {
	b := accountBinding{API: "https://api.invalid", Relay: "https://relay.invalid", Account: "owner", Device: "device",
		Machine: "host", Credential: "ref", Generation: "1", Inode: 1, Keyspace: "acct:owner",
		Root: page64(make([]byte, 32)), Digest: page64(make([]byte, 32)), Incarnation: page64(make([]byte, 16))}
	activate := func(binding accountBinding) func() {
		closeLease, ok := activateLease(&localPagesActive, &testAccount{b: binding, done: make(chan struct{})})
		if !ok {
			t.Fatal("local lease")
		}
		t.Cleanup(closeLease)
		return closeLease
	}
	owner := managedPages{committed: make(map[pageCall]pageBinding)}
	p := pageProof{local: true, SessionID: "ses_a", CallID: "call", Execution: "run"}
	revoke := activate(b)
	spoof := p
	spoof.Owner = b.Account
	if owner.Propose(spoof) || !owner.Propose(p) {
		t.Fatal("only the lease may supply an identity")
	}
	revoke()
	if owner.Commit(p.Execution) || len(owner.committed) != 0 || owner.Propose(p) {
		t.Fatal("revoked owner retained authority")
	}
	activate(b)
	if !owner.Propose(p) {
		t.Fatal("fresh local login")
	}
	other := b
	other.Account, other.Keyspace = "other", "acct:other"
	activate(other)
	if owner.Commit(p.Execution) || len(owner.committed) != 0 {
		t.Fatal("changed owner committed a pending call")
	}
	activate(b)
	if !owner.Propose(p) {
		t.Fatal("original owner signed back in")
	}
	changed := b
	changed.Device = "replacement"
	activate(changed)
	if owner.Commit(p.Execution) || len(owner.committed) != 0 {
		t.Fatal("changed device committed a pending call")
	}
	if !owner.Propose(p) || !owner.Commit(p.Execution) {
		t.Fatal("new authenticated call")
	}
	current, ok := owner.Current(p.SessionID, p.CallID)
	if !ok || current.Device != changed.Device || current.Owner != changed.Account || current.Client != "" {
		t.Fatal("wrong delivery identity")
	}
	activate(changed)
	if _, ok := owner.Current(p.SessionID, p.CallID); ok {
		t.Fatal("replacement login inherited a page")
	}
}
