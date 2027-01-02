package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// Use a separate process because Go caches the OS trust roots on first use.
func TestPageRelayOrigin(t *testing.T) {
	if os.Getenv("OC_PAGE_TLS") != "1" {
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestPageRelayOrigin$")
		cmd.Env = []string{"OC_PAGE_TLS=1", "HOME=" + t.TempDir()}
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v %s", err, out)
		}
		return
	}
	dir := t.TempDir()
	signer, signing := testPair(t)
	_, encryption := testPair(t)
	if err := os.WriteFile(dir+"/"+pushIdentityFile, []byte(`{"signingKey":`+signing+`,"encryptionKey":`+encryption+`}`), 0600); err != nil {
		t.Fatal(err)
	}
	profile, err := os.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer profile.Close()
	home, err := profile.Stat()
	if err != nil {
		t.Fatal(err)
	}
	place := home.Sys().(*syscall.Stat_t)
	id := page64(pageRandom(16))
	var mu sync.Mutex
	var closed, foreign = false, true
	var blob []byte
	var meta struct{ AuthHash string }
	relay := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		switch r.URL.Path {
		case "/w":
			blob, _ = io.ReadAll(r.Body)
			if json.Unmarshal(pageBytes(r.Header.Get("X-OpenChamber-Share")), &meta) != nil || len(meta.AuthHash) != 43 || bytes.Contains(blob, []byte("<p>Private</p>")) {
				t.Error("unsealed upload or invalid access metadata")
			}
			origin := "https://" + r.Host
			if foreign {
				origin = "http://other.invalid"
			}
			w.Write(pageJSON(pageObject{"id": id, "url": origin + "/w/" + id}))
		case "/p/" + id + "/open":
			var proof struct{ Auth string }
			if closed {
				w.WriteHeader(410)
				w.Write([]byte(`{"status":"cancelled"}`))
			} else if json.NewDecoder(r.Body).Decode(&proof) != nil || publicationHash(pageBytes(proof.Auth)) != meta.AuthHash {
				w.WriteHeader(403)
				w.Write([]byte(`{"status":"open","error":"wrong-pin"}`))
			} else {
				w.Write(blob)
			}
		case "/p/" + id + "/close":
			closed = true
			w.Write(pageJSON(pageObject{"id": id, "status": "cancelled", "closed": true}))
		default:
			t.Error("unexpected relay request")
			w.WriteHeader(404)
		}
	}))
	defer relay.Close()
	t.Setenv("SSL_CERT_FILE", dir+"/fixture.pem")
	if err := os.WriteFile(os.Getenv("SSL_CERT_FILE"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: relay.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	frame := relayFrame{Op: "publication", Root: dir, Dev: uint64(place.Dev), Ino: place.Ino, ServerID: relayIdentity(signer), Path: relay.URL, Content: "absent",
		Body: pageJSON(pageObject{"action": "create", "access": "pin", "document": pageObject{"v": 1, "html": "<p>Private</p>"}})}
	reply, err := relayCall(int(profile.Fd()), frame)
	mu.Lock()
	compensated := closed
	foreign, closed = false, false
	id = page64(pageRandom(16))
	mu.Unlock()
	var refused publicationFailure
	if err != nil || json.Unmarshal(reply, &refused) != nil || refused.Failure == "" || bytes.Contains(reply, []byte("key")) || !compensated {
		t.Fatal("foreign viewer link retained or returned with the page key")
	}
	reply, err = relayCall(int(profile.Fd()), frame)
	var link publicationPacket
	if err != nil || json.Unmarshal(reply, &link) != nil || link.ID != id || len(link.Pin) != 6 {
		t.Fatal("private link missing")
	}
	open := func(pin string) pageObject {
		t.Helper()
		viewer := relayFrame{Op: "publication", Path: relay.URL, Content: "absent", Body: pageJSON(pageObject{
			"action": "open", "id": id, "access": "pin", "key": link.Key, "pin": pin,
		})}
		data, err := relayCall(-1, viewer)
		var result pageObject
		if err != nil || json.Unmarshal(data, &result) != nil {
			t.Fatal("viewer request failed")
		}
		return result
	}
	wrong := "000000"
	if link.Pin == wrong {
		wrong = "000001"
	}
	if row := open(wrong); row["httpStatus"] != 403.0 || row["error"] != "wrong-pin" || row["document"] != nil || row["secrets"] != nil {
		t.Fatal("wrong PIN opened the page")
	}
	row := open(link.Pin)
	if row["document"].(pageObject)["html"] != "<p>Private</p>" || row["secrets"].(pageObject)["pin"] != nil {
		t.Fatal("reader lost content or retained PIN")
	}
	frame.Body = pageJSON(pageObject{"action": "revoke", "id": id})
	if _, err := relayCall(int(profile.Fd()), frame); err != nil {
		t.Fatal("revoke")
	}
	if row := open(link.Pin); row["status"] != "cancelled" || row["document"] != nil {
		t.Fatal("new reader opened revoked link")
	}
}

// Each process has its own unlocked identity and the public directory only.
type pageDevice struct {
	pageAccount
	pageContactSource
	sign *ecdsa.PrivateKey
	enc  *ecdh.PrivateKey
}

func (d *pageDevice) Sign(msg []byte) ([]byte, bool)   { return loginSignature(d.sign, msg), true }
func (d *pageDevice) EncryptionPublic() ([]byte, bool) { return d.enc.PublicKey().Bytes(), true }
func (d *pageDevice) Derive(raw []byte) ([]byte, bool) {
	pub, err := ecdh.P256().NewPublicKey(raw)
	if err != nil {
		return nil, false
	}
	key, err := d.enc.ECDH(pub)
	return key, err == nil
}

func (d *pageDevice) Relay(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, d.b.Relay+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("X-Fixture-Account", d.b.Account)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	return res.StatusCode, data, err
}

type pagePeers struct {
	managedPages
	Heads map[string]pageHead
}

func (p *pagePeers) Directory(proof pageProof, email, account string, send bool) (pageHead, bool) {
	if email != "" {
		account = strings.TrimSuffix(email, "@example.invalid")
	}
	h, ok := p.Heads[account]
	if email != "" {
		h.chain = []string{h.Root, h.Digest}
	}
	if ok && !send && proof.SessionID == "" && proof.Account != account {
		h.confirmSender = p.senderConfirmation(proof, account, []string{h.Root, h.Digest}, h.Incarnation)
	}
	return h, ok
}

type pagePeerInput struct {
	Base, Name string
	Keys       loginKeys
	Heads      map[string]pageHead
}

func (in pagePeerInput) start(t *testing.T) (*pageDevice, string) {
	h := in.Heads[in.Name]
	enc, sign, ok := in.Keys.open()
	if !ok {
		t.Fatal("device keys")
	}
	d := &pageDevice{enc: enc, sign: sign}
	d.done = make(chan struct{})
	d.b = accountBinding{API: "https://api.invalid", Relay: in.Base, Account: in.Name, Device: in.Keys.Device,
		Machine: "host", Credential: "fixture", Generation: "1", Inode: 1, Keyspace: "acct:" + in.Name,
		Root: h.Root, Digest: h.Digest, Incarnation: h.Incarnation}
	d.grant = pageGrant{Account: in.Name, Client: "client", Method: "account-grant", Revision: "1"}
	dir := t.TempDir()
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	st := info.Sys().(*syscall.Stat_t)
	d.b.Inode = st.Ino
	empty := page64(pageHash(nil))
	s := &loginSession{b: d.b, token: page64(pageRandom(32)), snapshot: loginFiles{
		path: dir, dev: uint64(st.Dev), ino: st.Ino, accounts: empty, keys: empty,
	}}
	s.arm(time.Now().UnixMilli())
	t.Cleanup(s.Lock)
	d.pageContactSource = &activation{loginSession: s, binding: d.b, config: dir, info: info}
	revoke, ok := accountActivate(d)
	if !ok {
		t.Fatal("account activation")
	}
	t.Cleanup(revoke)
	old := pageAuthority
	t.Cleanup(func() { pageAuthority = old })
	pageAuthority = &pagePeers{managedPages{committed: make(map[pageCall]pageBinding)}, in.Heads}
	return d, filepath.Join(dir, "share-pages", "contacts.json")
}

func pageStep(t *testing.T, op string, input any) pageObject {
	t.Helper()
	out := pageExchange(pageWire{op, string(pageJSON(input))})
	row, ok := out.(pageObject)
	if !ok {
		t.Fatalf("%s failed", op)
	}
	return row
}

func TestPrivatePageReader(t *testing.T) {
	if os.Getenv("OC_PAGE_READER") != "1" {
		t.Skip("child of TestPrivatePages")
	}
	var peer pagePeerInput
	if json.NewDecoder(os.Stdin).Decode(&peer) != nil {
		t.Fatal("reader fixture")
	}
	device, contacts := peer.start(t)
	rows, ok := pageExchange(pageWire{"inbox", string(pageJSON(pageObject{"base": peer.Base}))}).([]pageObject)
	if !ok || len(rows) != 1 {
		t.Fatal("expected one addressed page")
	}
	item := rows[0]
	if peer.Name == "cancel" {
		if item["status"] != "cancelled" || pageExchange(pageWire{"receive", string(pageJSON(item))}) != nil {
			t.Fatal("revoked page opened")
		}
		return
	}
	if peer.Name == "invalid" {
		if pageExchange(pageWire{"receive", string(pageJSON(item))}) != nil {
			t.Fatal("invalid signed document opened")
		}
		if _, err := os.Stat(contacts); !os.IsNotExist(err) {
			t.Fatal("invalid signed document changed sender trust")
		}
		return
	}
	pages := pageAuthority.(*pagePeers)
	proof, ok := pages.Identity()
	if !ok {
		t.Fatal("missing recipient identity")
	}
	sender, ok := pages.Directory(proof, "", "owner", false)
	if !ok || sender.confirmSender == nil {
		t.Fatal("missing sender confirmation")
	}
	revoke, ok := accountActivate(device)
	if !ok {
		t.Fatal("new login generation")
	}
	t.Cleanup(revoke)
	if sender.confirmSender("owner") {
		t.Fatal("stale login pinned a contact")
	}
	if _, err := os.Stat(contacts); !os.IsNotExist(err) {
		t.Fatal("lookup or stale confirmation changed sender trust")
	}
	doc := pageStep(t, "receive", item)
	lease, ok := pageAccountAcquire()
	if !ok {
		t.Fatal("missing recipient lease")
	}
	defer lease.Close()
	if !device.PagePin(lease, "owner", []string{sender.Root, sender.Digest}, sender.Incarnation) {
		t.Fatal("verified first delivery did not pin the sender")
	}
	if doc["html"] != "<p>Private question</p>" {
		t.Fatal("missing document")
	}
	row := doc["row"].(pageObject)
	row["input"] = pageObject{"summary": "Private reply"}
	if pageStep(t, "reply", row)["status"] != "answered" {
		t.Fatal("answer rejected")
	}
}

func TestPrivatePages(t *testing.T) {
	var mu sync.Mutex
	shares := map[string]pageObject{}
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		who := r.Header.Get("X-Fixture-Account")
		body, _ := io.ReadAll(r.Body)
		if bytes.Contains(body, []byte("Private question")) || bytes.Contains(body, []byte("Private reply")) {
			t.Error("plaintext on relay")
		}
		write := func(v any) { w.Write(pageJSON(v)) }
		switch r.Method + " " + r.URL.Path {
		case "POST /a":
			var data pageObject
			if who != "owner" || json.Unmarshal(body, &data) != nil {
				break
			}
			id := data["shareId"].(string)
			data["fromAccountId"], data["status"] = who, "open"
			shares[id] = data
			write(pageObject{"shareId": id, "expiresAt": data["expiresAt"]})
			return
		case "GET /a/inbox":
			var inbox []pageObject
			for id, s := range shares {
				if s["recipientAccountId"] == who {
					inbox = append(inbox, pageObject{"shareId": id, "fromAccountId": "owner", "status": s["status"]})
				}
			}
			write(pageObject{"shares": inbox})
			return
		}
		id := strings.Split(strings.TrimPrefix(r.URL.Path, "/a/"), "/")[0]
		s := shares[id]
		if s == nil {
			http.NotFound(w, r)
			return
		}
		switch {
		case r.Method == "GET" && r.URL.Path == "/a/"+id && s["recipientAccountId"] == who:
			if s["status"] != "open" {
				w.WriteHeader(410)
				write(pageObject{"status": s["status"]})
				return
			}
			s["wrap"] = s["wraps"].(pageObject)["device-"+who]
			delete(s, "wraps")
			write(s)
		case r.Method == "POST" && r.URL.Path == "/a/"+id+"/answer" && s["recipientAccountId"] == who && s["status"] == "open":
			s["answer"], s["status"] = json.RawMessage(body), "answered"
			write(pageObject{"ok": true})
		case r.Method == "POST" && r.URL.Path == "/a/"+id+"/close" && who == "owner" && string(body) == `{"ifUnanswered":true}`:
			state := pageObject{"shareId": id, "status": "cancelled"}
			if s["status"] == "answered" {
				state["status"], state["answer"] = "answered", s["answer"]
				w.WriteHeader(409)
				write(pageObject{"error": "answered", "state": state})
				return
			}
			s["status"] = "cancelled"
			write(state)
		default:
			w.WriteHeader(403)
		}
	}))
	defer relay.Close()
	heads := map[string]pageHead{}
	keys := map[string]loginKeys{}
	for _, name := range []string{"owner", "cancel", "reply", "invalid"} {
		enc, sign, ok := loginGenerate()
		if !ok {
			t.Fatal("generate keys")
		}
		device := "device-" + name
		keys[name] = loginKeys{Device: device, Enc: enc, Sign: sign}
		heads[name] = pageHead{Account: name, Root: page64(pageRandom(32)), Digest: page64(pageRandom(32)), Incarnation: page64(pageRandom(16)),
			Devices: map[string]struct{ Enc, Sign []byte }{device: {pageBytes(enc.Public), pageBytes(sign.Public)}}}
	}
	owner, contacts := pagePeerInput{relay.URL, "owner", keys["owner"], heads}.start(t)
	const session = "ses_sender"
	request := pageObject{"sessionId": session, "callId": "call", "execution": "run", "client": "client", "owner": "owner", "device": "sender",
		"input": pageObject{"title": "Question", "share": pageObject{"recipients": []string{"Cancelled <cancel@example.invalid>", "Yulia <reply@example.invalid>", "Invalid <invalid@example.invalid>"}}}}
	pageStep(t, "render", request)
	owner.grant.Revision = "2"
	if pageExchange(pageWire{"commit", "run"}) != false {
		t.Fatal("replacement grant confirmed the original proposal")
	}
	if _, err := os.Stat(contacts); !os.IsNotExist(err) {
		t.Fatal("superseded grant enrolled recipients")
	}
	draft := pageStep(t, "render", request)
	if pageExchange(pageWire{"commit", "run"}) != true {
		t.Fatal("commit")
	}
	packets := map[string]pagePacket{}
	for _, row := range draft["recipients"].([]pageObject) {
		address := row["address"].(pageAddress)
		packet := pagePacket{SessionID: session, CallID: "call", Address: address, Want: true, Deadline: draft["expiresAt"].(int64),
			Document: json.RawMessage(`{"v":1,"html":"<p>Private question</p>","title":"Question"}`)}
		if address.AccountID == "invalid" {
			packet.Document = json.RawMessage(`{"v":1,"html":"  ","title":"Question"}`)
		}
		seal, ok := pageExchange(pageWire{"seal", string(pageJSON(packet))}).(pageSeal)
		if !ok {
			t.Fatal("seal")
		}
		packet.Seal = seal
		if pageExchange(pageWire{"post", string(pageJSON(packet))}) != true {
			t.Fatal("upload")
		}
		packets[address.AccountID] = packet
	}
	for range 2 {
		if pageStep(t, "withdraw", packets["cancel"])["status"] != "cancelled" {
			t.Fatal("withdraw")
		}
	}
	for _, name := range []string{"cancel", "invalid", "reply"} {
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestPrivatePageReader$")
		cmd.Env = []string{"OC_PAGE_READER=1", "HOME=" + t.TempDir()}
		cmd.Stdin = bytes.NewReader(pageJSON(pagePeerInput{relay.URL, name, keys[name], heads}))
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%s: %v %s", name, err, out)
		}
	}
	answer := pageStep(t, "withdraw", packets["reply"])
	if answer["status"] != "answered" || answer["answer"].(pageObject)["summary"] != "Private reply" {
		t.Fatal("withdraw discarded a committed answer")
	}
	// Pass only the verified synthetic fixture to Blood, never a seal or key.
	recipient := draft["recipients"].([]pageObject)[1]
	if recipient["label"] != "Yulia" || recipient["address"].(pageAddress).AccountID != "reply" {
		t.Fatal("answer attributed to the wrong recipient")
	}
	t.Logf("OC_PAGE_REPLY=%s", pageJSON(pageObject{
		"group":     pageObject{"sessionId": session, "callId": packets["reply"].CallID, "title": draft["title"]},
		"recipient": pageObject{"recipientId": recipient["recipientId"], "label": recipient["label"]},
		"state":     answer,
	}))
}
