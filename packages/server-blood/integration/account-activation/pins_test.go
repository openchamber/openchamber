package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"testing"
	"time"
)

func contactActivation(t *testing.T) *activation {
	t.Helper()
	dir := t.TempDir()
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	st := info.Sys().(*syscall.Stat_t)
	empty := page64(pageHash(nil))
	b := accountBinding{Account: "owner", Inode: st.Ino, API: "https://api.test", Relay: "https://relay.test",
		Device: "device", Machine: "machine", Credential: "credential", Generation: "generation",
		Keyspace: "acct:owner", Root: empty, Digest: empty, Incarnation: page64(pageRandom(16))}
	s := &loginSession{b: b, token: page64(pageRandom(32)), snapshot: loginFiles{
		path: dir, dev: uint64(st.Dev), ino: st.Ino, accounts: empty, keys: empty,
	}}
	s.arm(time.Now().UnixMilli())
	t.Cleanup(s.Lock)
	return &activation{loginSession: s, binding: b, config: dir, info: info}
}

func TestContactTransition(t *testing.T) {
	d := contactActivation(t)
	path := filepath.Join(d.config, "share-pages", "contacts.json")
	pages := &managedPages{}
	activate := func() func() {
		revoke, ok := accountActivate(d)
		if !ok {
			t.Fatal("activation failed")
		}
		t.Cleanup(revoke)
		return revoke
	}
	confirmation := func(sender string) func(string) bool {
		p, ok := pages.Identity()
		if !ok {
			t.Fatal("missing account identity")
		}
		return pages.senderConfirmation(p, sender, []string{page64(pageRandom(32))}, page64(pageRandom(16)))
	}
	for _, transition := range []string{"replace", "replace-existing", "revoke", "revoke-at-commit"} {
		before, err := os.ReadFile(path)
		missing := transition == "replace"
		if missing && !os.IsNotExist(err) || !missing && err != nil {
			t.Fatalf("%s: unexpected initial contacts: %v", transition, err)
		}
		revoke := activate()
		confirm := confirmation("new-sender")
		result := make(chan bool, 1)
		func() {
			lock, frame := &contactLock, "(*activation).pinContact("
			if transition == "revoke-at-commit" {
				lock, frame = &accountActive.Load().commit, "accountLease.commitIfCurrent("
			}
			lock.Lock()
			defer lock.Unlock()
			go func() { result <- confirm("Alice") }()
			// Wait past the authority check without adding a production hook.
			stack := make([]byte, 1<<20)
			deadline := time.Now().Add(5 * time.Second)
			blocked := func() bool {
				for trace := range bytes.SplitSeq(stack[:runtime.Stack(stack, true)], []byte("\n\n")) {
					if bytes.Contains(trace, []byte(frame)) && bytes.Contains(trace, []byte("sync.Mutex.Lock")) {
						return true
					}
				}
				return false
			}
			for !blocked() {
				if time.Now().After(deadline) {
					t.Fatalf("confirmation did not block in %s", frame)
				}
				runtime.Gosched()
			}
			switch transition {
			case "revoke-at-commit":
				// Stop the source after the last live check, with the
				// temporary file flushed and ready to replace contacts.
				d.Lock()
			case "revoke":
				revoke()
			case "replace-existing":
				done := make(chan struct{})
				go func() {
					revoke()
					close(done)
				}()
				activate()
				<-done
			default:
				activate()
			}
		}()
		if <-result {
			t.Fatalf("%s: stale confirmation succeeded", transition)
		}
		after, err := os.ReadFile(path)
		if missing && !os.IsNotExist(err) || !missing && (err != nil || !bytes.Equal(before, after)) {
			t.Fatalf("%s: stale confirmation changed contacts", transition)
		}
		if (transition == "replace" || transition == "replace-existing") && !confirmation("known-"+transition)("Bob") {
			t.Fatal("current confirmation failed")
		}
	}
}

func TestReceivedContactContinuity(t *testing.T) {
	a := contactActivation(t)
	revoke, ok := accountActivate(a)
	if !ok {
		t.Fatal("activation failed")
	}
	defer revoke()
	lease, ok := accountAcquire()
	if !ok {
		t.Fatal("missing lease")
	}
	defer lease.Close()
	dir, b := a.config, a.binding
	chain := []string{page64(pageRandom(32)), page64(pageRandom(32))}
	inc := page64(pageRandom(16))
	if a.PagePin(lease, "sender", chain, inc) {
		t.Fatal("lookup enrolled an unknown sender")
	}
	if !a.PagePinReceived(lease, "sender", "Alice", chain, inc) {
		t.Fatal("first verified page requires prior outbound contact")
	}
	data, err := os.ReadFile(filepath.Join(dir, "share-pages", "contacts.json"))
	if err != nil {
		t.Fatal(err)
	}
	var store contactStore
	if err := json.Unmarshal(data, &store); err != nil {
		t.Fatal(err)
	}
	row := store.Accounts[b.Account].Contacts["sender"]
	if row.Label != "Alice" || row.Emails == nil || len(row.Emails) != 0 || row.Head.Digest != chain[1] {
		t.Fatal("incoming contact lost its name, invented an address or pinned the wrong head")
	}
	if a.PagePinReceived(lease, "sender", "Alice", chain[:1], inc) ||
		a.PagePinReceived(lease, "sender", "Alice", []string{chain[0], page64(pageRandom(32))}, inc) ||
		a.PagePinReceived(lease, "sender", "Alice", chain, page64(pageRandom(16))) ||
		a.PagePinReceived(lease, "sender", "Alice", []string{page64(pageRandom(32)), chain[1]}, inc) ||
		a.PagePin(lease, "other", chain, inc) {
		t.Fatal("accepted a rollback, fork, replacement identity or unknown contact")
	}
	if !a.PagePin(lease, "sender", chain, inc) {
		t.Fatal("rejected update damaged the original contact")
	}
}
