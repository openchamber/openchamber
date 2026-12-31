// Linux paired Core registration. Only the public machine ID crosses the ABI.
package main

import "C"

import (
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"unsafe"
)

var invalid = errors.New("invalid Core registration")
var instanceName = regexp.MustCompile(`^[0-9]+(-[a-f0-9-]{36})?$`)
var raw = base64.RawURLEncoding.Strict()

func private(info os.FileInfo, mode os.FileMode) bool {
	return info.Mode() == mode && info.Sys().(*syscall.Stat_t).Uid == uint32(os.Geteuid())
}

func instances(profile *os.Root, name string) error {
	if !instanceName.MatchString(name) || !strings.HasPrefix(name, strconv.Itoa(os.Getpid())+"-") {
		return invalid
	}
	dir := profile
	for _, part := range []string{"run", "instances"} {
		if err := dir.Mkdir(part, 0700); err != nil && !os.IsExist(err) {
			return err
		}
		info, err := dir.Lstat(part)
		if err != nil || !private(info, os.ModeDir|0700) {
			return invalid
		}
		dir, err = dir.OpenRoot(part)
		if err != nil {
			return err
		}
		defer dir.Close()
	}
	entries, err := dir.Open(".")
	if err != nil {
		return err
	}
	defer entries.Close()
	names, err := entries.Readdirnames(-1)
	if err != nil {
		return err
	}
	for _, old := range names {
		if !instanceName.MatchString(old) {
			continue
		}
		prefix, _, _ := strings.Cut(old, "-")
		pid, err := strconv.Atoi(prefix)
		if err == nil && pid > 0 && pid <= 1<<31-1 && syscall.Kill(pid, 0) == syscall.ESRCH {
			_ = dir.RemoveAll(old)
		}
	}
	return dir.Mkdir(name, 0700)
}

const identity = "relay-identity.json"
const identityLimit = 1 << 20

type store = map[string]json.RawMessage

func load(profile *os.Root) (store, os.FileInfo, error) {
	file, err := profile.OpenFile(identity, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if os.IsNotExist(err) {
		return make(store), nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !private(info, 0600) || info.Sys().(*syscall.Stat_t).Nlink != 1 || info.Size() > identityLimit {
		return nil, nil, invalid
	}
	data, err := io.ReadAll(io.LimitReader(file, info.Size()+1))
	var value store
	if err != nil || int64(len(data)) != info.Size() || json.Unmarshal(data, &value) != nil || value == nil {
		return nil, nil, invalid
	}
	for _, field := range []string{"encryptionKey", "signingKey"} {
		if slot, ok := value[field]; ok {
			// Unknown fields of the pair are opaque, including future metadata.
			var fields store
			if json.Unmarshal(slot, &fields) != nil {
				return nil, nil, invalid
			}
			for _, side := range []string{"publicJwk", "privateJwk"} {
				var key store
				var kind string
				if json.Unmarshal(fields[side], &key) != nil || json.Unmarshal(key["kty"], &kind) != nil || kind == "" {
					return nil, nil, invalid
				}
			}
		}
	}
	return value, info, nil
}

func public(key *ecdh.PrivateKey) map[string]string {
	point := key.PublicKey().Bytes()
	return map[string]string{"crv": "P-256", "kty": "EC", "x": raw.EncodeToString(point[1:33]), "y": raw.EncodeToString(point[33:])}
}

func signingID(slot json.RawMessage) (string, error) {
	var fields store
	var priv, pub store
	var encoded string
	if json.Unmarshal(slot, &fields) != nil || json.Unmarshal(fields["privateJwk"], &priv) != nil ||
		json.Unmarshal(fields["publicJwk"], &pub) != nil || json.Unmarshal(priv["d"], &encoded) != nil || len(encoded) != 43 {
		return "", invalid
	}
	secret, err := raw.DecodeString(encoded)
	if err != nil {
		return "", invalid
	}
	defer clear(secret)
	key, err := ecdh.P256().NewPrivateKey(secret)
	if err != nil {
		return "", invalid
	}
	want := public(key)
	for field, expected := range want {
		for _, half := range []store{priv, pub} {
			var actual string
			if json.Unmarshal(half[field], &actual) != nil || actual != expected {
				return "", invalid
			}
		}
	}
	// encoding/json sorts map keys, matching the Relay crv,kty,x,y order.
	canonical, err := json.Marshal(want)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(canonical)
	return raw.EncodeToString(hash[:]), nil
}

func machineID(profile *os.Root) (string, error) {
	value, previous, err := load(profile)
	if err != nil {
		return "", err
	}
	if slot, ok := value["signingKey"]; ok {
		return signingID(slot)
	}
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return "", err
	}
	priv := public(key)
	priv["d"] = raw.EncodeToString(key.Bytes())
	value["signingKey"], err = json.Marshal(map[string]any{"privateJwk": priv, "publicJwk": public(key)})
	if err != nil {
		return "", err
	}
	tmp := ".relay-" + rand.Text()
	file, err := profile.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return "", err
	}
	defer profile.Remove(tmp)
	err = json.NewEncoder(file).Encode(value)
	// Preserved metadata and the new slot must still fit on the next launch.
	if info, statErr := file.Stat(); statErr != nil || info.Size() > identityLimit {
		err = invalid
	}
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err != nil || closeErr != nil {
		return "", invalid
	}
	// The supervisor holds the exclusive profile lock throughout registration.
	if previous == nil {
		if profile.Link(tmp, identity) != nil || profile.Remove(tmp) != nil {
			return "", invalid
		}
	} else {
		info, err := profile.Lstat(identity)
		if err != nil || !os.SameFile(previous, info) || profile.Rename(tmp, identity) != nil {
			return "", invalid
		}
	}
	return signingID(value["signingKey"])
}

//export oc_core_register
func oc_core_register(path, name, output *C.char) C.int {
	if path == nil || name == nil || output == nil {
		return 0
	}
	base := C.GoString(path)
	info, err := os.Lstat(base)
	if err != nil || !private(info, os.ModeDir|0700) {
		return 0
	}
	root, err := os.OpenRoot(base)
	if err != nil {
		return 0
	}
	defer root.Close()
	if instances(root, C.GoString(name)) != nil {
		return 0
	}
	id, err := machineID(root)
	if err != nil || len(id) != 43 {
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(output)), 43), id)
	return 1
}

func main() {}
