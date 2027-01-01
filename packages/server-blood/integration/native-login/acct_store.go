package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// openchamber-account.json and the avatars next to it, as store.ts keeps them.
type acctProfile struct {
	ID       string       `json:"id"`
	Email    string       `json:"email"`
	Verified bool         `json:"emailVerified"`
	Pending  *string      `json:"pendingEmail"`
	First    *string      `json:"firstName"`
	Last     *string      `json:"lastName"`
	Avatar   *string      `json:"avatarUrl"`
	Managed  *acctManaged `json:"managed"`
	Created  float64      `json:"createdAt"`
}
type acctManaged struct {
	ID   string `json:"orgId"`
	Name string `json:"orgName"`
}
type acctMachine struct {
	Instance *string  `json:"instanceId"`
	Server   *string  `json:"relayServerId"`
	Claim    string   `json:"relayClaim"`
	Beat     *float64 `json:"lastHeartbeatAt"`
	Epoch    *float64 `json:"accessEpoch"`
	Live     []string `json:"liveDeviceIds"`
	Push     *string  `json:"pushDevicesVersion"`
}
type acctAvatar struct {
	Source string `json:"sourceUrl"`
	Type   string `json:"contentType"`
}
type acctRow struct {
	API     string      `json:"apiUrl"`
	Account string      `json:"accountId"`
	Device  string      `json:"deviceId"`
	Site    string      `json:"siteUrl"`
	Token   string      `json:"token"`
	Profile acctProfile `json:"profile"`
	Avatar  *acctAvatar `json:"avatar"`
	Install *string     `json:"installId"`
	Signed  float64     `json:"signedInAt"`
	Checked float64     `json:"checkedAt"`
	Machine acctMachine `json:"machine"`
}
type acctPending struct {
	API   string  `json:"apiUrl"`
	Token string  `json:"token"`
	Since float64 `json:"since"`
}
type acctFile struct {
	Version  int           `json:"version"`
	Accounts []acctRow     `json:"accounts"`
	Pending  []acctPending `json:"pendingRevocations"`
}

const acctFileName = "openchamber-account.json"
const acctAvatarMax = 2 << 20

var acctAvatarTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true}

func acctURL(text string) bool {
	u, err := url.Parse(text)
	return err == nil && u.Scheme != "" && (u.Host != "" || u.Opaque != "")
}

func (s *acctShape) profile(v any) acctProfile {
	m := s.object(v)
	p := acctProfile{ID: s.filled(m, "id"), Email: s.filled(m, "email"), Pending: acctMaybe(m, "pendingEmail"),
		First: acctMaybe(m, "firstName"), Last: acctMaybe(m, "lastName"), Avatar: acctMaybe(m, "avatarUrl")}
	if acctLength(p.ID) > 80 || acctLength(p.Email) > 320 {
		s.fail()
	}
	p.Verified, _ = m["emailVerified"].(bool)
	p.Created, _ = m["createdAt"].(float64)
	if org, ok := m["managed"].(map[string]any); ok {
		id, a := org["orgId"].(string)
		name, b := org["orgName"].(string)
		if a && b {
			p.Managed = &acctManaged{id, name}
		}
	}
	return p
}

func (s *acctShape) token(m map[string]any, key string) string {
	token := s.text(m, key)
	if !strings.HasPrefix(token, "oc_app_") {
		s.fail()
	}
	return token
}

func (s *acctShape) numberOrNull(m map[string]any, key string) *float64 {
	v, found := m[key]
	if found && v == nil {
		return nil
	}
	n := s.number(m, key)
	return &n
}

func (s *acctShape) row(v any) acctRow {
	m := s.object(v)
	row := acctRow{API: s.filled(m, "apiUrl"), Account: s.filled(m, "accountId"), Device: s.filled(m, "deviceId"), Site: s.text(m, "siteUrl"),
		Token: s.token(m, "token"), Profile: s.profile(m["profile"]), Install: s.nullable(m, "installId"), Signed: s.number(m, "signedInAt"),
		Checked: s.number(m, "checkedAt"), Machine: acctMachine{Claim: "none", Live: []string{}}}
	if !acctURL(row.Site) {
		s.fail()
	}
	if avatar, found := m["avatar"]; !found {
		s.fail()
	} else if avatar != nil {
		a := s.object(avatar)
		row.Avatar = &acctAvatar{s.text(a, "sourceUrl"), s.text(a, "contentType")}
	}
	if machine, found := m["machine"]; found {
		h := s.object(machine)
		row.Machine = acctMachine{s.nullable(h, "instanceId"), s.nullable(h, "relayServerId"), s.text(h, "relayClaim"),
			s.numberOrNull(h, "lastHeartbeatAt"), s.numberOrNull(h, "accessEpoch"), s.texts(h, "liveDeviceIds"), s.nullable(h, "pushDevicesVersion")}
		if claim := row.Machine.Claim; claim != "none" && claim != "claimed" && claim != "conflict" {
			s.fail()
		}
	}
	return row
}

func acctEmpty() acctFile { return acctFile{1, []acctRow{}, []acctPending{}} }

func (r *acctRuntime) readFile() (file acctFile, unreadable bool) {
	raw, err := os.ReadFile(filepath.Join(r.dir, acctFileName))
	if os.IsNotExist(err) {
		return acctEmpty(), false
	}
	if err != nil {
		panic(err)
	}
	v, ok := acctParse(raw)
	s := &acctShape{bad: !ok}
	m := s.object(v)
	file = acctEmpty()
	if m["version"] != 1.0 {
		s.fail()
	}
	for _, item := range s.list(m["accounts"]) {
		file.Accounts = append(file.Accounts, s.row(item))
	}
	for _, item := range s.list(m["pendingRevocations"]) {
		p := s.object(item)
		file.Pending = append(file.Pending, acctPending{s.filled(p, "apiUrl"), s.token(p, "token"), s.number(p, "since")})
	}
	if s.bad {
		return acctEmpty(), true
	}
	return file, false
}

func (r *acctRuntime) read() acctFile {
	file, _ := r.readFile()
	return file
}

func (r *acctRuntime) update(change func(*acctFile)) {
	file, unreadable := r.readFile()
	change(&file)
	path := filepath.Join(r.dir, acctFileName)
	if err := os.MkdirAll(r.dir, 0777); err != nil {
		panic(err)
	}
	if unreadable {
		if err := os.Rename(path, fmt.Sprintf("%s.unreadable-%d", path, int64(acctNow()))); err != nil {
			panic(err)
		}
	}
	acctWrite(path, acctPretty(file))
}

func (r *acctRuntime) avatarPath(row acctRow) string {
	sum := sha256.Sum256([]byte(row.API + "\n" + row.Account))
	return filepath.Join(r.dir, "openchamber-account-avatars", hex.EncodeToString(sum[:])[:32])
}

func (r *acctRuntime) readAvatar(row acctRow) []byte {
	if row.Avatar == nil || !acctAvatarTypes[row.Avatar.Type] {
		return nil
	}
	raw, err := os.ReadFile(r.avatarPath(row))
	if err != nil {
		return nil
	}
	return raw
}

func (r *acctRuntime) writeAvatar(row acctRow, raw []byte) {
	path := r.avatarPath(row)
	err := os.MkdirAll(filepath.Dir(path), 0777)
	if err == nil {
		err = os.WriteFile(path, raw, 0600)
	}
	if err != nil {
		panic(err)
	}
}

func (r *acctRuntime) removeAvatar(row acctRow) {
	if err := os.Remove(r.avatarPath(row)); err != nil && !os.IsNotExist(err) {
		panic(err)
	}
}
