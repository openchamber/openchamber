package main

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"syscall"
	"time"

	"ocplace/plat"
)

var contactLock sync.Mutex

type pinnedContact struct {
	Account     string   `json:"accountId"`
	Emails      []string `json:"emails"`
	Label       string   `json:"label"`
	Name        *string  `json:"name"`
	Root        string   `json:"root"`
	Incarnation string   `json:"incarnation"`
	Head        loginPin `json:"head"`
	First       int64    `json:"firstSeenAt"`
}
type contactBook struct {
	Contacts map[string]pinnedContact `json:"contacts"`
}
type contactStore struct {
	Version  int                    `json:"version"`
	Accounts map[string]contactBook `json:"accounts"`
}

type contactOperation int

const (
	checkRecipients contactOperation = iota
	commitRecipients
	refreshContact
	receiveContact
)

func (a *activation) PageCheckRecipients(lease accountLease, pins []pageRecipientPin) bool {
	return a.pinContact(lease, pins, "", checkRecipients, nil)
}

func (a *activation) PagePinRecipients(lease accountLease, pins []pageRecipientPin, authorized func() bool) bool {
	if authorized == nil {
		return false
	}
	return a.pinContact(lease, pins, "", commitRecipients, authorized)
}

func (a *activation) PagePin(lease accountLease, account string, chain []string, incarnation string) bool {
	return a.pinContact(lease, []pageRecipientPin{{account, "", incarnation, chain}}, "", refreshContact, nil)
}

// Only the inbox may enroll a sender, after verifying and opening its page.
func (a *activation) PagePinReceived(lease accountLease, account, label string, chain []string, incarnation string) bool {
	return a.pinContact(lease, []pageRecipientPin{{account, "", incarnation, chain}}, label, receiveContact, nil)
}

func (a *activation) pinContact(lease accountLease, pins []pageRecipientPin, label string, op contactOperation, authorized func() bool) bool {
	contactLock.Lock()
	defer contactLock.Unlock()
	live := func() bool { return lease.Current() && a.Current() && (authorized == nil || authorized()) }
	if len(pins) == 0 || len(pins) > 10 || !live() {
		return false
	}
	seen := make(map[string]bool)
	for _, pin := range pins {
		if !pageAccountID.MatchString(pin.account) || len(pin.chain) == 0 || len(pageBytes(pin.incarnation)) != 16 {
			return false
		}
		if op == checkRecipients || op == commitRecipients {
			key := strings.ToLower(pin.email)
			if seen[key] || !pageEmail.MatchString(pin.email) {
				return false
			}
			seen[key] = true
		}
		for _, digest := range pin.chain {
			if len(pageBytes(digest)) != 32 {
				return false
			}
		}
	}
	root := a.snapshot.directory()
	if root == nil {
		return false
	}
	defer root.Close()
	if op == receiveContact || op == commitRecipients {
		if err := plat.Mkdirat(int(root.Fd()), "share-pages", 0700); err != nil && err != syscall.EEXIST {
			return false
		}
	}
	fd, err := plat.Openat(int(root.Fd()), "share-pages", syscall.O_DIRECTORY|syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	const file = "contacts.json"
	var dir *os.File
	var before []byte
	if err == nil {
		dir = os.NewFile(uintptr(fd), "share-pages")
		defer dir.Close()
		if !syncPrivate(dir, os.ModeDir|0700) {
			return false
		}
		var ok bool
		before, ok = loginRead(dir, file)
		if !ok {
			return false
		}
	} else if op != checkRecipients || err != syscall.ENOENT {
		return false
	}
	store := contactStore{1, map[string]contactBook{}}
	if before != nil {
		store = contactStore{}
		dec := json.NewDecoder(bytes.NewReader(before))
		dec.DisallowUnknownFields()
		if !loginUnique(before) || dec.Decode(&store) != nil || store.Version != 1 || store.Accounts == nil {
			return false
		}
	}
	book, found := store.Accounts[a.b.Account]
	if !found {
		book.Contacts = map[string]pinnedContact{}
	}
	if book.Contacts == nil {
		return false
	}
	owners := make(map[string]string)
	for id, row := range book.Contacts {
		if !pageAccountID.MatchString(id) || id != row.Account || row.Emails == nil || row.Head.Seq == 0 || row.First <= 0 ||
			len(pageBytes(row.Root)) != 32 || len(pageBytes(row.Head.Digest)) != 32 || len(pageBytes(row.Incarnation)) != 16 {
			return false
		}
		for _, addr := range row.Emails {
			key := strings.ToLower(addr)
			if !pageEmail.MatchString(addr) || owners[key] != "" && owners[key] != id {
				return false
			}
			owners[key] = id
			for _, pin := range pins {
				if pin.account != id && strings.EqualFold(pin.email, addr) {
					return false
				}
			}
		}
	}
	// Compare every chain against the latest book under the same lock.
	// A conflict in the last recipient must discard the whole update.
	changed := false
	for _, pin := range pins {
		account, email, chain := pin.account, pin.email, pin.chain
		row, known := book.Contacts[account]
		if !known {
			if op == refreshContact {
				return false
			}
			name := label
			if email != "" {
				name = email
			}
			row = pinnedContact{Account: account, Label: name, Emails: []string{}, Root: chain[0], Incarnation: pin.incarnation, First: time.Now().UnixMilli()}
		} else if row.Root != chain[0] || row.Incarnation != pin.incarnation || row.Head.Seq > uint64(len(chain)) || chain[row.Head.Seq-1] != row.Head.Digest {
			return false
		}
		key := strings.ToLower(email)
		if email != "" && owners[key] != "" && owners[key] != account {
			return false
		}
		if email != "" && owners[key] == "" {
			row.Emails = append(row.Emails, email)
			owners[key] = account
		} else if row.Head.Seq == uint64(len(chain)) {
			continue
		}
		row.Head = loginPin{Seq: uint64(len(chain)), Digest: chain[len(chain)-1]}
		book.Contacts[account] = row
		changed = true
	}
	if op == checkRecipients || !changed {
		return live()
	}
	store.Accounts[a.b.Account] = book
	raw := pageJSON(store)
	if len(raw) == 0 || len(raw) > 16<<20 {
		return false
	}
	temp := ".pin-" + page64(pageRandom(18))
	handle, err := plat.Openat(fd, temp, syscall.O_CLOEXEC|syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return false
	}
	defer plat.Unlinkat(fd, temp)
	f := os.NewFile(uintptr(handle), temp)
	_, err = f.Write(raw)
	flushed := err == nil && f.Sync() == nil
	if f.Close() != nil || !flushed {
		return false
	}
	current, ok := loginRead(dir, file)
	if !ok || !bytes.Equal(current, before) || !live() {
		return false
	}
	committed := lease.commitIfCurrent(func() bool { return plat.Renameat(fd, temp, fd, file) == nil })
	return committed && dir.Sync() == nil && live()
}
