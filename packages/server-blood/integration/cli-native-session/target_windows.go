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
	for attempts := 0; attempts < 4; attempts++ {
		rc, _, _ := tcpTable.Call(uintptr(unsafe.Pointer(unsafe.SliceData(table))), uintptr(unsafe.Pointer(&size)), 0, windows.AF_INET, 5, 0)
		if rc == 0 && len(table) >= 4 {
			count := binary.LittleEndian.Uint32(table)
			for row := table[4:]; count > 0 && len(row) >= 24; row, count = row[24:], count-1 {
				if binary.LittleEndian.Uint32(row[4:]) != 0x0100007f || int(binary.BigEndian.Uint16(row[8:])) != port {
					continue
				}
				state := binary.LittleEndian.Uint32(row)
				if remote == 0 && state == 2 || remote != 0 && state == 5 &&
					binary.LittleEndian.Uint32(row[12:]) == 0x0100007f && int(binary.BigEndian.Uint16(row[16:])) == remote {
					return int(binary.LittleEndian.Uint32(row[20:]))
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

func image(h windows.Handle, path string) (int64, error) {
	var start, exit, kernel, user windows.Filetime
	var buf [32768]uint16
	size := uint32(len(buf))
	if windows.GetProcessTimes(h, &start, &exit, &kernel, &user) != nil ||
		windows.QueryFullProcessImageName(h, 0, &buf[0], &size) != nil ||
		!strings.EqualFold(windows.UTF16ToString(buf[:size]), path) {
		return 0, changed
	}
	return start.Nanoseconds(), nil
}

type installation struct {
	root, profile, state string
}

func locate() (installation, error) {
	var i installation
	self, err := os.Executable()
	if err != nil {
		return i, err
	}
	// npm's bin is a junction to the selected optional dependency.
	self, err = filepath.EvalSymlinks(self)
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

// Only this locator reaches disk. The launch settings live in an unnamed
// pagefile mapping held by the existing job owner until its process exits.
type locator struct {
	Parent, PID, Port     int
	Started, ChildStarted int64
	Section               windows.Handle
	Identity              string
	Protected             bool
}

type launch struct {
	Directory, Profile, Identity string
	Password, File               string
	Token                        string `json:"-"`
	Port                         int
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
	return image(h, i.server())
}

func (i installation) live() (locator, windows.Handle, error) {
	var l locator
	raw, err := os.ReadFile(i.state)
	if os.IsNotExist(err) {
		return l, 0, nil
	}
	if err != nil || json.Unmarshal(raw, &l) != nil || l.Identity == "" {
		return l, 0, changed
	}
	h, err := windows.OpenProcess(query|windows.PROCESS_DUP_HANDLE|windows.PROCESS_TERMINATE, false, uint32(l.Parent))
	if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
		return locator{}, 0, nil
	}
	if err != nil {
		return l, 0, err
	}
	start, err := image(h, i.launcher())
	child, childErr := i.child(l)
	if err != nil || start != l.Started || childErr != nil || child != l.ChildStarted || tcpOwner(l.Port, 0) != l.PID {
		windows.CloseHandle(h)
		return l, 0, changed
	}
	return l, h, nil
}

func owners(ctx context.Context, port int) ([]owner, error) {
	i, err := locate()
	if err != nil {
		return nil, err
	}
	l, h, err := i.live()
	if h == 0 {
		return nil, err
	}
	defer windows.CloseHandle(h)
	if port != 0 && l.Port != port {
		return nil, nil
	}
	if _, err := l.recover(h, i.profile); err != nil {
		return nil, err
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	return []owner{{Port: l.Port, PID: l.PID, Identity: l.Identity, Protected: l.Protected}}, nil
}

func (i installation) terminate(l locator, h windows.Handle) error {
	child, err := windows.OpenProcess(query, false, uint32(l.PID))
	if err != nil {
		return changed
	}
	defer windows.CloseHandle(child)
	if started, err := image(child, i.server()); err != nil || started != l.ChildStarted {
		return changed
	}
	if err := windows.TerminateProcess(h, 1); err != nil {
		return err
	}
	if result, err := windows.WaitForMultipleObjects([]windows.Handle{h, child}, true, uint32(10*time.Second/time.Millisecond)); err != nil || result != windows.WAIT_OBJECT_0 {
		return errors.New("Server did not stop.")
	}
	return nil
}
