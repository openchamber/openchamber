package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOutboundConfirmation(t *testing.T) {
	directories := map[string]pageDirectory{}
	for _, id := range []string{"guest", "second"} {
		draft := loginPrepare(id, page64(pageRandom(18)), nil)
		var setup struct{ Head json.RawMessage }
		var head pageSignedHead
		var directory pageDirectory
		if draft == nil || json.Unmarshal(draft.body, &setup) != nil ||
			json.Unmarshal(pageJSON(pageObject{"heads": []json.RawMessage{setup.Head}}), &directory) != nil ||
			json.Unmarshal(pageBytes(directory.Heads[0].Bytes), &head) != nil {
			t.Fatal("signed directory")
		}
		directory.Incarnation = head.Incarnation
		directories[id] = directory
	}
	api := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/account":
			w.Write([]byte(`{"account":{"pageDelivery":true}}`))
		case "/v1/people":
			id, _, _ := strings.Cut(r.URL.Query().Get("email"), "@")
			w.Write(pageJSON(pageObject{"accountId": id, "deliveryAllowed": true, "keyspace": directories[id]}))
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(403)
		}
	}))
	defer api.Close()
	old := loginClient
	loginClient = api.Client()
	defer func() { loginClient = old }()

	for _, initial := range []string{"empty", "existing"} {
		for _, mode := range []string{"revoke", "owner", "device", "replace", "wrong-execution", "duplicate", "unknown", "conflict", "concurrent", "valid"} {
			t.Run(initial+"/"+mode, func(t *testing.T) {
				a := contactActivation(t)
				a.b.API, a.b.Relay = api.URL, api.URL
				activate := func() func() {
					a.binding = a.b
					revoke, ok := activateLease(&localPagesActive, localPagesSource{a, a, a})
					if !ok {
						t.Fatal("activate")
					}
					t.Cleanup(revoke)
					return revoke
				}
				revoke := activate()
				receive := func(id string, chain []string, incarnation string) {
					l, ok := pageAccountAcquire()
					if !ok {
						t.Fatal("lease")
					}
					defer l.Close()
					if !a.PagePinReceived(l, id, "Alice", chain, incarnation) {
						t.Fatal("receive")
					}
				}
				if initial == "existing" {
					h, chain, ok := directories["guest"].verify("guest")
					if !ok {
						t.Fatal("guest directory")
					}
					receive("guest", chain, h.Incarnation)
				}
				read := func() []byte {
					data, err := os.ReadFile(filepath.Join(a.config, "share-pages", "contacts.json"))
					if err != nil && !os.IsNotExist(err) {
						t.Fatal(err)
					}
					return data
				}
				before := read()
				recipients := []string{"guest@example.invalid", "second@example.invalid"}
				switch mode {
				case "duplicate":
					recipients[1] = "Alice <GUEST@example.invalid>"
				case "unknown":
					recipients[1] = "unknown@example.invalid"
				}
				body := string(pageJSON(pageObject{"sessionId": "ses_local", "callId": t.Name(), "execution": "confirmed",
					"input": pageObject{"title": "Page", "share": pageObject{"recipients": recipients}}}))
				draft := pageExchange(pageWire{"local-render", body})
				if (draft == nil) != (mode == "duplicate" || mode == "unknown") || !bytes.Equal(before, read()) {
					t.Fatal("wrong draft result or early enrollment")
				}
				execution := "confirmed"
				switch mode {
				case "revoke":
					revoke()
				case "owner":
					a.b.Account, a.b.Keyspace = "other", "acct:other"
					activate()
				case "device":
					a.b.Device = "replacement"
					activate()
				case "replace":
					activate()
				case "wrong-execution":
					execution = "other"
				case "conflict":
					// The inbox pinned a different second identity after lookup.
					receive("second", []string{page64(pageRandom(32))}, page64(pageRandom(16)))
					before = read()
				case "concurrent":
					receive("other", []string{page64(pageRandom(32))}, page64(pageRandom(16)))
				}
				valid := mode == "valid" || mode == "concurrent"
				if pageExchange(pageWire{"commit", execution}) != valid ||
					(pageExchange(pageWire{"current", body}) != nil) != valid ||
					pageExchange(pageWire{"commit", "confirmed"}) != false {
					t.Fatal("wrong commit, authority or replay")
				}
				after := read()
				if !valid {
					if !bytes.Equal(before, after) {
						t.Fatal("unsuccessful commit changed contacts")
					}
					return
				}
				var store contactStore
				if json.Unmarshal(after, &store) != nil {
					t.Fatal("missing contact book")
				}
				book := store.Accounts["owner"].Contacts
				if mode == "concurrent" && book["other"].Label != "Alice" {
					t.Fatal("commit discarded the intervening inbox update")
				}
				for id, directory := range directories {
					h, _, _ := directory.verify(id)
					row := book[id]
					if len(row.Emails) != 1 || row.Emails[0] != id+"@example.invalid" ||
						row.Head.Digest != h.Digest || row.Incarnation != h.Incarnation {
						t.Fatal("wrong committed recipient", id)
					}
				}
				if initial == "existing" && book["guest"].Label != "Alice" {
					t.Fatal("lost sender label")
				}
			})
		}
	}
}
