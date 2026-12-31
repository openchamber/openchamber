package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestPushProviders(t *testing.T) {
	for _, s := range []string{"127.0.0.1", "::ffff:127.0.0.1", "fc00::1", "2001:db8::1", "100.64.1.1", "169.254.169.254", "10.1.0.1"} {
		if pushPublic(netip.MustParseAddr(s)) {
			t.Error(s)
		}
	}
	for _, s := range []string{"https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://fcm.googleapis.com:443/fcm/send/z:_"} {
		u, err := url.Parse(s)
		if err != nil || !pushProvider(u) {
			t.Error(s)
		}
	}
}

func pushCheck(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// Each provider lives on loopback in a fresh network namespace. A private
// hosts file keeps production DNS, address, TLS and redirect checks in play.
func pushNetwork(t *testing.T) bool {
	if parent := os.Getenv("PUSH_TEST_NET"); parent != "" {
		current, err := os.Readlink("/proc/self/ns/net")
		pushCheck(t, err)
		if current == parent {
			t.Fatal("expected a private network")
		}
		pushCheck(t, syscall.Mount("tmpfs", "/etc", "tmpfs", 0, ""))
		const hosts = `93.184.216.34 fcm.googleapis.com web.push.apple.com api.push.apple.com
93.184.216.35 api.sandbox.push.apple.com
127.0.0.1 updates.push.services.mozilla.com localhost
`
		pushCheck(t, os.WriteFile("/etc/hosts", []byte(hosts), 0600))
		pushCheck(t, exec.Command("/usr/sbin/ip", "link", "set", "lo", "up").Run())
		for _, addr := range []string{"93.184.216.34/32", "93.184.216.35/32"} {
			pushCheck(t, exec.Command("/usr/sbin/ip", "addr", "add", addr, "dev", "lo").Run())
		}
		return true
	}
	parent, err := os.Readlink("/proc/self/ns/net")
	pushCheck(t, err)
	cmd := exec.Command("unshare", "-Urnm", os.Args[0], "-test.run=^"+t.Name()+"$", "-test.v")
	cmd.Env = append(os.Environ(), "PUSH_TEST_NET="+parent)
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, output)
	}
	return false
}

type pushDelivery struct {
	host, path string
	header     http.Header
	body       []byte
}

type pushFixture struct {
	web, phone pushRequest
	browser    *ecdh.PrivateKey
	apple      *ecdsa.PublicKey
	cert       tls.Certificate
	received   chan pushDelivery
}

func pushSetup(t *testing.T) *pushFixture {
	t.Helper()
	f := &pushFixture{received: make(chan pushDelivery, 32)}
	key, _ := testPair(t)
	template := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(time.Hour),
		DNSNames: []string{"fcm.googleapis.com", "api.push.apple.com", "api.sandbox.push.apple.com"}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	pushCheck(t, err)
	f.cert = tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
	t.Setenv("SSL_CERT_FILE", t.TempDir()+"/test.pem")
	pushCheck(t, os.WriteFile(os.Getenv("SSL_CERT_FILE"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600))

	sign, _ := testPair(t)
	f.apple = &sign.PublicKey
	p8, err := x509.MarshalPKCS8PrivateKey(sign)
	pushCheck(t, err)
	t.Setenv("OPENCHAMBER_PUSH_RELAY_DISABLED", "true")
	t.Setenv("OPENCHAMBER_APNS_TEAM_ID", "team")
	t.Setenv("OPENCHAMBER_APNS_KEY_ID", "kid")
	t.Setenv("OPENCHAMBER_APNS_P8", string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8})))
	f.phone.Phone = true
	f.phone.Target.DeviceToken = "aa"
	f.phone.Body = json.RawMessage(`{"tag":"job","aps":{"alert":{"body":""}}}`)

	data, err := pushInitial()
	pushCheck(t, err)
	var initial map[string]json.RawMessage
	pushCheck(t, json.Unmarshal(data, &initial))
	pushCheck(t, json.Unmarshal(initial["vapidKeys"], &f.web.Config))
	f.browser, err = ecdh.P256().GenerateKey(rand.Reader)
	pushCheck(t, err)
	f.web.Target.P256dh = url64.EncodeToString(f.browser.PublicKey().Bytes())
	f.web.Target.Auth = url64.EncodeToString(make([]byte, 16))
	f.web.Target.Endpoint = "https://fcm.googleapis.com/fcm/send/alert"
	f.web.Body = json.RawMessage(`{"title":"test"}`)
	return f
}

func (f *pushFixture) listen(t *testing.T, ip string, h2 bool) *http.Server {
	listener, err := net.Listen("tcp", ip+":443")
	pushCheck(t, err)
	s := &http.Server{TLSConfig: &tls.Config{Certificates: []tls.Certificate{f.cert}}, ErrorLog: log.New(io.Discard, "", 0)}
	if !h2 {
		s.TLSNextProto = map[string]func(*http.Server, *tls.Conn, http.Handler){}
	}
	s.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil || r.Method != "POST" || (apnsHost(r.Host) && r.ProtoMajor != 2) {
			t.Error("invalid provider request")
		}
		f.received <- pushDelivery{r.Host, r.URL.Path, r.Header.Clone(), body}
		switch r.URL.Path {
		case "/fcm/send/redirect":
			http.Redirect(w, r, "/fcm/send/other", 307)
		case "/fcm/send/gone", "/3/device/dd":
			w.WriteHeader(410)
		case "/fcm/send/missing":
			w.WriteHeader(404)
		case "/3/device/bb":
			http.Error(w, `{"reason":"BadDeviceToken"}`, 400)
		case "/3/device/bc":
			http.Error(w, `{"reason":"DeviceTokenNotForTopic"}`, 400)
		case "/3/device/bd":
			http.Error(w, `{"reason":"Unregistered"}`, 400)
		case "/3/device/cc", "/fcm/send/retry":
			http.Error(w, `{"reason":"ServiceUnavailable"}`, 503)
		case "/3/device/ce":
			http.Error(w, "invalid", 400)
		default:
			if apnsHost(r.Host) {
				w.WriteHeader(200)
			} else {
				w.WriteHeader(201)
			}
		}
	})
	go s.ServeTLS(listener, "", "")
	t.Cleanup(func() { s.Close() })
	return s
}

// Go tests cannot import C. Infer the ABI's character and return types.
func pushPost[C ~int8, R ~int32](t *testing.T, post func(*C) R, p pushRequest) int {
	data, err := json.Marshal(p)
	pushCheck(t, err)
	frame := make([]C, len(data)+1)
	for i, b := range data {
		frame[i] = C(b)
	}
	return int(post(&frame[0]))
}

func (f *pushFixture) next(t *testing.T) pushDelivery {
	t.Helper()
	select {
	case d := <-f.received:
		return d
	case <-time.After(5 * time.Second):
		t.Fatal("missing delivery")
	}
	return pushDelivery{}
}

func TestPushDelivery(t *testing.T) {
	if !pushNetwork(t) {
		return
	}
	f := pushSetup(t)
	for _, endpoint := range []string{"http://fcm.googleapis.com/fcm/send/a", "https://fcm.googleapis.com.invalid/fcm/send/a", "https://user@fcm.googleapis.com/fcm/send/a", "https://fcm.googleapis.com:8080/fcm/send/a", "https://fcm.googleapis.com/fcm/send/%2e%2e", "https://web.push.apple.com/token?override=x", "https://127.0.0.1/a"} {
		p := f.web
		p.Target.Endpoint = endpoint
		if validateSubscription(p) != 0 {
			t.Error(endpoint)
		}
	}
	if validateSubscription(f.web) != -1 || validateSubscription(f.phone) != -1 {
		t.Fatal("offline provider")
	}
	f.listen(t, "93.184.216.34", true)
	legacy := f.listen(t, "93.184.216.35", false)
	p := f.phone
	p.Target.Environment = "sandbox"
	if validateSubscription(p) != -1 {
		t.Fatal("APNs without HTTP/2")
	}
	legacy.Close()
	f.listen(t, "93.184.216.35", true)
	p.Target.PushKey = "invalid"
	if validateSubscription(p) != 0 || pushPost(t, ocpush_post, p) != 0 {
		t.Fatal("bad sealing key")
	}
	p.Target.PushKey = base64.StdEncoding.EncodeToString(make([]byte, 32))
	p.Body = json.RawMessage(`{"tag":"job","privateContent":{"body":"private"}}`)
	if validateSubscription(f.web) != 1 || validateSubscription(f.phone) != 1 || validateSubscription(p) != 1 || len(f.received) != 0 {
		t.Fatal("registration must only probe TLS")
	}
	for _, endpoint := range []string{"https://web.push.apple.com/a", "https://updates.push.services.mozilla.com/wpush/v2/a"} {
		bad := f.web
		bad.Target.Endpoint = endpoint
		if validateSubscription(bad) != -1 {
			t.Error("wrong certificate or local DNS", endpoint)
		}
	}
	if pushPost(t, ocpush_post, p) != 1 {
		t.Fatal("sealed APNs")
	}
	d := f.next(t)
	if d.host != "api.sandbox.push.apple.com" || d.path != "/3/device/aa" || bytes.Contains(d.body, []byte("private")) {
		t.Fatal("sealed routing or plaintext")
	}
	if string(d.openPhone(t, make([]byte, 32))) != `{"body":"private"}` {
		t.Fatal("sealed content")
	}
	for endpoint, want := range map[string]int{"alert": 1, "gone": 2, "missing": 2, "redirect": 0, "retry": 0} {
		web := f.web
		web.Target.Endpoint = "https://fcm.googleapis.com/fcm/send/" + endpoint
		if got := pushPost(t, ocpush_post, web); got != want {
			t.Errorf("%s: got %d want %d", endpoint, got, want)
		}
		d := f.next(t)
		if d.path != "/fcm/send/"+endpoint || !bytes.Equal(f.openWeb(t, d), web.Body) {
			t.Fatal("Web Push payload")
		}
	}
	for token, want := range map[string]int{"aa": 1, "bb": 2, "bc": 2, "bd": 2, "cc": 0, "ce": 0, "dd": 2} {
		phone := f.phone
		phone.Target.DeviceToken = token
		if got := pushPost(t, ocpush_post, phone); got != want {
			t.Errorf("%s: got %d want %d", token, got, want)
		}
		d := f.next(t)
		if d.path != "/3/device/"+token || d.host != "api.push.apple.com" || d.header.Get("apns-topic") != "com.openchamber.app" || d.header.Get("apns-priority") != "10" || d.header.Get("apns-push-type") != "alert" || d.header.Get("apns-collapse-id") != "job" {
			t.Fatal("APNs headers")
		}
		claims := pushClaims(t, f.apple, d.header.Get("Authorization"), "bearer ")
		if claims["iss"] != "team" || time.Since(time.Unix(int64(claims["iat"].(float64)), 0)).Abs() > 30*time.Second {
			t.Fatal("APNs claims")
		}
	}
	expired := int64(1)
	f.web.DeadlineAt = &expired
	if pushPost(t, ocpush_post, f.web) != 3 || len(f.received) != 0 {
		t.Fatal("expired or redirected delivery")
	}
	t.Setenv("OPENCHAMBER_APNS_P8", "")
	if validateSubscription(f.phone) != -1 || pushPost(t, ocpush_post, f.phone) != 0 {
		t.Fatal("missing APNs key")
	}
}

func pushClaims(t *testing.T, key *ecdsa.PublicKey, auth, prefix string) map[string]any {
	token, ok := strings.CutPrefix(auth, prefix)
	parts := strings.Split(token, ".")
	if !ok || len(parts) != 3 {
		t.Fatal("missing JWT")
	}
	header, err := url64.DecodeString(parts[0])
	pushCheck(t, err)
	var meta struct{ Alg, Kid, Typ string }
	pushCheck(t, json.Unmarshal(header, &meta))
	if meta.Alg != "ES256" || (prefix == "bearer " && meta.Kid != "kid") || (prefix == "vapid t=" && meta.Typ != "JWT") {
		t.Fatal("invalid JWT header")
	}
	hash := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	sig, err := url64.DecodeString(parts[2])
	pushCheck(t, err)
	if len(sig) != 64 || !ecdsa.Verify(key, hash[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Fatal("invalid signature")
	}
	data, err := url64.DecodeString(parts[1])
	pushCheck(t, err)
	var claims map[string]any
	pushCheck(t, json.Unmarshal(data, &claims))
	return claims
}

func pushOpen(t *testing.T, key, nonce, data []byte) []byte {
	block, err := aes.NewCipher(key)
	pushCheck(t, err)
	gcm, err := cipher.NewGCM(block)
	pushCheck(t, err)
	plain, err := gcm.Open(nil, nonce, data, nil)
	pushCheck(t, err)
	return plain
}

func (d pushDelivery) openPhone(t *testing.T, key []byte) []byte {
	t.Helper()
	var sealed struct{ Enc string }
	pushCheck(t, json.Unmarshal(d.body, &sealed))
	payload, ok := strings.CutPrefix(sealed.Enc, "v1.")
	if !ok {
		t.Fatal("missing versioned APNs ciphertext")
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	pushCheck(t, err)
	if len(raw) < 28 {
		t.Fatal("short APNs ciphertext")
	}
	return pushOpen(t, key, raw[:12], raw[12:])
}

func (f *pushFixture) openWeb(t *testing.T, d pushDelivery) []byte {
	auth, key, ok := strings.Cut(d.header.Get("Authorization"), ", k=")
	if !ok || key != f.web.Config.PublicKey || d.header.Get("Content-Encoding") != "aes128gcm" || d.header.Get("TTL") != "2419200" {
		t.Fatal("Web Push headers")
	}
	pub, err := url64.DecodeString(key)
	pushCheck(t, err)
	vapid, err := ecdsa.ParseUncompressedPublicKey(f.apple.Curve, pub)
	pushCheck(t, err)
	claims := pushClaims(t, vapid, auth, "vapid t=")
	if claims["aud"] != "https://fcm.googleapis.com" || claims["sub"] != f.web.Config.Subject || time.Until(time.Unix(int64(claims["exp"].(float64)), 0).Add(-12*time.Hour)).Abs() > 30*time.Second {
		t.Fatal("VAPID claims")
	}
	b := d.body
	if len(b) < 103 || !bytes.Equal(b[16:21], []byte{0, 0, 16, 0, 65}) {
		t.Fatal("Web Push record")
	}
	peer, err := ecdh.P256().NewPublicKey(b[21:86])
	pushCheck(t, err)
	shared, err := f.browser.ECDH(peer)
	pushCheck(t, err)
	ikm, err := hkdf.Key(sha256.New, shared, make([]byte, 16), "WebPush: info\x00"+string(f.browser.PublicKey().Bytes())+string(peer.Bytes()), 32)
	pushCheck(t, err)
	cek, err := hkdf.Key(sha256.New, ikm, b[:16], "Content-Encoding: aes128gcm\x00", 16)
	pushCheck(t, err)
	nonce, err := hkdf.Key(sha256.New, ikm, b[:16], "Content-Encoding: nonce\x00", 12)
	pushCheck(t, err)
	plain := pushOpen(t, cek, nonce, b[86:])
	if len(plain) == 0 || plain[len(plain)-1] != 2 {
		t.Fatal("record delimiter")
	}
	return plain[:len(plain)-1]
}
