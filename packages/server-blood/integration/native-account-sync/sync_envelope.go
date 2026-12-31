package main

import (
	"bytes"
	"compress/gzip"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"regexp"
	"strings"
	"unicode/utf8"
)

// Account Core v1. The schema order is the canonical JSON property order.
type syncHeader struct {
	Key      string          `json:"k"`
	Schema   uint32          `json:"s"`
	Sequence uint64          `json:"q"`
	Time     int64           `json:"t"`
	Device   string          `json:"d"`
	Delete   bool            `json:"del"`
	Type     string          `json:"ct"`
	Meta     json.RawMessage `json:"m"`
}

const syncLabel = "openchamber-account-v1"
const syncInteger = 9007199254740991

var syncEncoding = base64.RawURLEncoding.Strict()
var syncDevice = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
var syncNamespace = regexp.MustCompile(`^[a-z][a-z0-9-]{1,40}$`)

func syncHash(b []byte) string {
	h := sha256.Sum256(b)
	return syncEncoding.EncodeToString(h[:])
}

func syncJSON(v any) []byte {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if e.Encode(v) != nil {
		return nil
	}
	return bytes.TrimSuffix(b.Bytes(), []byte("\n"))
}

func (p *syncAccount) derive(purpose string) ([]byte, error) {
	return p.deriveAt(purpose, p.gen)
}

func (p *syncAccount) deriveAt(purpose string, generation uint32) ([]byte, error) {
	if !p.current() {
		return nil, accountUnavailable
	}
	id, adk, g, ok := p.source.SyncMaterial()
	defer clear(id)
	defer clear(adk)
	if !ok || !p.current() || g == 0 || g != p.gen || len(id) != 32 || len(adk) != 32 {
		return nil, accountUnavailable
	}
	seed := adk
	if generation != g {
		// bindCredentials wraps p.source with only the base accountSyncSource
		// methods. History belongs to the same live lease that supplied it.
		var history interface{ previousSyncKey(uint32) []byte }
		if p.rotation != nil {
			history = p.rotation
		} else {
			history, _ = p.lease.g.source.(interface{ previousSyncKey(uint32) []byte })
		}
		if history == nil || generation == 0 || generation >= g || (purpose != "native checkpoint" && !strings.HasPrefix(purpose, "data ")) {
			return nil, accountUnavailable
		}
		seed = history.previousSyncKey(generation)
		defer clear(seed)
		if len(seed) != 32 || !p.current() {
			return nil, accountUnavailable
		}
	} else if strings.HasPrefix(purpose, "id ") {
		seed = id
	}
	return hkdf.Key(sha256.New, seed, []byte(p.binding.Keyspace+"\x00"+p.binding.Incarnation), syncLabel+" "+purpose, 32)
}

func (p *syncAccount) objectID(ns, key string) (string, error) {
	secret, err := p.derive("id " + ns)
	if err != nil {
		return "", err
	}
	defer clear(secret)
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(key))
	return syncEncoding.EncodeToString(mac.Sum(nil)[:16]), nil
}

func (p *syncAccount) box(purpose string) (cipher.AEAD, error) {
	return p.boxAt(purpose, p.gen)
}

func (p *syncAccount) boxAt(purpose string, generation uint32) (cipher.AEAD, error) {
	key, err := p.deriveAt(purpose, generation)
	if err != nil {
		return nil, err
	}
	defer clear(key)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func (p *syncAccount) aad(fixed []byte, ns, oid string) []byte {
	var aad []byte
	for _, s := range []string{syncLabel + " object", string(fixed[:6]), p.binding.Keyspace, p.binding.Incarnation, ns, oid} {
		aad = binary.BigEndian.AppendUint16(aad, uint16(len(s)))
		aad = append(aad, s...)
	}
	return aad
}

func (p *syncAccount) seal(ns, oid string, h syncHeader, body []byte) ([]byte, error) {
	header := syncJSON(h)
	if len(header) == 0 || len(header) > 4096 || len(body) > 5000000 || h.Sequence == 0 || h.Sequence > syncInteger || (h.Delete && len(body) > 0) {
		return nil, accountUnavailable
	}
	frame := binary.BigEndian.AppendUint32(nil, uint32(len(header)))
	frame = append(frame, header...)
	frame = append(frame, body...)
	fixed := binary.BigEndian.AppendUint32([]byte{1, 0}, p.gen)
	if h.Key != "$cutover" && (ns == "secrets" || ns == "ssh-keys") {
		fixed[1] = 2
		padded := make([]byte, ((4+len(frame)+255)/256)*256)
		binary.BigEndian.PutUint32(padded, uint32(len(frame)))
		copy(padded[4:], frame)
		frame = padded
	} else {
		var buffer bytes.Buffer
		writer := gzip.NewWriter(&buffer)
		if _, err := writer.Write(frame); err != nil || writer.Close() != nil {
			return nil, accountUnavailable
		}
		if buffer.Len()*10 <= len(frame)*9 {
			fixed[1] = 1
			frame = buffer.Bytes()
		}
	}
	nonce := make([]byte, 12)
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	box, err := p.box("data " + ns)
	if err != nil {
		return nil, err
	}
	return box.Seal(append(fixed, nonce...), nonce, frame, p.aad(fixed, ns, oid)), nil
}

func (p *syncAccount) open(ns, oid string, envelope []byte) (*syncHeader, *syncItem, error) {
	return p.openAt(ns, oid, envelope, p.gen)
}

func (p *syncAccount) openAt(ns, oid string, envelope []byte, generation uint32) (*syncHeader, *syncItem, error) {
	if len(envelope) < 34 || len(envelope) > 6<<20 || envelope[0] != 1 || envelope[1]&^3 != 0 || binary.BigEndian.Uint32(envelope[2:]) != generation {
		return nil, nil, accountUnavailable
	}
	box, err := p.boxAt("data "+ns, generation)
	if err != nil {
		return nil, nil, err
	}
	frame, err := box.Open(nil, envelope[6:18], envelope[18:], p.aad(envelope, ns, oid))
	if err != nil {
		return nil, nil, accountUnavailable
	}
	if envelope[1]&2 != 0 {
		if len(frame) < 4 {
			return nil, nil, accountUnavailable
		}
		end := 4 + int(binary.BigEndian.Uint32(frame))
		if (end+255)/256*256 != len(frame) || len(bytes.Trim(frame[end:], "\x00")) != 0 {
			return nil, nil, accountUnavailable
		}
		frame = frame[4:end]
	}
	if envelope[1]&1 != 0 {
		r, err := gzip.NewReader(bytes.NewReader(frame))
		if err != nil {
			return nil, nil, accountUnavailable
		}
		defer r.Close()
		frame, err = io.ReadAll(io.LimitReader(r, (8<<20)+1))
		if err != nil {
			return nil, nil, accountUnavailable
		}
	}
	if len(frame) < 4 || len(frame) > 8<<20 {
		return nil, nil, accountUnavailable
	}
	end := 4 + int(binary.BigEndian.Uint32(frame))
	if end > len(frame) || end > 4100 {
		return nil, nil, accountUnavailable
	}
	header := frame[4:end]
	var h syncHeader
	var meta map[string]any
	if !utf8.Valid(header) || json.Unmarshal(header, &h) != nil || !bytes.Equal(header, syncJSON(h)) ||
		json.Unmarshal(h.Meta, &meta) != nil || meta == nil || !syncDevice.MatchString(h.Device) || h.Sequence < 1 ||
		h.Sequence > syncInteger || h.Time < 0 || h.Time > syncInteger || h.Schema == 0 || len(h.Key) == 0 || len(h.Key) > 1024 ||
		len(h.Type) == 0 || len(h.Type) > 128 || (h.Delete && end != len(frame)) {
		return nil, nil, accountUnavailable
	}
	derived, err := p.objectID(ns, h.Key)
	if err != nil || derived != oid || !p.current() {
		return nil, nil, accountUnavailable
	}
	if h.Delete {
		return &h, nil, nil
	}
	return &h, &syncItem{Body: frame[end:], ContentType: h.Type, Meta: meta}, nil
}
