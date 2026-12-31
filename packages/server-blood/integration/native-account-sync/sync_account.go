package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"unicode/utf8"

	"ocplace/plat"
)

type accountSyncSource interface {
	SyncMaterial() (idKey, adk []byte, generation uint32, ok bool)
	SyncDirectory() string
}

type syncMap = map[string]any
type syncListing = map[string]*syncItem
type syncMark struct {
	Q      uint64
	Digest string
}
type syncCheckpoint struct {
	WebEngine string `json:",omitempty"`
	Version   uint64
	Seen      map[string]syncMark
	Document  syncMap
	Spaces    map[string]*syncCursor
}
type syncCursor struct {
	Version uint64
	Seen    map[string]syncMark
}
type syncBatch struct {
	*syncAccount
	name          string
	cursor        *syncCursor
	local, remote syncListing
	retired       bool
	reencrypt     map[string]bool
	replicas      map[string]bool
}

// Optional typed access to the host's data owners. The host resolves logical
// keys, validates the formats and applies changes by revision under its lock.
type syncStorage interface {
	SyncList(context.Context, string) (syncListing, []string, error)
	SyncApply(context.Context, string, syncListing, syncListing) error
	SyncHold(context.Context, string, syncListing) (held, unread syncMap, err error)
	SyncMissing(context.Context) ([]syncMap, error)
}
type syncAccount struct {
	rotation      *rotationSource
	t             *syncTxn
	lease         accountLease
	source        accountSyncSource
	root          string
	binding       accountBinding
	gen           uint32
	files         *os.File
	path, slot    string
	state         syncCheckpoint
	before, flags []byte
	task          taskExchange
	storage       syncStorage
	credentials   map[string]*credentialAdapter
	batches       []*syncBatch
	adapters      map[string]bool
	incomplete    bool
}

const syncSpaces = "profile themes magic-prompts agents commands skills plugins skill-catalogs secrets ssh-keys sign-ins opencode-config mcp memory notes todos plans tasks extensions folders drafts"
const syncFileType = "application/octet-stream"

var syncSnippet = regexp.MustCompile(`^global/[a-z0-9][a-z0-9_-]{0,79}\.md$`)

func syncAcquire(t *syncTxn) (syncProvider, error) {
	lease, ok := accountAcquire()
	if !ok {
		lease, ok = localSyncActive.Load().acquire()
	}
	if !ok {
		return nil, nil
	}
	b := lease.Binding()
	src, ok := lease.g.source.(accountSyncSource)
	if !ok || !b.Allowed {
		lease.Close()
		return nil, nil
	}
	p := &syncAccount{t: t, lease: lease, binding: b, source: src}
	valid := false
	defer func() {
		if !valid {
			p.close()
		}
	}()
	var st syscall.Stat_t
	if syscall.Fstat(int(t.profile.Fd()), &st) != nil || b.Dev != uint64(st.Dev) || b.Inode != st.Ino || b.Epoch == 0 || !syncDevice.MatchString(b.Device) || !lease.Current() {
		return nil, accountUnavailable
	}
	id, adk, gen, ok := src.SyncMaterial()
	clear(id)
	clear(adk)
	if !ok || len(id) != 32 || len(adk) != 32 || gen == 0 || !lease.Current() {
		return nil, accountUnavailable
	}
	p.gen = gen
	p.root = t.root
	p.storage = nativeStorage{p}
	p.adapters = map[string]bool{"snippets": true}
	for name := range syncRegistry {
		if knowledgeAvailable(p, name) {
			if !credentialSpace(name) {
				p.adapters[name] = true
			}
		}
	}
	dir := src.SyncDirectory()
	canonical, err := filepath.EvalSymlinks(dir)
	if err != nil || canonical != dir || !filepath.IsAbs(dir) || !lease.Current() {
		return nil, accountUnavailable
	}
	root, err := os.Open(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if !syncPrivate(root, os.ModeDir|0700) {
		return nil, accountUnavailable
	}
	// Refuse a partial listing when the alternate store is also present.
	if _, err = os.Lstat(filepath.Join(dir, "snippets")); !os.IsNotExist(err) {
		return nil, accountUnavailable
	}
	if err = plat.Mkdirat(int(root.Fd()), "snippet", 0700); err != nil && !errors.Is(err, syscall.EEXIST) {
		return nil, err
	}
	p.files, err = syncOpenAt(root, "snippet", syscall.O_DIRECTORY)
	if err != nil {
		return nil, err
	}
	p.path = filepath.Join(dir, "snippet")
	if !p.current() {
		return nil, accountUnavailable
	}
	if extensionBinding(p) == nil {
		delete(p.adapters, "extensions")
	}
	p.slot = "checkpoint-" + syncHash(syncJSON([]string{b.API, b.Account, b.Device, b.Keyspace, b.Incarnation}))
	p.bindCredentials()
	valid = true
	return p, nil
}

func (p *syncAccount) close() {
	if p.files != nil {
		p.files.Close()
	}
	p.lease.Close()
}
func (p *syncAccount) current() bool {
	if p.rotation != nil {
		return p.rotation.Current()
	}
	return p.t.round.check(func() bool { return p.t.round.once("account", p.admitted) })
}

func (p *syncAccount) admitted() bool {
	if !p.lease.Current() || !p.binding.Allowed || filepath.Dir(p.path) != p.source.SyncDirectory() {
		return false
	}
	if _, err := os.Lstat(filepath.Join(filepath.Dir(p.path), "snippets")); !os.IsNotExist(err) {
		return false
	}
	a, err := os.Lstat(p.path)
	if err != nil || !a.IsDir() {
		return false
	}
	b, err := p.files.Stat()
	return err == nil && os.SameFile(a, b) && syncPrivate(p.files, os.ModeDir|0700) && p.lease.Current()
}

// Keep both pending writes and the checkpoint confidential. A journal for
// another profile, device, key generation or directory cannot be replayed.
func (p *syncAccount) protect(name string, data []byte, seal bool) ([]byte, error) {
	return p.protectAt(name, data, seal, p.gen)
}

func (p *syncAccount) protectAt(name string, data []byte, seal bool, generation uint32) ([]byte, error) {
	if generation != p.gen && (seal || name != p.slot && name != "pending") {
		return nil, accountUnavailable
	}
	box, err := p.boxAt("native checkpoint", generation)
	if err != nil {
		return nil, err
	}
	var st syscall.Stat_t
	if syscall.Fstat(int(p.files.Fd()), &st) != nil {
		return nil, accountUnavailable
	}
	aad := syncJSON([]any{p.slot, name, generation, p.binding.Dev, p.binding.Inode, uint64(st.Dev), st.Ino})
	if !seal {
		if len(data) < 12 {
			return nil, accountUnavailable
		}
		return box.Open(nil, data[:12], data[12:], aad)
	}
	nonce := make([]byte, 12)
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	return box.Seal(nonce, nonce, data, aad), nil
}

func (p *syncAccount) snapshot() ([]byte, error) {
	p.credentials = map[string]*credentialAdapter{}
	for _, ns := range []string{"sign-ins", "ssh-keys", "secrets"} {
		sel := p.t.selection
		if sel == syncStatusSelection && ns == "sign-ins" && p.t.statusGrant == nil {
			continue
		}
		if sel == "" || sel == "-" || sel == syncStatusSelection || sel == ns || sel == "!"+ns || sel == "*secrets" || (ns == "sign-ins" && sel == "*public") {
			p.syncRegister(ns)
		}
	}
	// GET status reports the last durable checkpoint.
	if p.t.selection != syncStatusSelection {
		if err := p.resume(); err != nil {
			return nil, err
		}
	}
	b := p.binding
	var err error
	p.before, err = syncRead(p.t.dir, p.slot)
	if err != nil {
		return nil, err
	}
	if p.before != nil {
		raw, err := p.protect(p.slot, p.before, false)
		// Legacy checkpoints carry no plaintext generation. Keep the old
		// ciphertext as the transaction precondition until a successful round
		// commits the complete checkpoint under the new generation.
		for g := p.gen; err != nil && g > 1 && p.current(); g-- {
			raw, err = p.protectAt(p.slot, p.before, false, g-1)
		}
		defer clear(raw)
		if err != nil || json.Unmarshal(raw, &p.state) != nil || p.state.Seen == nil || p.state.Document == nil {
			return nil, accountUnavailable
		}
	} else {
		p.state = syncCheckpoint{Seen: map[string]syncMark{}, Spaces: map[string]*syncCursor{}, Document: syncMap{"engine": syncMap{"deviceId": b.Device, "incarnation": b.Incarnation, "firstSync": syncMap{}}}}
		if err = p.importEngine(); err != nil {
			return nil, err
		}
	}
	p.flags, err = syncRead(p.t.dir, "kinds.json")
	if err != nil {
		return nil, err
	}
	flags := map[string]bool{}
	if p.flags != nil && json.Unmarshal(p.flags, &flags) != nil {
		return nil, accountUnavailable
	}
	if p.t.selection == "tasks" && flags["tasks"] {
		p.task.base = p.taskSnapshot()
	}
	doc := p.state.Document
	doc["account"] = b.Account
	doc["adapters"] = p.adapters
	doc["lease"] = syncMap{"active": true, "allowed": b.Allowed, "secrets": b.Secrets, "epoch": b.Epoch, "device": b.Device, "account": b.Account, "credential": b.Account, "incarnation": b.Incarnation, "generation": p.gen, "keyspace": b.Keyspace}
	doc["kinds"] = flags
	for _, key := range []string{"local", "remote", "retired", "tombstones", "digests", "replicas", "omitted", "failed", "held", "unread"} {
		doc[key] = syncMap{}
	}
	if p.state.Spaces == nil {
		p.state.Spaces = map[string]*syncCursor{"snippets": {p.state.Version, p.state.Seen}}
	}
	for _, name := range strings.Fields("snippets " + syncSpaces) {
		if !p.adapters[name] || !p.permitted(name) {
			continue
		}
		selection := p.t.selection
		export := selection == "*public" || selection == "*secrets"
		retire := selection == "!"+name
		if selection != "" && !export && !retire && selection != name {
			continue
		}
		enabled, explicit := flags[name]
		if !explicit {
			enabled = name != "ssh-keys"
		}
		if !enabled && !export && !retire {
			continue
		}
		cursor := p.state.Spaces[name]
		importing := cursor == nil && p.state.WebEngine != ""
		if cursor == nil {
			cursor = &syncCursor{}
		}
		batch := &syncBatch{syncAccount: p, name: name, cursor: cursor}
		var legacy *webNamespace
		if importing {
			legacy, err = batch.importNamespace()
			if err != nil {
				if selection != "" || credentialSpace(name) || !p.t.current() {
					return nil, err
				}
				doc["failed"].(syncMap)[name] = "local"
				continue
			}
		}
		if export {
			// Export reads the account snapshot, never machine-local files.
			if selection == "*public" && (name == "ssh-keys" || name == "secrets") {
				continue
			}
			if err = batch.pull(doc); err != nil {
				return nil, err
			}
			continue
		}
		if name == "snippets" {
			if err = batch.snippets(); err != nil {
				return nil, err
			}
		} else {
			if !p.current() {
				return nil, accountUnavailable
			}
			var replicas []string
			batch.local, replicas, err = p.storageList(name)
			if err != nil || batch.local == nil || !p.current() {
				if selection != "" || credentialSpace(name) || !p.t.current() {
					return nil, accountUnavailable
				}
				// One unreadable file must not hold up the other spaces. This
				// one takes no part in the round, so nothing in it can look
				// deleted.
				doc["failed"].(syncMap)[name] = "local"
				continue
			}
			markers := map[string]bool{}
			for _, key := range replicas {
				markers[key] = true
			}
			doc["replicas"].(syncMap)[name] = markers
			batch.replicas = markers
			if name == "sign-ins" {
				doc["logins"], err = p.credentialMissing(p.lease.ctx)
				if err != nil {
					return nil, err
				}
			}
		}
		if err = batch.pull(doc); err != nil {
			reason := map[error]string{syncRefused: "account", syncNewer: "newer"}[err]
			if reason == "" || selection != "" || credentialSpace(name) || !p.t.current() {
				return nil, err
			}
			// As above. The refused data stays in the account, and pull has
			// moved neither the cursor nor the document.
			delete(doc["replicas"].(syncMap), name)
			doc["failed"].(syncMap)[name] = reason
			continue
		}
		held, unread, err := p.storage.SyncHold(p.lease.ctx, name, batch.remote)
		if err != nil || !p.current() {
			if selection != "" || credentialSpace(name) || !p.current() {
				return nil, accountUnavailable
			}
			// A file changed since it was listed. As above, and nothing that
			// was read for this space stays.
			for _, part := range []string{"replicas", "remote", "digests", "retired", "tombstones"} {
				delete(doc[part].(syncMap), name)
			}
			doc["failed"].(syncMap)[name] = "local"
			continue
		}
		doc["held"].(syncMap)[name], doc["unread"].(syncMap)[name] = held, unread
		if legacy != nil {
			legacy.restoreBase(batch, doc)
		}
		p.state.Spaces[name] = cursor
		doc["local"].(syncMap)[name] = batch.local
		if name == "sign-ins" {
			markers := doc["replicas"].(syncMap)[name].(map[string]bool)
			for key := range batch.remote {
				if !strings.HasSuffix(key, "/"+p.binding.Device) {
					markers[key] = true
				}
			}
		}
		p.batches = append(p.batches, batch)
	}
	return syncJSON(doc), nil
}

func (p *syncAccount) permitted(name string) bool {
	if name == "tasks" {
		return p.task.base.revision != "" && p.t.selection == "tasks"
	}
	return p.binding.Secrets || (name != "secrets" && name != "ssh-keys")
}

func (p *syncBatch) snippets() error {
	names, err := p.files.Readdirnames(-1)
	if err != nil || len(names) > 10000 {
		return accountUnavailable
	}
	p.local = syncListing{}
	size := 0
	for _, name := range names {
		if !strings.HasSuffix(strings.ToLower(name), ".md") {
			continue
		}
		key := "global/" + name
		if !syncSnippet.MatchString(key) {
			return accountUnavailable
		}
		body, err := syncRead(p.files, name)
		size += len(body)
		if err != nil || body == nil || len(body) > 5000000 || size > 8<<20 || !utf8.Valid(body) {
			return accountUnavailable
		}
		p.local[key] = &syncItem{body, syncFileType, syncMap{}}
	}
	return nil
}

func (p *syncAccount) commit(data []byte) error {
	var change struct {
		Local, Remote map[string]syncListing
		Retired       map[string]bool
		Kinds         map[string]bool
	}
	if json.Unmarshal(data, &change) != nil || change.Kinds == nil {
		return accountUnavailable
	}
	var doc syncMap
	if json.Unmarshal(data, &doc) != nil {
		return accountUnavailable
	}
	for _, key := range []string{"lease", "local", "remote", "retired", "tombstones", "digests", "kinds", "adapters", "replicas", "logins", "omitted", "failed", "held", "unread"} {
		delete(doc, key)
	}
	delete(doc, "skillClocks")
	p.state.Document = doc
	if p.t.selection == "tasks" {
		return p.saveTasks(data)
	}
	var writes []syncWriteOp
	flags := syncJSON(change.Kinds)
	if !bytes.Equal(flags, p.flags) {
		writes = append(writes, syncWriteOp{Name: "kinds.json", Before: p.flags, After: flags})
	}
	for _, batch := range p.batches {
		name := batch.name
		if name == "tasks" {
			return accountUnavailable
		}
		var authority []byte
		if credentialSpace(name) {
			if !p.credentialLive(name) {
				return accountUnavailable
			}
			authority = p.credentials[name].stamp()
		}
		local, remote := change.Local[name], change.Remote[name]
		if local == nil || remote == nil {
			return accountUnavailable
		}
		if name == "extensions" && !change.Retired[name] {
			// A fresh profile can receive the account snapshot. An empty
			// local projection can never authorize an outbound deletion.
			if len(batch.local) == 0 {
				for key, item := range batch.remote {
					if item != nil && remote[key] == nil {
						return accountUnavailable
					}
				}
			}
			current, _, err := extensionList(p.lease.ctx, p)
			if err != nil || !bytes.Equal(syncJSON(current), syncJSON(batch.local)) {
				return syncChanged
			}
		}
		if name != "snippets" {
			for key, item := range local {
				if !batch.validItem(key, item) {
					return accountUnavailable
				}
			}
			if !bytes.Equal(syncJSON(batch.local), syncJSON(local)) {
				writes = append(writes, syncWriteOp{Name: "apply:" + name, Before: syncJSON(batch.local), After: syncJSON(local), Authority: authority})
			}
		} else {
			for key, item := range local {
				if !syncSnippet.MatchString(key) {
					return accountUnavailable
				}
				var before, after []byte
				if old := batch.local[key]; old != nil {
					before = old.Body
				}
				if item != nil {
					after = item.Body
					if len(after) == 0 || len(after) > 5000000 || !utf8.Valid(after) {
						return accountUnavailable
					}
				}
				if !bytes.Equal(before, after) {
					writes = append(writes, syncWriteOp{Name: key, Before: before, After: after})
				}
			}
		}
		// The manifest keeps all older rows readable. Refresh only settled
		// live items, never a conflicting, deferred or replica-only copy.
		remaining := 200
		for key := range batch.reencrypt {
			if remaining == 0 || batch.replicas[key] || local[key] == nil ||
				!bytes.Equal(syncJSON(local[key]), syncJSON(remote[key])) {
				delete(batch.reencrypt, key)
				continue
			}
			remaining--
		}
		request, err := batch.push(remote, change.Retired[name])
		if err != nil {
			return err
		}
		if request != nil {
			writes = append([]syncWriteOp{{Name: "commit:" + name, After: request, Authority: authority}}, writes...)
		}
	}
	sealed, err := p.protect(p.slot, syncJSON(p.state), true)
	if err != nil {
		return err
	}
	writes = append(writes, syncWriteOp{Name: p.slot, Before: p.before, After: sealed})
	journal, err := p.protect("pending", syncJSON(writes), true)
	if err != nil || len(journal) > 64<<20 || !p.t.current() {
		return accountUnavailable
	}
	if err = syncWrite(p.t.dir, p.slot+".pending", nil, journal); err != nil {
		return err
	}
	return p.resume()
}

func (p *syncAccount) resume() error {
	name := p.slot + ".pending"
	journal, err := syncRead(p.t.dir, name)
	if err != nil || journal == nil {
		return err
	}
	raw, err := p.protect("pending", journal, false)
	generation := p.gen
	for err != nil && generation > 1 && p.current() {
		generation--
		raw, err = p.protectAt("pending", journal, false, generation)
	}
	defer clear(raw)
	var writes []syncWriteOp
	if err != nil || json.Unmarshal(raw, &writes) != nil || len(writes) == 0 {
		return accountUnavailable
	}
	for _, op := range writes {
		ns, kind, ok := strings.Cut(op.Name, ":")
		if ok && (ns == "commit" || ns == "apply") {
			// Preflight the entire journal before sending or applying its
			// first operation. No past task confirmation can be replayed.
			if kind == "tasks" {
				return accountUnavailable
			}
			if credentialSpace(kind) && p.credentials[kind] == nil {
				p.syncRegister(kind)
			}
			if !p.adapters[kind] || !p.permitted(kind) {
				return accountUnavailable
			}
		}
		if !p.credentialReplay(op) {
			return accountUnavailable
		}
	}
	if generation != p.gen {
		if err = p.recoverPrevious(writes, generation); err != nil {
			if errors.Is(err, syncChanged) {
				// Reconcile from the durable baseline and current local data.
				return p.finish(name)
			}
			return err
		}
	}
	for _, op := range writes {
		if !p.credentialReplay(op) {
			return accountUnavailable
		}
		if !p.t.current() {
			return accountUnavailable
		}
		dir, file := p.t.dir, op.Name
		switch {
		case strings.HasPrefix(file, "apply:"):
			ns := strings.TrimPrefix(file, "apply:")
			var before, after syncListing
			if !p.adapters[ns] || !p.permitted(ns) || json.Unmarshal(op.Before, &before) != nil || json.Unmarshal(op.After, &after) != nil {
				return accountUnavailable
			}
			if ns == "ssh-keys" {
				a := p.credentials[ns]
				if a == nil {
					return accountUnavailable
				}
				a.ssh.replay = sshReplayID(journal)
				err = p.storageApply(ns, before, after)
				a.ssh.replay = ""
				// Confirm the complete imported revision under the same
				// authority before advancing the protected checkpoint.
				if err == nil {
					rows, _, readErr := a.list()
					if readErr != nil || !p.credentialReplay(op) {
						return accountUnavailable
					}
					for key, item := range after {
						if !signinSame(rows[key], item) {
							return syncChanged
						}
						delete(rows, key)
					}
					if len(rows) != 0 {
						return syncChanged
					}
				}
			} else {
				err = p.storageApply(ns, before, after)
			}
			if err != nil {
				return err
			}
			continue
		case strings.HasPrefix(file, "commit:") || file == "commit":
			if generation != p.gen {
				continue // Already confirmed against the authenticated snapshot.
			}
			ns := strings.TrimPrefix(file, "commit:")
			if file == "commit" {
				ns = "snippets"
			}
			if !p.adapters[ns] || !p.permitted(ns) {
				return accountUnavailable
			}
			var reply struct{ Version uint64 }
			err = p.send("PUT", "/"+ns, op.After, &reply)
			if !p.credentialReplay(op) {
				return accountUnavailable
			}
			var request syncCommitRequest
			if json.Unmarshal(op.After, &request) != nil {
				return accountUnavailable
			}
			if errors.Is(err, syncChanged) {
				// If a previous ACK was lost, verify the exact sealed objects
				// before applying any of the associated file changes.
				probe := syncBatch{syncAccount: p, name: ns, cursor: &syncCursor{}}
				if probe.pull(nil) != nil {
					return accountUnavailable
				}
				match, e := probe.confirms(request)
				if e != nil {
					return e
				}
				if !match {
					if e := p.finish(name); e != nil {
						return e
					}
					return syncChanged
				}
				continue
			}
			if err != nil {
				return err
			}
			if reply.Version != request.BaseVersion+1 {
				return accountUnavailable
			}
			continue
		case syncSnippet.MatchString(file):
			dir, file = p.files, strings.TrimPrefix(file, "global/")
		case file == p.slot || file == "kinds.json":
		default:
			return accountUnavailable
		}
		now, err := syncRead(dir, file)
		if err != nil {
			return err
		}
		if bytes.Equal(now, op.After) {
			continue
		}
		if !bytes.Equal(now, op.Before) || !p.t.current() {
			return syncChanged
		}
		if op.After == nil && dir == p.files {
			if err = plat.Unlinkat(int(dir.Fd()), file); err == nil {
				err = dir.Sync()
			}
		} else {
			err = syncWrite(dir, file, now, op.After)
		}
		if err != nil {
			return err
		}
	}
	return p.finish(name)
}
func (p *syncAccount) finish(name string) error {
	if !p.t.current() {
		return accountUnavailable
	}
	if err := plat.Unlinkat(int(p.t.dir.Fd()), name); err != nil {
		return err
	}
	return p.t.dir.Sync()
}
