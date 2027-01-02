package main

import "C"

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/json/jsontext"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"reflect"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"ocplace/plat"
)

const pushIdentityFile = "relay-identity.json"
const pushRelayOrigin = "https://api.openchamber.dev"

// linkNew names a finished file unless the name is taken. A disk without hard links, such as exFAT, gets
// a plain rename after a look.
func linkNew(root *os.Root, from, to string) error {
	err := root.Link(from, to)
	if err == nil {
		return root.Remove(from)
	}
	if os.IsExist(err) {
		return err
	}
	if _, look := root.Lstat(to); look == nil {
		return os.ErrExist
	} else if !os.IsNotExist(look) {
		return look
	}
	return root.Rename(from, to)
}

func pushJWK(key *ecdsa.PrivateKey) map[string]string {
	point, err := key.PublicKey.Bytes()
	if err != nil {
		return nil
	}
	return map[string]string{"crv": "P-256", "kty": "EC", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}
}

func relayRead(root *os.Root, name string) (map[string]json.RawMessage, error) {
	f, err := plat.RelayFile(root, name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 || !plat.RelayOwner(f, info, name == pushIdentityFile || name == "session-moves.json") {
		return nil, badPush
	}
	data, err := io.ReadAll(io.LimitReader(f, info.Size()+1))
	var obj map[string]json.RawMessage
	if err != nil || int64(len(data)) != info.Size() || !jsontext.Value(data).IsValid() || json.Unmarshal(data, &obj) != nil || obj == nil {
		return nil, badPush
	}
	return obj, nil
}

func relayWrite(root *os.Root, dir int, name string, before, after map[string]json.RawMessage) error {
	data, err := json.Marshal(after)
	if err != nil || len(data) > 1<<20 {
		return badPush
	}
	tmp := ".push-identity-" + rand.Text()
	// Windows ignores the mode passed to os.Root.OpenFile. The platform
	// creator assigns the private ACL before writing any key material.
	fd, err := plat.Openat(dir, tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY|plat.Safe, 0600)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), tmp)
	defer root.Remove(tmp)
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if f.Close() != nil || err != nil {
		return badPush
	}
	if before == nil {
		if linkNew(root, tmp, name) != nil {
			return badPush
		}
	} else {
		current, err := relayRead(root, name)
		if err != nil || !reflect.DeepEqual(current, before) || root.Rename(tmp, name) != nil {
			return badPush
		}
	}
	return plat.Sync(dir)
}

func relaySigningKey(dir int, in relayFrame) (*ecdsa.PrivateKey, error) {
	root, err := plat.Root(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if in.Op != "bind" && in.Op != "recover" && in.Op != "host-reset" && in.Op != "host-prepare" {
		obj, err := relayRead(root, pushIdentityFile)
		if err != nil {
			return nil, err
		}
		return relayPair(obj["signingKey"])
	}
	// All registrations hold the profile push lock. Coordinate settings
	// changes with web and native writers as well.
	const lockName = "settings.json.lock"
	lock, err := root.OpenFile(lockName, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	// Settings are saved in a moment. Without the identity the relay never hears of this phone.
	for range 80 {
		if !os.IsExist(err) {
			break
		}
		time.Sleep(25 * time.Millisecond)
		lock, err = root.OpenFile(lockName, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	}
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	// Whoever finds the file of a killed server sees that nobody holds it, see domains/ocdirlock/owner.blood.
	if plat.TryLock(int(lock.Fd())) == nil {
		fmt.Fprintf(lock, "{\"pid\":%d,\"held\":true}\n", os.Getpid())
	}
	defer func() {
		a, e := lock.Stat()
		b, f := root.Lstat(lockName)
		if e == nil && f == nil && os.SameFile(a, b) {
			root.Remove(lockName)
		}
	}()
	obj, err := relayRead(root, pushIdentityFile)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	settings, err := relayRead(root, "settings.json")
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	store := make(map[string]json.RawMessage)
	for k, v := range obj {
		store[k] = v
	}
	clean := make(map[string]json.RawMessage)
	for k, v := range settings {
		clean[k] = v
	}
	for legacy, field := range map[string]string{"relaySigningKey": "signingKey", "relayEncryptionKey": "encryptionKey"} {
		if in.Op == "host-reset" {
			// A partial reset must never resurrect a legacy key.
			if settings[legacy] != nil {
				return nil, badPush
			}
			delete(store, field)
			continue
		}
		existing := obj[field]
		if existing != nil {
			if _, err := relayPair(existing); err != nil {
				return nil, err
			}
		}
		if raw := settings[legacy]; raw != nil {
			key, err := relayPair(raw)
			if err != nil {
				return nil, err
			}
			if existing == nil {
				store[field] = raw
			} else if prior, _ := relayPair(existing); !prior.Equal(key) {
				return nil, badPush
			}
			delete(clean, legacy)
		}
	}
	for _, field := range []string{"signingKey", "encryptionKey"} {
		if store[field] != nil {
			continue
		}
		// Windows binds its local machine identity before serving peer routes.
		// Existing signing-only profiles need the delivery key at that point.
		if in.Op == "recover" || (in.Op == "bind" && runtime.GOOS != "windows") {
			if field == "encryptionKey" {
				continue
			}
			if in.Op != "bind" || obj != nil || store["encryptionKey"] != nil || in.ServerID != "" {
				return nil, badPush
			}
		} else if field == "signingKey" && in.Op != "host-reset" && (obj != nil || store["encryptionKey"] != nil || in.ServerID != "") {
			return nil, badPush
		}
		key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if e != nil {
			return nil, e
		}
		raw, e := key.Bytes()
		if e != nil {
			return nil, e
		}
		defer clear(raw)
		priv := pushJWK(key)
		priv["d"] = url64.EncodeToString(raw)
		store[field], e = json.Marshal(map[string]any{"privateJwk": priv, "publicJwk": pushJWK(key)})
		if e != nil {
			return nil, e
		}
	}
	key, err := relayPair(store["signingKey"])
	if err != nil || in.ServerID != "" && relayIdentity(key) != in.ServerID {
		return nil, badPush
	}
	if len(store) != len(obj) || in.Op == "host-reset" {
		if err := relayWrite(root, dir, pushIdentityFile, obj, store); err != nil {
			return nil, err
		}
	}
	if len(clean) != len(settings) {
		// Read back the durable copy before deleting either legacy slot.
		saved, err := relayRead(root, pushIdentityFile)
		if err != nil || plat.Sync(dir) != nil {
			return nil, badPush
		}
		for _, field := range []string{"signingKey", "encryptionKey"} {
			if store[field] != nil {
				want, _ := relayPair(store[field])
				got, err := relayPair(saved[field])
				if err != nil || !want.Equal(got) {
					return nil, badPush
				}
			}
		}
		if err := relayWrite(root, dir, "settings.json", settings, clean); err != nil {
			return nil, err
		}
	}
	return key, nil
}

func relayPair(data json.RawMessage) (*ecdsa.PrivateKey, error) {
	var pair map[string]map[string]json.RawMessage
	var d string
	if json.Unmarshal(data, &pair) != nil || pair["publicJwk"]["d"] != nil || json.Unmarshal(pair["privateJwk"]["d"], &d) != nil {
		return nil, badPush
	}
	raw, err := url64.Strict().DecodeString(d)
	if err != nil {
		return nil, badPush
	}
	defer clear(raw)
	key, err := ecdsa.ParseRawPrivateKey(elliptic.P256(), raw)
	if err != nil {
		return nil, err
	}
	for k, v := range pushJWK(key) {
		var s string
		if json.Unmarshal(pair["privateJwk"][k], &s) != nil || s != v || json.Unmarshal(pair["publicJwk"][k], &s) != nil || s != v {
			return nil, badPush
		}
	}
	return key, nil
}

func relayIdentity(key *ecdsa.PrivateKey) string {
	canonical, _ := json.Marshal(pushJWK(key))
	sum := sha256.Sum256(canonical)
	return url64.EncodeToString(sum[:])
}

type relayFrame struct {
	Op, Message, Key, Content, Path, ServerID string
	// Secret of this process. Never log, return or store it.
	RelayProof string
	// The profile folder by name and identity. A descriptor of the server
	// means nothing here on Windows.
	Root     string
	Dev, Ino uint64
	Body     json.RawMessage
}

// The address the notifications go to. The other three end differently.
func relayURL(path string) string {
	base := strings.TrimSpace(os.Getenv("OPENCHAMBER_PUSH_RELAY_URL"))
	if base == "" {
		return pushRelayOrigin + path
	}
	if kept, ok := strings.CutSuffix(base, "/send"); ok {
		return kept + strings.TrimPrefix(path, "/v1/push")
	}
	return base
}

func relayPost(path, proxy string, body []byte) ([]byte, error) {
	client := pushClient(false, true)
	if os.Getenv("OPENCHAMBER_PUSH_RELAY_URL") != "" {
		// The operator named this relay. It may well stand in the same network.
		client = &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	}
	// The proxy the owner saved resolves and reaches the relay itself.
	if via, ok := outboundProxyURL(proxy); !ok {
		return nil, badPush
	} else if via != nil {
		client = &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{DisableKeepAlives: true, Proxy: http.ProxyURL(via)}}
	}
	ctx := pushContext()
	post := func() (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, relayURL(path), bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "*/*")
		req.Header.Set("User-Agent", "node")
		return client.Do(req)
	}
	res, err := post()
	var dial *net.OpError
	var name *net.DNSError
	if errors.As(err, &name) || errors.As(err, &dial) && dial.Op == "dial" {
		// Nothing was sent: the laptop just woke up, or the network is changing.
		select {
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
		}
		res, err = post()
	}
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, badPush
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(data) > 65536 || !json.Valid(data) {
		return nil, badPush
	}
	return data, nil
}

func relayCall(dir int, in relayFrame) ([]byte, error) {
	if strings.HasPrefix(in.Op, "machine-") {
		return machineBridgeCall(in)
	}
	// Publication uses a pinned profile descriptor, not a push subscription.
	// The signing identity was prepared under the lock before network I/O.
	if in.Op == "publication" {
		return publicationRelay(in)
	}
	if in.Op == "host-wake" {
		relayNeeded(time.Now())
	}
	if in.Op == "host-wake" || in.Op == "host-awake" {
		return json.Marshal(map[string]bool{"awake": relayAwake()})
	}
	if in.Op == "host-stop" || in.Op == "host-status" {
		return controlStatus(in)
	}
	// Checking a signature touches no profile.
	if in.Op == "project-verify" {
		return projectTransfer(dir, in)
	}
	if _, ok := pushLocks.Load(dir); !ok {
		return nil, badPush
	}
	if strings.HasPrefix(in.Op, "project-") {
		return projectTransfer(dir, in)
	}
	if strings.HasPrefix(in.Op, "secret-") {
		return secretAnswer(dir, in)
	}
	if strings.HasPrefix(in.Op, "move-") {
		return moveWork(dir, in)
	}
	if strings.HasPrefix(in.Op, "preview-") {
		return previewWork(in)
	}
	if strings.HasPrefix(in.Op, "host-") {
		return controlChange(dir, in)
	}
	switch in.Op {
	case "mode":
		if strings.TrimSpace(os.Getenv("OPENCHAMBER_PUSH_RELAY_DISABLED")) == "true" {
			return []byte(`{"direct":true}`), nil
		}
		return json.Marshal(map[string]string{"env": strings.ToLower(strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_ENVIRONMENT")))})
	case "vapid":
		return vapidKeys()
	case "seal":
		key, err := base64.StdEncoding.Strict().DecodeString(in.Key)
		if err != nil || len(key) != 32 {
			return nil, badPush
		}
		nonce := make([]byte, 12)
		if _, err = rand.Read(nonce); err != nil {
			return nil, err
		}
		sealed, err := encryptPush(key, nonce, []byte(in.Content))
		if err != nil {
			return nil, err
		}
		return json.Marshal(map[string]string{"enc": "v1." + base64.StdEncoding.EncodeToString(append(nonce, sealed...))})
	}
	key, err := relaySigningKey(dir, in)
	if err != nil {
		return nil, err
	}
	id := relayIdentity(key)
	if in.Op == "bind" || in.Op == "recover" || in.Op == "identity" {
		return json.Marshal(map[string]string{"id": id})
	}
	if id != in.ServerID {
		return nil, badPush
	}
	if in.Op != "sign" {
		return nil, badPush
	}
	return relaySignature(key, in.Message)
}

func vapidKeys() ([]byte, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	private, err := key.Bytes()
	if err != nil {
		return nil, err
	}
	public, err := key.PublicKey.Bytes()
	if err != nil {
		return nil, err
	}
	return json.Marshal(map[string]string{"publicKey": url64.EncodeToString(public), "privateKey": url64.EncodeToString(private)})
}

func relaySignature(key *ecdsa.PrivateKey, message string) ([]byte, error) {
	hash := sha256.Sum256([]byte(message))
	r, s, err := ecdsa.Sign(rand.Reader, key, hash[:])
	if err != nil {
		return nil, err
	}
	var sig [64]byte
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	jwk := pushJWK(key)
	jwk["sig"] = url64.EncodeToString(sig[:])
	return json.Marshal(jwk)
}

//export ocpush_relay
func ocpush_relay(fd C.int, request *C.char, out *C.uchar, size C.ulonglong) C.int {
	var in relayFrame
	if json.Unmarshal([]byte(C.GoString(request)), &in) != nil {
		return -1
	}
	data, err := relayCall(int(fd), in)
	if err != nil || len(data) > int(size) {
		return -1
	}
	return C.int(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(size)), data))
}
