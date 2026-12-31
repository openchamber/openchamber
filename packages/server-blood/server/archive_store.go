package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"unicode/utf16"

	"ocplace/plat"
)

var archiveID = regexp.MustCompile(`^[a-f0-9]{12}$`)
var archiveSession = regexp.MustCompile(`^ses_[A-Za-z0-9]{1,64}$`)
var archiveInvalid = errors.New("invalid archive")

type archiveEntry struct {
	Version int      `json:"version"`
	ID      string   `json:"spaceId"`
	Name    string   `json:"name"`
	Project *string  `json:"projectDirectory"`
	At      int64    `json:"archivedAt"`
	Chats   []string `json:"chats"`
}

func archiveDir(parent *os.File, name string, create bool) (*os.File, error) {
	d := int(parent.Fd())
	if create {
		if err := plat.Mkdirat(d, name, 0700); err == nil {
			if err = plat.Sync(int(parent.Fd())); err != nil {
				return nil, err
			}
		} else if err != syscall.EEXIST {
			return nil, err
		}
	}
	fd, err := plat.Openat(d, name, plat.Directory|syscall.O_RDONLY|plat.Safe, 0)
	if err != nil {
		return nil, err
	}
	if !plat.Private(fd, true) {
		plat.Close(fd)
		return nil, archiveInvalid
	}
	return os.NewFile(uintptr(fd), name), nil
}

func archiveRoot(profile *os.File, create bool) (*os.File, error) {
	spaces, err := archiveDir(profile, "spaces", create)
	if err != nil {
		return nil, err
	}
	defer spaces.Close()
	return archiveDir(spaces, "archive", create)
}

func archiveRead(root *os.File, id string) (archiveEntry, error) {
	var e archiveEntry
	fd, err := plat.Openat(int(root.Fd()), id+".json", syscall.O_RDONLY|plat.Safe, 0)
	if err != nil {
		return e, err
	}
	f := os.NewFile(uintptr(fd), id)
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !plat.Private(fd, false) || st.Size() > 1<<20 {
		return e, archiveInvalid
	}
	b, err := io.ReadAll(io.LimitReader(f, 1<<20+1))
	if err != nil || int64(len(b)) != st.Size() || json.Unmarshal(b, &e) != nil || e.ID != id || e.Version != 1 || e.At < 0 || len(utf16.Encode([]rune(e.Name))) > 200 || e.Chats == nil {
		return e, archiveInvalid
	}
	for _, chat := range e.Chats {
		if !archiveSession.MatchString(chat) {
			return e, archiveInvalid
		}
	}
	return e, nil
}

func archiveWrite(root *os.File, e archiveEntry) error {
	fd := int(root.Fd())
	if len(e.Chats) == 0 {
		if err := plat.Unlinkat(fd, e.ID+".json"); err != nil && err != syscall.ENOENT {
			return err
		}
		return plat.Sync(int(root.Fd()))
	}
	f, err := plat.Temp(root, ".entry-")
	if err != nil {
		return err
	}
	defer plat.Unlinkat(fd, f.Name())
	err = json.NewEncoder(f).Encode(e)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = plat.Renameat(fd, f.Name(), fd, e.ID+".json"); err != nil {
		return err
	}
	return plat.Sync(int(root.Fd()))
}

// Reads use a separate profile pin: disabling Spaces must not unlock an archive.
func archiveLookup(c placeCall) (any, error) {
	rows := []map[string]any{}
	list := c.Op == "archives"
	if !list {
		path, err := url.PathUnescape(c.Mode)
		if err != nil {
			return nil, err
		}
		parts := strings.Split(path, "/")
		index := 4
		if len(parts) > 2 && strings.EqualFold(parts[2], "session") {
			if len(parts) == 4 && c.Reply == "delete" {
				return false, nil
			}
			index = 3
		}
		if len(parts) <= index || !archiveSession.MatchString(parts[index]) {
			return false, nil
		}
		c.ID = parts[index]
	}
	empty := func() any {
		if list {
			return map[string]any{"archives": rows}
		}
		return false
	}
	fd, err := plat.OpenDir(c.Path)
	if err != nil {
		return nil, err
	}
	profile := os.NewFile(uintptr(fd), "profile")
	defer profile.Close()
	if !plat.CheckDir(fd, c.Dev, c.Inode) || !plat.Private(fd, true) {
		return nil, archiveInvalid
	}
	root, err := archiveRoot(profile, false)
	if err == syscall.ENOENT {
		return empty(), nil
	}
	if err != nil {
		return nil, err
	}
	defer root.Close()
	names, err := root.Readdirnames(-1)
	if err != nil {
		return nil, err
	}
	sort.Strings(names)
	for _, name := range names {
		id, ok := strings.CutSuffix(name, ".json")
		if !ok || !archiveID.MatchString(id) {
			continue
		}
		e, err := archiveRead(root, id)
		if err != nil {
			return nil, err
		}
		if !list {
			for _, chat := range e.Chats {
				if c.ID == chat {
					return true, nil
				}
			}
			continue
		}
		rows = append(rows, map[string]any{"spaceId": id, "name": e.Name, "projectDirectory": e.Project, "archivedAt": e.At, "directory": filepath.Join(c.Path, "spaces", "archive", id)})
	}
	return empty(), nil
}
