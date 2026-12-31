package main

import (
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
	"ocplace/plat"
)

type moveStoreID struct{ volume, high, low uint32 }

type moveStorePin struct {
	pid     int
	path    string
	created windows.Filetime
	files   [3]moveStoreID
}

// SYSTEM_HANDLE_INFORMATION_EX contains two ULONG_PTRs followed by
// SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX entries. Only duplicate the child's
// handles, and get file identity from those handles, never from a profile.
func moveStoreHandles(pid int) ([]windows.Handle, error) {
	type entry struct {
		object, process, handle uintptr
		access                  uint32
		trace, kind             uint16
		attributes, reserved    uint32
	}
	// Object type indices vary by boot. Use a known file object so we
	// don't duplicate process, token or synchronization handles.
	file, err := os.Open(os.DevNull)
	if err != nil {
		return nil, errMoveStore
	}
	defer file.Close()
	self, probe := uintptr(os.Getpid()), file.Fd()
	for size := uint32(1 << 20); size <= 64<<20; size *= 2 {
		buf := make([]byte, size)
		var used uint32
		err := windows.NtQuerySystemInformation(windows.SystemExtendedHandleInformation, unsafe.Pointer(&buf[0]), size, &used)
		if err == windows.STATUS_INFO_LENGTH_MISMATCH {
			continue
		}
		const header = 2 * unsafe.Sizeof(uintptr(0))
		n := *(*uintptr)(unsafe.Pointer(&buf[0]))
		if err != nil || used > size || uintptr(used) < header || n > (uintptr(used)-header)/unsafe.Sizeof(entry{}) {
			return nil, errMoveStore
		}
		entries := unsafe.Slice((*entry)(unsafe.Pointer(&buf[header])), n)
		var fileType uint16
		for _, item := range entries {
			if item.process == self && item.handle == probe {
				fileType = item.kind
				break
			}
		}
		if fileType == 0 {
			return nil, errMoveStore
		}
		var handles []windows.Handle
		for _, item := range entries {
			if item.process == uintptr(pid) && item.kind == fileType {
				handles = append(handles, windows.Handle(item.handle))
			}
		}
		return handles, nil
	}
	return nil, errMoveStore
}

func moveStoreIdentity(h windows.Handle) (moveStoreID, error) {
	var info windows.ByHandleFileInformation
	if windows.GetFileInformationByHandle(h, &info) != nil || info.NumberOfLinks != 1 ||
		info.FileAttributes&(windows.FILE_ATTRIBUTE_DIRECTORY|windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0 ||
		info.FileIndexHigh|info.FileIndexLow == 0 {
		return moveStoreID{}, errMoveStore
	}
	return moveStoreID{info.VolumeSerialNumber, info.FileIndexHigh, info.FileIndexLow}, nil
}

func moveStorePathID(path string, user *windows.SID) (moveStoreID, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return moveStoreID{}, errMoveStore
	}
	h, err := windows.CreateFile(name, windows.READ_CONTROL|windows.FILE_READ_ATTRIBUTES,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return moveStoreID{}, errMoveStore
	}
	defer windows.CloseHandle(h)
	sd, err := windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return moveStoreID{}, errMoveStore
	}
	owner, _, err := sd.Owner()
	if err != nil || owner == nil {
		return moveStoreID{}, errMoveStore
	}
	// Elevated Core can create files owned by TokenOwner rather than
	// TokenUser. Require the profile's owner and write ACL checks on the
	// same handle in that case, never trust an arbitrary group owner.
	if !owner.Equals(user) && !plat.Shared(int(h), false) {
		return moveStoreID{}, errMoveStore
	}
	return moveStoreIdentity(h)
}

func moveStoreFile(pid int) (moveStorePin, error) {
	var pin moveStorePin
	if pid <= 0 || int(uint32(pid)) != pid {
		return pin, errMoveStore
	}
	proc, err := windows.OpenProcess(windows.PROCESS_DUP_HANDLE|windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return pin, errMoveStore
	}
	defer windows.CloseHandle(proc)
	pin.pid = pid
	var exit, kernel, userTime windows.Filetime
	if windows.GetProcessTimes(proc, &pin.created, &exit, &kernel, &userTime) != nil {
		return pin, errMoveStore
	}
	handles, err := moveStoreHandles(pid)
	if err != nil {
		return pin, errMoveStore
	}
	open := make(map[string]moveStoreID)
	buf := make([]uint16, 32768)
	for _, handle := range handles {
		var h windows.Handle
		if windows.DuplicateHandle(proc, handle, windows.CurrentProcess(), &h, 0, false, windows.DUPLICATE_SAME_ACCESS) != nil {
			continue
		}
		if kind, err := windows.GetFileType(h); err != nil || kind != windows.FILE_TYPE_DISK {
			windows.CloseHandle(h)
			continue
		}
		n, err := windows.GetFinalPathNameByHandle(h, &buf[0], uint32(len(buf)), 0)
		if err != nil || n >= uint32(len(buf)) {
			windows.CloseHandle(h)
			continue
		}
		path := windows.UTF16ToString(buf[:n])
		id, err := moveStoreIdentity(h)
		windows.CloseHandle(h)
		if !strings.EqualFold(filepath.Base(filepath.Dir(path)), "opencode") {
			continue
		}
		switch strings.ToLower(filepath.Base(path)) {
		case "opencode.db", "opencode.db-wal", "opencode.db-shm":
			if prev, ok := open[path]; err != nil || ok && prev != id {
				return pin, errMoveStore
			}
			open[path] = id
			if strings.EqualFold(filepath.Base(path), "opencode.db") {
				pin.path = path
			}
		}
	}
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil || pin.path == "" || len(open) != len(pin.files) {
		return pin, errMoveStore
	}
	for i, suffix := range []string{"", "-wal", "-shm"} {
		path := pin.path + suffix
		id, err := moveStorePathID(path, user.User.Sid)
		if err != nil || open[path] != id {
			return pin, errMoveStore
		}
		pin.files[i] = id
	}
	if status, err := windows.WaitForSingleObject(proc, 0); err != nil || status != uint32(windows.WAIT_TIMEOUT) {
		return pin, errMoveStore
	}
	return pin, nil
}

func (pin moveStorePin) current() bool {
	now, err := moveStoreFile(pin.pid)
	return err == nil && pin == now
}
