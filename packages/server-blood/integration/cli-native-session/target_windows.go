package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

func stdoutTTY() bool {
	var mode uint32
	return windows.GetConsoleMode(windows.Handle(os.Stdout.Fd()), &mode) == nil
}

var tcpTable = windows.NewLazySystemDLL("iphlpapi.dll").NewProc("GetExtendedTcpTable")

// TCP_TABLE_OWNER_PID_ALL returns MIB_TCPROW_OWNER_PID rows. Check both
// endpoints before the shared client writes any authorization headers.
func tcpOwner(port, remote int) int {
	var size uint32
	var table []byte
	for attempts := 0; attempts < 8; attempts++ {
		rc, _, _ := tcpTable.Call(uintptr(unsafe.Pointer(unsafe.SliceData(table))), uintptr(unsafe.Pointer(&size)), 0, windows.AF_INET, 5, 0)
		if rc == 0 && len(table) >= 4 {
			count := binary.LittleEndian.Uint32(table)
			for row := table[4:]; count > 0 && len(row) >= 24; row, count = row[24:], count-1 {
				if int(binary.BigEndian.Uint16(row[8:])) != port {
					continue
				}
				state := binary.LittleEndian.Uint32(row)
				if remote == 0 && state == 2 || remote != 0 && state == 5 &&
					binary.LittleEndian.Uint32(row[12:]) == 0x0100007f && int(binary.BigEndian.Uint16(row[16:])) == remote {
					return int(binary.LittleEndian.Uint32(row[20:]))
				}
			}
			if remote == 0 {
				return tcpOwner6(port)
			}
			return 0
		}
		if rc != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || size < 4 || size > 64<<20 {
			return 0
		}
		table = make([]byte, size)
	}
	return 0
}

func tcpOwner6(port int) int {
	var size uint32
	var table []byte
	for attempts := 0; attempts < 4; attempts++ {
		rc, _, _ := tcpTable.Call(uintptr(unsafe.Pointer(unsafe.SliceData(table))), uintptr(unsafe.Pointer(&size)), 0, windows.AF_INET6, 5, 0)
		if rc == 0 && len(table) >= 4 {
			count := binary.LittleEndian.Uint32(table)
			for row := table[4:]; count > 0 && len(row) >= 56; row, count = row[56:], count-1 {
				if int(binary.BigEndian.Uint16(row[20:])) != port {
					continue
				}
				if binary.LittleEndian.Uint32(row[48:]) == 2 {
					return int(binary.LittleEndian.Uint32(row[52:]))
				}
			}
			return 0
		}
		if rc != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || size < 4 || size > 64<<20 {
			return 0
		}
		table = make([]byte, size)
	}
	return 0
}

func (o owner) accepted(_ context.Context, clientPort int) bool {
	return tcpOwner(o.Port, clientPort) == o.PID
}

func childOf(pid, parent int) bool {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(snap)
	var p windows.ProcessEntry32
	p.Size = uint32(unsafe.Sizeof(p))
	for err = windows.Process32First(snap, &p); err == nil; err = windows.Process32Next(snap, &p) {
		if int(p.ProcessID) == pid {
			return int(p.ParentProcessID) == parent
		}
	}
	return false
}

// Start time identifies the process even after its package folder is renamed
// or replaced by an update.
func processStart(h windows.Handle) (int64, error) {
	var start, exit, kernel, user windows.Filetime
	if windows.GetProcessTimes(h, &start, &exit, &kernel, &user) != nil {
		return 0, changed
	}
	return start.Nanoseconds(), nil
}

type installation struct {
	root, profile, state string
}

// npm's bin is a junction to the selected optional dependency, and EvalSymlinks of Go leaves junctions alone.
func realExecutable() (string, error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	f, err := os.Open(self)
	if err != nil {
		return "", err
	}
	defer f.Close()
	name := make([]uint16, windows.MAX_LONG_PATH)
	n, err := windows.GetFinalPathNameByHandle(windows.Handle(f.Fd()), &name[0], uint32(len(name)), 0)
	if err != nil {
		return "", err
	}
	real := windows.UTF16ToString(name[:n])
	if unc, ok := strings.CutPrefix(real, `\\?\UNC\`); ok {
		return `\\` + unc, nil
	}
	return strings.TrimPrefix(real, `\\?\`), nil
}

func locate() (installation, error) {
	var i installation
	self, err := realExecutable()
	if err != nil {
		return i, err
	}
	i.root = filepath.Dir(filepath.Dir(self))
	i.profile = first(os.Getenv("OPENCHAMBER_DATA_DIR"), filepath.Join(os.Getenv("USERPROFILE"), ".config", "openchamber"))
	i.profile, err = filepath.Abs(i.profile)
	if err != nil {
		return i, err
	}
	data, err := os.UserCacheDir()
	if err != nil || !filepath.IsAbs(data) {
		return i, errors.New("Expected an absolute local application data directory.")
	}
	dir := filepath.Join(data, "OpenChamber", "cli")
	if err = os.MkdirAll(dir, 0700); err != nil {
		return i, err
	}
	i.state = filepath.Join(dir, fmt.Sprintf("%x", sha256.Sum256([]byte(strings.ToLower(i.profile)))))
	return i, nil
}

func (i installation) launcher() string {
	return filepath.Join(i.root, "bin", "openchamber-server.exe")
}
func (i installation) server() string { return filepath.Join(i.root, "libexec", "server.exe") }
func (i installation) log(port int) string {
	return filepath.Join(i.profile, "logs", fmt.Sprintf("openchamber-%d.log", port))
}

func (i installation) lock() (*os.File, error) {
	f, err := os.OpenFile(i.state+".lock", os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	err = windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &windows.Overlapped{})
	if err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}

// The commands of this package read only this locator. The launch settings live in an
// unnamed pagefile mapping held by the existing job owner until its process exits.
// web_record_windows.go writes the copy the packages/web command reads.
type locator struct {
	Parent, PID, Port     int
	Started, ChildStarted int64
	Section               windows.Handle
	Identity              string
	Protected             bool
	LaunchMode            string
	Host                  string
	Created               int64
}

type liveLocator struct {
	locator
	handle windows.Handle
	legacy *legacyRecord
}

func (l *liveLocator) Close() {
	if l.handle != 0 {
		windows.CloseHandle(l.handle)
		l.handle = 0
	}
}

type launch struct {
	Directory, Profile, Identity string
	Password, File               string
	Token                        string `json:"-"`
	Port                         int
	Host                         string
	ApiOnly                      bool
	Foreground                   bool `json:"-"`
	Settings                     map[string]string
}

const sectionSize = 512 << 10

func (s *launch) section() (windows.Handle, error) {
	s.Identity = rand.Text()
	saved := *s
	if saved.File != "" {
		saved.Password = ""
	}
	raw, err := json.Marshal(saved)
	if err != nil || len(raw) >= sectionSize {
		return 0, errors.New("Local launch settings too large.")
	}
	h, err := windows.CreateFileMapping(windows.InvalidHandle, nil, windows.PAGE_READWRITE, 0, sectionSize, nil)
	if err != nil {
		return 0, err
	}
	view, err := windows.MapViewOfFile(h, windows.FILE_MAP_WRITE, 0, 0, sectionSize)
	if err != nil {
		windows.CloseHandle(h)
		return 0, err
	}
	proc := windows.CurrentProcess()
	err = windows.WriteProcessMemory(proc, view, &raw[0], uintptr(len(raw)), nil)
	windows.UnmapViewOfFile(view)
	if err != nil {
		windows.CloseHandle(h)
		return 0, err
	}
	var read windows.Handle
	err = windows.DuplicateHandle(proc, h, proc, &read, windows.FILE_MAP_READ, true, 0)
	windows.CloseHandle(h)
	return read, err
}

func (l locator) recover(parent windows.Handle, profile string) (launch, error) {
	var s launch
	var section windows.Handle
	err := windows.DuplicateHandle(parent, l.Section, windows.CurrentProcess(), &section, windows.FILE_MAP_READ, false, 0)
	if err != nil {
		if errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return s, err
		}
		return s, changed
	}
	defer windows.CloseHandle(section)
	view, err := windows.MapViewOfFile(section, windows.FILE_MAP_READ, 0, 0, sectionSize)
	if err != nil {
		return s, changed
	}
	defer windows.UnmapViewOfFile(view)
	raw := make([]byte, sectionSize)
	if windows.ReadProcessMemory(windows.CurrentProcess(), view, &raw[0], sectionSize, nil) != nil ||
		json.Unmarshal([]byte(windows.ByteSliceToString(raw)), &s) != nil || s.Identity == "" || s.Identity != l.Identity ||
		s.Port != l.Port || !strings.EqualFold(s.Profile, profile) || (s.Password != "" || s.File != "") != l.Protected {
		return launch{}, changed
	}
	return s, nil
}

const query = windows.PROCESS_QUERY_LIMITED_INFORMATION | windows.SYNCHRONIZE

func (i installation) child(l locator) (int64, error) {
	if l.PID == 0 || !childOf(l.PID, l.Parent) {
		return 0, changed
	}
	h, err := windows.OpenProcess(query, false, uint32(l.PID))
	if err != nil {
		return 0, err
	}
	defer windows.CloseHandle(h)
	return processStart(h)
}

func (i installation) readState() ([]locator, error) {
	raw, err := os.ReadFile(i.state)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return nil, nil
	}
	var list []locator
	if strings.HasPrefix(trimmed, "[") {
		if json.Unmarshal(raw, &list) != nil {
			return nil, changed
		}
		return list, nil
	}
	var one locator
	if json.Unmarshal(raw, &one) != nil {
		return nil, changed
	}
	if one.Identity == "" {
		return nil, changed
	}
	return []locator{one}, nil
}

func (i installation) writeState(list []locator) error {
	if len(list) == 0 {
		if err := os.Remove(i.state); err != nil && !os.IsNotExist(err) {
			return err
		}
		return nil
	}
	var raw []byte
	var err error
	if len(list) == 1 {
		raw, err = json.Marshal(list[0])
	} else {
		raw, err = json.Marshal(list)
	}
	if err != nil {
		return err
	}
	if err = os.WriteFile(i.state+".new", raw, 0600); err != nil {
		return err
	}
	return os.Rename(i.state+".new", i.state)
}

func locatorsOf(live []liveLocator) []locator {
	out := make([]locator, 0, len(live))
	for _, entry := range live {
		out = append(out, entry.locator)
	}
	return out
}

func (i installation) check(l *locator) (windows.Handle, bool, error) {
	if l.Parent == 0 || l.PID == 0 || l.Port <= 0 {
		return 0, false, nil
	}
	h, err := windows.OpenProcess(query|windows.PROCESS_DUP_HANDLE|windows.PROCESS_TERMINATE, false, uint32(l.Parent))
	// A server started as administrator. It is listed, and stopping it says what is wrong.
	if errors.Is(err, windows.ERROR_ACCESS_DENIED) {
		h, err = windows.OpenProcess(query, false, uint32(l.Parent))
	}
	if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	start, err := processStart(h)
	if err != nil || start != l.Started {
		windows.CloseHandle(h)
		return 0, false, nil
	}
	if child, err := i.child(*l); err != nil || child != l.ChildStarted {
		// The server launcher outlives a crash and starts the server again under a new PID.
		// Until the new one listens, the record of the old one still leads to the launcher.
		next := *l
		if next.PID = tcpOwner(l.Port, 0); next.PID == 0 {
			return h, true, nil
		}
		if next.ChildStarted, err = i.child(next); err != nil || next.ChildStarted < l.Started {
			windows.CloseHandle(h)
			return 0, false, nil
		}
		*l = next
		return h, true, nil
	}
	if tcpOwner(l.Port, 0) != l.PID {
		windows.CloseHandle(h)
		return 0, false, changed
	}
	return h, true, nil
}

func (i installation) loadLive(clean bool) ([]liveLocator, error) {
	all, err := i.readState()
	if err != nil {
		return nil, err
	}
	live := make([]liveLocator, 0, len(all))
	for _, l := range all {
		if l.LaunchMode == "" {
			l.LaunchMode = "daemon"
		}
		if l.Host == "" {
			l.Host = "127.0.0.1"
		}
		h, ok, err := i.check(&l)
		if !clean && errors.Is(err, changed) {
			continue
		}
		if err != nil {
			for _, entry := range live {
				entry.Close()
			}
			return nil, err
		}
		if ok {
			live = append(live, liveLocator{locator: l, handle: h})
		}
	}
	if clean && len(live) != len(all) {
		if err := i.writeState(locatorsOf(live)); err != nil {
			for _, entry := range live {
				entry.Close()
			}
			return nil, err
		}
	}
	return live, nil
}

func ownerAddress(host string) string {
	if host == "" || host == "127.0.0.1" {
		return ""
	}
	return legacyDialHost(host)
}

func owners(ctx context.Context, port int) ([]owner, error) {
	i, err := locate()
	if err != nil {
		return nil, err
	}
	live, err := i.loadLive(false)
	if err != nil {
		return nil, err
	}
	defer func() {
		for _, entry := range live {
			entry.Close()
		}
	}()
	var out []owner
	native := map[int]bool{}
	for _, entry := range live {
		native[entry.Port] = true
		if port != 0 && entry.Port != port {
			continue
		}
		if _, err := entry.locator.recover(entry.handle, i.profile); err != nil && !errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return nil, err
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		out = append(out, owner{Port: entry.Port, PID: entry.PID, Address: ownerAddress(entry.Host),
			Identity: entry.Identity, Protected: entry.Protected, Host: entry.Host, LaunchMode: entry.LaunchMode})
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	for _, entry := range loadLegacy(i, native) {
		if port != 0 && entry.Port != port {
			continue
		}
		out = append(out, owner{Port: entry.Port, PID: entry.PID, Address: ownerAddress(entry.Host),
			Identity: entry.Identity, Protected: entry.Protected, Host: entry.Host, LaunchMode: entry.LaunchMode})
	}
	sort.Slice(out, func(a, b int) bool { return out[a].Port < out[b].Port })
	return out, nil
}

func discoveredPassword(port int) (string, bool, bool) {
	i, err := locate()
	if err != nil {
		return "", false, false
	}
	live, err := i.loadLive(false)
	if err == nil {
		defer func() {
			for _, entry := range live {
				entry.Close()
			}
		}()
		for _, entry := range live {
			if entry.Port != port {
				continue
			}
			s, err := entry.locator.recover(entry.handle, i.profile)
			if err != nil {
				break
			}
			password := s.Password
			if password == "" && s.File != "" {
				if raw, err := readPasswordFile(s.File); err == nil {
					password = raw
				}
			}
			return password, entry.Protected, true
		}
	}
	raw, err := os.ReadFile(filepath.Join(i.profile, "run", fmt.Sprintf("openchamber-%d.json", port)))
	if err != nil {
		return "", false, false
	}
	var rec struct {
		UiPassword    string `json:"uiPassword"`
		HasUiPassword bool   `json:"hasUiPassword"`
	}
	if json.Unmarshal(raw, &rec) != nil {
		return "", false, false
	}
	protected := rec.HasUiPassword || strings.TrimSpace(rec.UiPassword) != ""
	return rec.UiPassword, protected, true
}

func (i installation) waitExit(l locator, h windows.Handle, timeout time.Duration) bool {
	handles := []windows.Handle{h}
	if child, err := windows.OpenProcess(query, false, uint32(l.PID)); err == nil {
		defer windows.CloseHandle(child)
		handles = append(handles, child)
	}
	ms := uint32(timeout / time.Millisecond)
	if ms == 0 {
		ms = 1
	}
	result, err := windows.WaitForMultipleObjects(handles, true, ms)
	return err == nil && result == windows.WAIT_OBJECT_0
}

func (i installation) terminate(l locator, h windows.Handle) error {
	if result, _ := windows.WaitForSingleObject(h, 0); result == windows.WAIT_OBJECT_0 {
		return nil
	}
	var child windows.Handle
	if opened, err := windows.OpenProcess(query, false, uint32(l.PID)); err == nil {
		child = opened
		defer windows.CloseHandle(child)
		if started, err := processStart(child); err != nil || started != l.ChildStarted {
			return changed
		}
	}
	if err := windows.TerminateProcess(h, 1); err != nil {
		return err
	}
	handles := []windows.Handle{h}
	if child != 0 {
		handles = append(handles, child)
	}
	if result, err := windows.WaitForMultipleObjects(handles, true, uint32(30*time.Second/time.Millisecond)); err != nil || result != windows.WAIT_OBJECT_0 {
		if child != 0 {
			windows.TerminateProcess(child, 1)
			if r, e := windows.WaitForMultipleObjects([]windows.Handle{h, child}, true, uint32(5*time.Second/time.Millisecond)); e == nil && r == windows.WAIT_OBJECT_0 {
				return nil
			}
		}
		return errors.New("Server did not stop.")
	}
	return nil
}
