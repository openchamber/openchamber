package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"unicode/utf8"

	"ocplace/plat"
)

// The Blood round owns selection, merge and deletion decisions. The adapter
// translates its logical keys to the same global layers as the config readers.
var configTrees = map[string][]string{
	"agents":   {"agents", "agent", "modes", "mode"},
	"commands": {"commands", "command"},
	"skills":   {"skills", "skill"},
	"plugins":  {"plugins", "plugin"},
}

func init() {
	for _, ns := range []string{"agents", "commands", "skills", "plugins", "opencode-config", "mcp"} {
		space := ns
		a := syncAdapter{
			List: func(ctx context.Context, p *syncAccount) (syncListing, []string, error) {
				c, err := openConfigSync(ctx, p, space)
				if err != nil {
					return nil, nil, err
				}
				defer c.dir.Close()
				if err = c.scan(); err != nil {
					return nil, nil, err
				}
				return c.items, nil, c.check()
			},
			Apply: func(ctx context.Context, p *syncAccount, before, after syncListing) error {
				c, err := openConfigSync(ctx, p, space)
				if err != nil {
					return err
				}
				defer c.dir.Close()
				return c.apply(before, after)
			},
		}
		if space == "skills" || space == "plugins" {
			a.Hold = func(ctx context.Context, p *syncAccount, remote syncListing) (syncMap, syncMap, error) {
				c, err := openConfigSync(ctx, p, space)
				if err != nil {
					return nil, nil, err
				}
				defer c.dir.Close()
				if err = c.scan(); err != nil {
					return nil, nil, err
				}
				held, unread := c.holds(remote)
				return held, unread, c.check()
			}
		}
		syncRegister(space, a)
	}
}

type configSync struct {
	ctx             context.Context
	p               *syncAccount
	ns, path        string
	dir             *os.File
	items           syncListing
	files           map[string]string
	doc             *configDocument
	switches        *configSwitches
	installed       *configInstalled
	options         map[string]bool
	budget, entries int
}

func openConfigSync(ctx context.Context, p *syncAccount, ns string) (*configSync, error) {
	if ctx.Err() != nil || !p.t.current() {
		return nil, accountUnavailable
	}
	path := p.source.SyncDirectory()
	if !filepath.IsAbs(path) || filepath.Clean(path) != path {
		return nil, accountUnavailable
	}
	fd, err := syscall.Open(path, syscall.O_DIRECTORY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	c := &configSync{ctx: ctx, p: p, ns: ns, path: path, dir: os.NewFile(uintptr(fd), path), items: syncListing{}, files: map[string]string{}, budget: 8 << 20, entries: 10000}
	if err = c.check(); err != nil {
		c.dir.Close()
		return nil, err
	}
	return c, nil
}

func (c *configSync) check() error {
	if c.ctx.Err() != nil || !c.p.t.current() || c.path != c.p.source.SyncDirectory() || !syncPrivate(c.dir, os.ModeDir|0700) {
		return accountUnavailable
	}
	a, err := c.dir.Stat()
	b, e := os.Lstat(c.path)
	if err != nil || e != nil || !os.SameFile(a, b) {
		return accountUnavailable
	}
	return nil
}

func configRead(dir *os.File, name string) ([]byte, os.FileMode, error) {
	return configReadFile(dir, name, 0022)
}

func configReadFile(dir *os.File, name string, refused os.FileMode) ([]byte, os.FileMode, error) {
	f, err := syncOpenAt(dir, name, syscall.O_RDONLY)
	if errors.Is(err, syscall.ENOENT) {
		return nil, 0, nil
	}
	if err != nil {
		return nil, 0, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Mode()&refused != 0 || st.Size() > 5000000 {
		return nil, 0, accountUnavailable
	}
	stat := st.Sys().(*syscall.Stat_t)
	if stat.Nlink != 1 || stat.Uid != uint32(os.Geteuid()) {
		return nil, 0, accountUnavailable
	}
	body, err := io.ReadAll(io.LimitReader(f, 5000001))
	now, e := f.Stat()
	if err != nil || e != nil || int64(len(body)) != st.Size() || plat.Changed(stat) != plat.Changed(now.Sys().(*syscall.Stat_t)) {
		return nil, 0, syncChanged
	}
	return body, st.Mode().Perm(), nil
}

func (c *configSync) child(parent *os.File, name string, create bool) (*os.File, error) {
	f, err := syncOpenAt(parent, name, syscall.O_DIRECTORY)
	if create && errors.Is(err, syscall.ENOENT) {
		if c.check() != nil {
			return nil, accountUnavailable
		}
		if err = plat.Mkdirat(int(parent.Fd()), name, 0700); err != nil {
			return nil, err
		}
		if parent.Sync() != nil || c.check() != nil {
			return nil, accountUnavailable
		}
		f, err = syncOpenAt(parent, name, syscall.O_DIRECTORY)
	}
	if err != nil {
		return nil, err
	}
	st, e := f.Stat()
	if e != nil || st.Mode()&0022 != 0 || st.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		f.Close()
		return nil, accountUnavailable
	}
	return f, nil
}

var configBadPart = regexp.MustCompile(`(?i)^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|[\\/\x00:<>"|?*]|[. ]$`)
var configSkill = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$`)
var configPlugin = regexp.MustCompile(`^[^/]+[.](?:js|ts|mjs|cjs)$`)

func configPart(s string) bool {
	return s != "" && len(s) <= 255 && utf8.ValidString(s) && s[0] != '.' && !strings.Contains(s, ".tmp-") && !configBadPart.MatchString(s)
}

func (c *configSync) key(path string) string {
	if len(path) > 4096 {
		return ""
	}
	k := strings.ReplaceAll(path, "%", "%25")
	if strings.HasPrefix(k, "$") {
		k = "%24" + k[1:]
	}
	switch c.ns {
	case "agents", "commands":
		if strings.HasSuffix(path, ".md") {
			return "global/" + strings.ReplaceAll(path, "%", "%25")
		}
	case "skills":
		name, _, ok := strings.Cut(path, "/")
		if ok && configSkill.MatchString(name) {
			return k
		}
	case "plugins":
		if configPlugin.MatchString(path) && !strings.Contains(path, "..") {
			return k
		}
	}
	return ""
}

func (c *configSync) walk(dir *os.File, base, prefix string, depth int) error {
	if depth > 64 || c.check() != nil {
		return accountUnavailable
	}
	names, err := dir.Readdirnames(c.entries + 1)
	if err != nil && err != io.EOF {
		return err
	}
	c.entries -= len(names)
	if c.entries < 0 {
		return accountUnavailable
	}
	for _, name := range names {
		if !configPart(name) || depth == 0 && c.installed != nil && c.installed.protected[name] {
			continue
		}
		path := prefix + name
		child, e := c.child(dir, name, false)
		if e == nil {
			err = c.walk(child, base, path+"/", depth+1)
			child.Close()
			if err != nil {
				return err
			}
			continue
		}
		if !errors.Is(e, syscall.ENOTDIR) {
			return e
		}
		key := c.key(path)
		if key == "" {
			// A symlink in place of a subtree must not turn its former
			// contents into deletions, even if its name lacks a file suffix.
			f, err := syncOpenAt(dir, name, syscall.O_RDONLY)
			if err != nil {
				return err
			}
			st, err := f.Stat()
			f.Close()
			if err != nil || !st.Mode().IsRegular() {
				return accountUnavailable
			}
			continue
		}
		body, mode, e := configRead(dir, name)
		c.budget -= len(body)
		if e != nil || body == nil || c.budget < 0 || len(key) > 1024 || c.items[key] != nil {
			return accountUnavailable
		}
		meta := syncMap{}
		if mode&0111 != 0 {
			meta["executable"] = true
		}
		c.items[key] = &syncItem{body, syncFileType, meta}
		c.files[key] = base + "/" + path
	}
	return nil
}

func (c *configSync) scan() error {
	if c.ns == "plugins" {
		var err error
		if c.switches, err = configSwitchRead(c.p.t.profile); err != nil {
			return err
		}
		if item := c.switches.item(); item != nil {
			c.items[configSwitchKey] = item
		}
	}
	if c.ns == "skills" {
		if err := c.readInstalled(); err != nil {
			return err
		}
	}
	for _, name := range configTrees[c.ns] {
		d, err := c.child(c.dir, name, false)
		if errors.Is(err, syscall.ENOENT) {
			continue
		}
		if err != nil {
			return err
		}
		err = c.walk(d, name, "", 0)
		d.Close()
		if err != nil {
			return err
		}
	}
	if c.ns == "mcp" || c.ns == "opencode-config" || c.ns == "plugins" {
		return c.readDocument()
	}
	return c.check()
}

func (c *configSync) target(key string, item *syncItem) (string, error) {
	if item != nil && (item.ContentType != syncFileType || len(item.Body) > 5000000 || item.Meta == nil ||
		len(item.Meta) > 0 && (len(item.Meta) != 1 || item.Meta["executable"] != true)) {
		return "", os.ErrInvalid
	}
	if path := c.files[key]; path != "" {
		return path, nil
	}
	path := key
	if c.ns == "agents" || c.ns == "commands" {
		path = strings.TrimPrefix(path, "global/")
	} else if strings.HasPrefix(path, "%24") {
		path = "$" + path[3:]
	}
	path = strings.ReplaceAll(path, "%25", "%")
	if key == "" || key != c.key(path) || strings.Count(path, "/") > 64 {
		return "", os.ErrInvalid
	}
	for _, part := range strings.Split(path, "/") {
		if !configPart(part) {
			return "", os.ErrInvalid
		}
	}
	return configTrees[c.ns][0] + "/" + path, nil
}

// Invoke from syncBatch.validItem before a remote operation can enter the
// persistent journal. Apply repeats the checks with the live local document.
func configSyncValid(ns, key string, item *syncItem) bool {
	c := configSync{ns: ns}
	if ns == "opencode-config" || ns == "mcp" || ns == "plugins" && strings.HasPrefix(key, "ref/") {
		c.doc = &configDocument{value: syncMap{}}
		return c.edit(key, item) == nil
	}
	if ns == "plugins" && key == configSwitchKey {
		_, ok := configSwitchParse(item)
		return item == nil || ok
	}
	if configTrees[ns] == nil {
		return true
	}
	if ns == "skills" && !strings.Contains(key, "/") {
		return configInstalledValid(key, item)
	}
	_, err := c.target(key, item)
	return err == nil
}

func (c *configSync) apply(before, after syncListing) error {
	if err := c.scan(); err != nil {
		return err
	}
	keys := make([]string, 0, len(after))
	for key, item := range after {
		if reflect.DeepEqual(c.items[key], item) {
			continue
		}
		if !reflect.DeepEqual(before[key], c.items[key]) {
			// Two spaces write the plugin lists of one file. Neither may stop
			// on what the other has just written.
			if c.ns == "plugins" && strings.HasPrefix(key, "ref/") && reflect.DeepEqual(before[key], item) {
				continue
			}
			if c.ns != "opencode-config" || !configSamePlugins(before[key], c.items[key]) {
				return syncChanged
			}
		}
		keys = append(keys, key)
	}
	sort.Strings(keys)
	files := map[string]string{}
	for _, key := range keys {
		if c.installed != nil && !strings.Contains(key, "/") {
			// Only a removal is ever planned. See holds.
			if after[key] != nil {
				return os.ErrInvalid
			}
			if err := c.removeInstalled(key); err != nil {
				return err
			}
			continue
		}
		if c.doc != nil && (c.ns != "plugins" || strings.HasPrefix(key, "ref/")) {
			if c.options[key] {
				// The options came after the round looked. They stay.
				continue
			}
			if err := c.edit(key, after[key]); err != nil {
				return err
			}
			continue
		}
		if c.switches != nil && key == configSwitchKey {
			continue
		}
		path, err := c.target(key, after[key])
		if err != nil {
			return err
		}
		files[key] = path
	}
	if c.doc != nil {
		if err := c.saveDocument(); err != nil {
			return err
		}
	}
	for _, key := range keys {
		if path := files[key]; path != "" {
			if err := c.store(c.dir, path, c.items[key], after[key]); err != nil {
				return err
			}
		} else if c.switches != nil && key == configSwitchKey {
			if err := c.saveSwitches(after[key]); err != nil {
				return err
			}
		}
	}
	return c.check()
}

func (c *configSync) store(root *os.File, path string, old, next *syncItem) error {
	if err := c.check(); err != nil {
		return err
	}
	refused := os.FileMode(0022)
	if root == c.p.t.profile {
		// Nobody else can enter the profile. Web leaves its files to the umask.
		refused = 0
	}
	parts := strings.Split(path, "/")
	d := root
	for _, part := range parts[:len(parts)-1] {
		child, err := c.child(d, part, old == nil)
		if err != nil {
			return err
		}
		defer child.Close()
		d = child
	}
	name := parts[len(parts)-1]
	fd := int(d.Fd())
	before, mode, err := configReadFile(d, name, refused)
	if err != nil || (before == nil) != (old == nil) || old != nil && (!bytes.Equal(before, old.Body) || (mode&0111 != 0) != (old.Meta["executable"] == true)) {
		return syncChanged
	}
	var tmp string
	if next != nil {
		var id [16]byte
		if _, err = rand.Read(id[:]); err != nil {
			return err
		}
		tmp = ".sync-" + hex.EncodeToString(id[:])
		f, e := syncOpenAt(d, tmp, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL)
		if e != nil {
			return e
		}
		defer plat.Unlinkat(fd, tmp)
		outMode := mode & 0666
		if old == nil {
			outMode = 0600
		}
		if next.Meta["executable"] == true {
			outMode |= 0100
		}
		_, err = f.Write(next.Body)
		if err == nil {
			err = f.Chmod(outMode)
		}
		if err == nil {
			err = f.Sync()
		}
		closeErr := f.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
	}
	current, m, e := configReadFile(d, name, refused)
	if e != nil || m != mode || (current == nil) != (before == nil) || !bytes.Equal(before, current) || c.check() != nil {
		return syncChanged
	}
	// A directory may have been replaced while staging the body. Re-open
	// from the pinned root before committing through a descendant descriptor.
	parent := root
	for _, part := range parts[:len(parts)-1] {
		child, err := c.child(parent, part, false)
		if err != nil {
			return err
		}
		defer child.Close()
		parent = child
	}
	a, err := parent.Stat()
	b, e := d.Stat()
	if err != nil || e != nil || !os.SameFile(a, b) || c.check() != nil {
		return syncChanged
	}
	if next == nil {
		err = plat.Unlinkat(fd, name)
	} else {
		err = plat.Renameat(fd, tmp, fd, name)
	}
	if err != nil {
		return err
	}
	if err = d.Sync(); err != nil {
		return err
	}
	return c.check()
}
