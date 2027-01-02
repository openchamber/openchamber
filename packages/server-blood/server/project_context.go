// Notes, todos, plans and setup of a project, stored and worded the way
// packages/web/server/lib/project-context and lib/projects do it. One call
// at a time: every save reads, changes and writes whole files.
package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"ocplace/plat"
)

type pcObject = map[string]any
type pcCall struct {
	knowledge  string
	Route      int
	Profile    string
	Id         string
	Storage    string // whose folder holds the personal entries
	Shared     bool   // other checkouts use the same folder
	Session    string
	Item, Body string
}

// What a handler of the old server threw. Without a status the words decide.
type pcError struct {
	status  int
	message string
	code    string
}

func (e *pcError) Error() string { return e.message }
func pcFail(status int, format string, args ...any) error {
	return &pcError{status: status, message: fmt.Sprintf(format, args...)}
}

var pcID = regexp.MustCompile(`^[a-zA-Z0-9._:-]+$`)
var pcFile = regexp.MustCompile(`^[a-zA-Z0-9._-]+\.md$`)
var pcLock sync.Mutex
var pcSwitches = map[string]int{}
var pcRun = pcRandom()

const pcPlanBytes = 800000

func pcRandom() string {
	var b [4]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func pcUUID() string {
	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func pcString(v any) string { s, _ := v.(string); return s }

// String.prototype.trim
func pcSpace(r rune) bool { return r == 0xfeff || r != 0x85 && unicode.IsSpace(r) }
func pcTrim(v any) string { return strings.TrimFunc(pcString(v), pcSpace) }

// slice(0, n) counts UTF-16 units. Half a pair stays as its three bytes, and
// pcQuote writes it the way JSON.stringify does.
func pcClip(s string, n int) string {
	for i := 0; i < len(s); {
		r, size := utf8.DecodeRuneInString(s[i:])
		if r == utf8.RuneError && size == 1 && s[i] == 0xed {
			size = 3
		}
		n--
		if r > 65535 {
			if n == 0 {
				high, _ := utf16.EncodeRune(r)
				return s[:i] + string([]byte{0xed, 0x80 | byte(high>>6)&63, 0x80 | byte(high)&63})
			}
			n--
		}
		if n < 0 {
			return s[:i]
		}
		i += size
	}
	return s
}

func pcUnits(s string) int {
	n := 0
	for i, r := range s {
		// The last two bytes of a half are no characters of their own.
		if r == utf8.RuneError && s[i]&0xc0 == 0x80 {
			continue
		}
		n++
		if r > 65535 {
			n++
		}
	}
	return n
}

// A finite number of zero or more.
func pcStamp(v any) (json.Number, bool) {
	n, ok := v.(json.Number)
	f, err := n.Float64()
	if !ok || err != nil || f < 0 {
		return "", false
	}
	return pcNumber(f), true
}

func pcNumber(f float64) json.Number {
	if f == 0 {
		return "0"
	}
	if size := math.Abs(f); size >= 1e-6 && size < 1e21 {
		return json.Number(strconv.FormatFloat(f, 'f', -1, 64))
	}
	text := strconv.FormatFloat(f, 'e', -1, 64)
	return json.Number(strings.NewReplacer("e-0", "e-", "e+0", "e+").Replace(text))
}

func pcNow() json.Number { return json.Number(strconv.FormatInt(parityNow().UnixMilli(), 10)) }

// JSON.parse, with the words of its errors.
func pcParse(raw []byte) (any, error) {
	if message := pcSyntax(string(raw)); message != "" {
		return nil, pcFail(0, "%s", message)
	}
	halves := pcHalves(raw)
	d := json.NewDecoder(bytes.NewReader(halves))
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, pcFail(0, "%s", err)
	}
	if len(halves) != len(raw) {
		v = pcWhole(v)
	}
	return v, nil
}

// Go reads half of a surrogate pair as U+FFFD and JavaScript keeps it. Until
// the text is read, a half waits as a character of the last private plane.
const pcHalf = 0x10f800

func pcHalves(raw []byte) []byte {
	if !bytes.Contains(raw, []byte(`\ud`)) && !bytes.Contains(raw, []byte(`\uD`)) {
		return raw
	}
	unit := func(at int) int {
		if at+6 > len(raw) || raw[at] != '\\' || raw[at+1] != 'u' {
			return 0
		}
		n, _ := strconv.ParseUint(string(raw[at+2:at+6]), 16, 16)
		return int(n)
	}
	var out []byte
	for i := 0; i < len(raw); {
		if raw[i] != '\\' {
			out = append(out, raw[i])
			i++
			continue
		}
		size := 2
		if n := unit(i); n >= 0xd800 && n < 0xe000 {
			size = 6
			if next := unit(i + 6); n < 0xdc00 && next >= 0xdc00 && next < 0xe000 {
				size = 12
			} else {
				out = utf8.AppendRune(out, rune(pcHalf+n-0xd800))
				i += size
				continue
			}
		}
		out = append(out, raw[i:min(i+size, len(raw))]...)
		i += size
	}
	return out
}

func pcWhole(v any) any {
	text := func(s string) string {
		var b strings.Builder
		for _, r := range s {
			if r >= pcHalf {
				n := 0xd800 + int(r-pcHalf)
				b.Write([]byte{0xed, 0x80 | byte(n>>6)&63, 0x80 | byte(n)&63})
			} else {
				b.WriteRune(r)
			}
		}
		return b.String()
	}
	switch v := v.(type) {
	case string:
		return text(v)
	case []any:
		for i := range v {
			v[i] = pcWhole(v[i])
		}
	case pcObject:
		out := pcObject{}
		for key, item := range v {
			out[text(key)] = pcWhole(item)
		}
		return out
	}
	return v
}

func pcSyntax(raw string) string {
	if json.Valid([]byte(raw)) {
		return ""
	}
	at, words := 0, ""
	fail := func(message string) bool {
		if words != "" {
			return false
		}
		text := []rune(raw)
		pos := utf8.RuneCountInString(raw[:at])
		if message != "" {
			line, column := 1, 1
			for _, r := range text[:pos] {
				column++
				if r == '\n' {
					line, column = line+1, 1
				}
			}
			words = fmt.Sprintf("%s in JSON at position %d (line %d column %d)", message, pos, line, column)
			return false
		}
		if pos == len(text) {
			words = "Unexpected end of JSON input"
			return false
		}
		from, to, before, after := 0, len(text), "", ""
		if len(text) > 20 {
			if pos >= 10 {
				from, before = pos-10, "..."
			}
			if pos < len(text)-10 {
				to, after = pos+10, "..."
			}
		}
		words = fmt.Sprintf(`Unexpected token '%c', %s"%s"%s is not valid JSON`, text[pos], before, string(text[from:to]), after)
		return false
	}
	peek := func() byte {
		for at < len(raw) && strings.IndexByte(" \t\r\n", raw[at]) >= 0 {
			at++
		}
		if at == len(raw) {
			return 0
		}
		return raw[at]
	}
	text := func() bool {
		for at++; at < len(raw); at++ {
			switch c := raw[at]; {
			case c == '"':
				at++
				return true
			case c < 32:
				return fail("Bad control character in string literal")
			case c == '\\':
				at++
				if at == len(raw) {
					return fail("Unterminated string")
				}
				if raw[at] != 'u' {
					if strings.IndexByte(`"\/bfnrt`, raw[at]) < 0 {
						return fail("Bad escaped character")
					}
					continue
				}
				for i := 0; i < 4; i++ {
					at++
					if at == len(raw) || strings.IndexByte("0123456789abcdefABCDEF", raw[at]) < 0 {
						return fail("Bad Unicode escape")
					}
				}
			}
		}
		return fail("Unterminated string")
	}
	digits := func() bool {
		from := at
		for at < len(raw) && raw[at] >= '0' && raw[at] <= '9' {
			at++
		}
		return at > from
	}
	var value func() bool
	value = func() bool {
		switch c := peek(); {
		case c == '"':
			return text()
		case c == '{':
			at++
			for first := true; ; first = false {
				c := peek()
				if first && c == '}' {
					at++
					return true
				}
				if c != '"' {
					if first {
						return fail("Expected property name or '}'")
					}
					return fail("Expected double-quoted property name")
				}
				if !text() {
					return false
				}
				if peek() != ':' {
					return fail("Expected ':' after property name")
				}
				at++
				if !value() {
					return false
				}
				if c = peek(); c != ',' && c != '}' {
					return fail("Expected ',' or '}' after property value")
				}
				at++
				if c == '}' {
					return true
				}
			}
		case c == '[':
			at++
			if peek() == ']' {
				at++
				return true
			}
			for {
				if !value() {
					return false
				}
				c := peek()
				if c != ',' && c != ']' {
					return fail("Expected ',' or ']' after array element")
				}
				at++
				if c == ']' {
					return true
				}
			}
		case c == '-' || c >= '0' && c <= '9':
			if c == '-' {
				at++
				if at == len(raw) || raw[at] < '0' || raw[at] > '9' {
					return fail("No number after minus sign")
				}
			}
			if raw[at] == '0' {
				at++
				if at < len(raw) && raw[at] >= '0' && raw[at] <= '9' {
					return fail("Unexpected number")
				}
			} else {
				digits()
			}
			if at < len(raw) && raw[at] == '.' {
				at++
				if !digits() {
					return fail("Unterminated fractional number")
				}
			}
			if at < len(raw) && (raw[at] == 'e' || raw[at] == 'E') {
				at++
				if at < len(raw) && (raw[at] == '+' || raw[at] == '-') {
					at++
				}
				if !digits() {
					return fail("Exponent part is missing a number")
				}
			}
			return true
		}
		for _, word := range []string{"true", "false", "null"} {
			if at < len(raw) && raw[at] == word[0] {
				for i := 0; i < len(word); i++ {
					if at == len(raw) || raw[at] != word[i] {
						return fail("")
					}
					at++
				}
				return true
			}
		}
		return fail("")
	}
	if value() && at < len(raw) && peek() != 0 {
		fail("Unexpected non-whitespace character after JSON")
		words = strings.Replace(words, " in JSON at", " at", 1)
	}
	return words
}

// The words of a Node file error.
func pcNode(err error, call, path string) error {
	var code syscall.Errno
	if !errors.As(err, &code) {
		return err
	}
	names := map[syscall.Errno]string{syscall.ENOENT: "ENOENT: no such file or directory", syscall.EACCES: "EACCES: permission denied",
		syscall.EPERM: "EPERM: operation not permitted", syscall.ENOTDIR: "ENOTDIR: not a directory", syscall.ELOOP: "ELOOP: too many symbolic links encountered",
		syscall.EISDIR: "EISDIR: illegal operation on a directory", syscall.ENAMETOOLONG: "ENAMETOOLONG: name too long", syscall.EEXIST: "EEXIST: file already exists",
		syscall.EROFS: "EROFS: read-only file system", syscall.ENOSPC: "ENOSPC: no space left on device"}
	name := names[code]
	if name == "" {
		name = code.Error()
	}
	if code == syscall.EISDIR && call == "open" {
		return pcFail(0, "%s, read", name)
	}
	return pcFail(0, "%s, %s '%s'", name, call, path)
}

func pcGone(err error) bool { return errors.Is(err, syscall.ENOENT) }

// The same order of fields as the old server wrote, so a file that lives in a
// repository does not change as a whole when a teammate saves it.
var pcOrder = strings.Fields("version projectId id sessionId messageId linkedAt file path type body text name title command icon completed createdAt updatedAt " +
	"autoOpenUrl openUrl desktopOpenSshForward platforms runIn source pinned shared origin planId dependsOn progress done total session hash trustedAt trusted " +
	"trust setupWorktree setupWorktreeWait teardownWorktree note plan notes todos plans planSessions notesTodosStore sharedPlansDir sharedPlansError context raw error code")

func pcQuote(b *bytes.Buffer, s string) {
	b.WriteByte('"')
	for i := 0; i < len(s); {
		c := s[i]
		switch {
		case c == '"' || c == '\\':
			b.WriteByte('\\')
			b.WriteByte(c)
		case c < 32:
			if at := strings.IndexByte("\b\t\n\f\r", c); at >= 0 {
				b.WriteString(`\` + "btnfr"[at:at+1])
			} else {
				fmt.Fprintf(b, `\u%04x`, c)
			}
		case c == 0xed && i+2 < len(s) && s[i+1] >= 0xa0:
			fmt.Fprintf(b, `\u%04x`, 0xd000|int(s[i+1]&63)<<6|int(s[i+2]&63))
			i += 2
		case c < utf8.RuneSelf:
			b.WriteByte(c)
		default:
			r, size := utf8.DecodeRuneInString(s[i:])
			b.WriteRune(r)
			i += size - 1
		}
		i++
	}
	b.WriteByte('"')
}

func pcWrite(b *bytes.Buffer, v any) {
	switch v := v.(type) {
	case pcObject:
		keys := slices.Collect(maps.Keys(v))
		place := func(key string) int {
			if key == "updatedAt" && v["file"] != nil {
				key = "shared"
			}
			if i := slices.Index(pcOrder, key); i >= 0 {
				return i
			}
			return len(pcOrder)
		}
		slices.SortFunc(keys, func(a, b string) int {
			if d := place(a) - place(b); d != 0 {
				return d
			}
			return strings.Compare(a, b)
		})
		b.WriteByte('{')
		for i, key := range keys {
			if i > 0 {
				b.WriteByte(',')
			}
			pcQuote(b, key)
			b.WriteByte(':')
			pcWrite(b, v[key])
		}
		b.WriteByte('}')
	case []any:
		b.WriteByte('[')
		for i, item := range v {
			if i > 0 {
				b.WriteByte(',')
			}
			pcWrite(b, item)
		}
		b.WriteByte(']')
	case string:
		pcQuote(b, v)
	case json.RawMessage:
		b.Write(v)
	default:
		raw, _ := json.Marshal(v)
		b.Write(raw)
	}
}

func pcCompact(v any) []byte {
	var b bytes.Buffer
	pcWrite(&b, v)
	return b.Bytes()
}

func pcPretty(v any) []byte {
	var b bytes.Buffer
	json.Indent(&b, pcCompact(v), "", "  ")
	return b.Bytes()
}

// A file whose other owners' fields keep their place and text.
type pcDoc struct {
	keys   []string
	values map[string]json.RawMessage
}

func (d *pcDoc) has(key string) bool { _, ok := d.values[key]; return ok }
func (d *pcDoc) get(key string) any {
	if !d.has(key) {
		return nil
	}
	v, _ := pcParse(d.values[key])
	return v
}
func (d *pcDoc) set(key string, value any) {
	if d.values == nil {
		d.values = map[string]json.RawMessage{}
	}
	if !d.has(key) {
		d.keys = append(d.keys, key)
	}
	d.values[key] = pcCompact(value)
}
func (d *pcDoc) remove(key string) {
	if d.has(key) {
		delete(d.values, key)
		d.keys = slices.DeleteFunc(d.keys, func(k string) bool { return k == key })
	}
}
func (d *pcDoc) only(keep func(string) bool) *pcDoc {
	out := &pcDoc{values: map[string]json.RawMessage{}}
	for _, key := range d.keys {
		if keep(key) {
			out.keys = append(out.keys, key)
			out.values[key] = d.values[key]
		}
	}
	return out
}
func (d *pcDoc) pretty() []byte {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, key := range d.keys {
		if i > 0 {
			b.WriteByte(',')
		}
		pcQuote(&b, key)
		b.WriteByte(':')
		b.Write(d.values[key])
	}
	b.WriteByte('}')
	var out bytes.Buffer
	json.Indent(&out, b.Bytes(), "", "  ")
	return out.Bytes()
}

// The fields of an object in their order, nil for any other JSON value.
func pcDocument(raw []byte) (*pcDoc, error) {
	if message := pcSyntax(string(raw)); message != "" {
		return nil, pcFail(0, "%s", message)
	}
	doc := &pcDoc{values: map[string]json.RawMessage{}}
	d := json.NewDecoder(bytes.NewReader(raw))
	if t, _ := d.Token(); t != json.Delim('{') {
		return nil, nil
	}
	for d.More() {
		t, _ := d.Token()
		key := pcString(t)
		var value json.RawMessage
		if err := d.Decode(&value); err != nil {
			return nil, err
		}
		if !doc.has(key) {
			doc.keys = append(doc.keys, key)
		}
		doc.values[key] = value
	}
	return doc, nil
}

func pcReadFile(path string) ([]byte, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return bytes.ToValidUTF8(raw, []byte("\uFFFD")), nil
}

// Where a write through links lands. Missing ends are fine.
func pcTarget(path string) (string, error) {
	for hops := 0; hops <= 40; hops++ {
		real, err := filepath.EvalSymlinks(path)
		if err == nil || !errors.Is(err, fs.ErrNotExist) {
			return real, err
		}
		link, err := os.Readlink(path)
		if err != nil {
			dir, err := pcTarget(filepath.Dir(path))
			return filepath.Join(dir, filepath.Base(path)), err
		}
		if !filepath.IsAbs(link) {
			link = filepath.Join(filepath.Dir(path), link)
		}
		path = link
	}
	return "", pcFail(0, "Too many symbolic links: %s", path)
}

// Whole files only: a stopped server leaves the old one or the new one.
func pcReplace(path string, raw []byte, follow bool) error {
	target, mode := path, fs.FileMode(0666)
	keep := false
	if follow {
		var err error
		if target, err = pcTarget(path); err != nil {
			return pcNode(err, "realpath", path)
		}
		if info, err := os.Lstat(target); err == nil {
			if !info.Mode().IsRegular() {
				return pcFail(0, "Expected a regular JSON file: %s", target)
			}
			keep, mode = true, info.Mode().Perm()
		} else if !pcGone(err) {
			return pcNode(err, "lstat", target)
		}
	}
	if err := os.MkdirAll(filepath.Dir(target), 0777); err != nil {
		return pcNode(err, "mkdir", filepath.Dir(target))
	}
	temp := fmt.Sprintf("%s.tmp-%d-%d-%s", target, os.Getpid(), parityNow().UnixMilli(), pcRandom())
	f, err := os.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return pcNode(err, "open", temp)
	}
	_, err = f.Write(raw)
	if err == nil && keep {
		err = f.Chmod(mode)
	}
	if err == nil {
		err = f.Sync()
	}
	if closed := f.Close(); err == nil {
		err = closed
	}
	if err == nil {
		err = os.Rename(temp, target)
	}
	if err != nil {
		os.Remove(temp)
		return pcNode(err, "open", target)
	}
	return nil
}

// The lock file both servers put beside a setup they change.
func pcHold(path string) (func(), error) {
	lock := path + ".lock"
	if err := os.MkdirAll(filepath.Dir(path), 0777); err != nil {
		return nil, pcNode(err, "mkdir", filepath.Dir(path))
	}
	for until := parityNow().Add(10 * time.Second); parityNow().Before(until); time.Sleep(20 * time.Millisecond) {
		f, err := os.OpenFile(lock, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0666)
		if err == nil {
			fmt.Fprintf(f, `{"pid":%d,"at":%d}`, os.Getpid(), parityNow().UnixMilli())
			f.Close()
			return func() { os.Remove(lock) }, nil
		}
		if !errors.Is(err, fs.ErrExist) {
			return nil, pcNode(err, "open", lock)
		}
		raw, _ := os.ReadFile(lock)
		var owner struct{ Pid, At int64 }
		if json.Unmarshal(raw, &owner) == nil {
			gone := owner.Pid <= 0 || !pcAlive(int(owner.Pid))
			if gone || parityNow().UnixMilli()-owner.At > 60000 {
				os.Remove(lock)
			}
		} else if info, err := os.Stat(lock); err == nil && time.Since(info.ModTime()) > time.Minute {
			os.Remove(lock)
		}
	}
	return nil, pcFail(0, "timeout acquiring project config lock for %s", filepath.Base(path))
}

type pcLinks struct {
	plan *string // nil leaves it, "" removes it
	deps []any
	set  bool
}

func pcLinksOf(b pcObject) (pcLinks, error) {
	var l pcLinks
	if v, ok := b["planId"]; ok {
		id := pcTrim(v)
		if v != nil && id == "" {
			return l, pcFail(400, "planId must be a non-empty string or null")
		}
		l.plan = &id
	}
	if v, ok := b["dependsOn"]; ok {
		list, valid := v.([]any)
		l.deps, l.set = pcIDs(list), true
		for _, item := range list {
			valid = valid && pcTrim(item) != ""
		}
		if !valid {
			return l, pcFail(400, "dependsOn must be an array of todo ids")
		}
	}
	return l, nil
}

func pcIDs(list []any) []any {
	out := []any{}
	for _, item := range list {
		if id := pcTrim(item); id != "" && !slices.Contains(out, any(id)) {
			out = append(out, id)
		}
	}
	return out
}

func (l pcLinks) apply(row pcObject) pcObject {
	row = maps.Clone(row)
	if l.plan != nil {
		row["planId"] = *l.plan
		if *l.plan == "" {
			delete(row, "planId")
		}
	}
	if l.set {
		row["dependsOn"] = l.deps
		if len(l.deps) == 0 {
			delete(row, "dependsOn")
		}
	}
	return row
}

func pcSource(v any) bool { return v == "manual" || v == "selection" || v == "agent" }

func pcOrigin(v any) any {
	o, _ := v.(pcObject)
	session, message := pcTrim(o["sessionId"]), pcTrim(o["messageId"])
	if session == "" {
		return nil
	}
	if message == "" {
		return pcObject{"sessionId": session}
	}
	return pcObject{"sessionId": session, "messageId": message}
}

func pcNewest(rows []any) []any {
	at := func(v any) float64 { f, _ := v.(pcObject)["createdAt"].(json.Number).Float64(); return f }
	slices.SortStableFunc(rows, func(a, b any) int {
		x, y := at(a), at(b)
		if x > y {
			return -1
		}
		if x < y {
			return 1
		}
		return 0
	})
	return rows
}

func pcOr(v any, otherwise json.Number) json.Number {
	if at, ok := pcStamp(v); ok {
		return at
	}
	return otherwise
}

func pcNotes(v any, now json.Number) []any {
	out := []any{}
	if text, ok := v.(string); ok {
		if body := pcTrim(pcClip(text, 3000)); body != "" {
			out = append(out, pcObject{"id": "note_legacy_" + string(now), "body": body, "createdAt": now, "updatedAt": now, "source": "manual", "pinned": false})
		}
		return out
	}
	for _, entry := range pcList(v) {
		if len(out) >= 200 {
			break
		}
		row, _ := entry.(pcObject)
		id, body := pcTrim(row["id"]), pcTrim(pcClip(pcString(row["body"]), 3000))
		if id == "" || body == "" || pcFind(out, id) >= 0 {
			continue
		}
		created := pcOr(row["createdAt"], now)
		note := pcObject{"id": id, "body": body, "createdAt": created, "updatedAt": pcOr(row["updatedAt"], created), "source": "manual", "pinned": row["pinned"] == true}
		if pcSource(row["source"]) {
			note["source"] = row["source"]
		}
		if origin := pcOrigin(row["origin"]); origin != nil {
			note["origin"] = origin
		}
		if plan := pcTrim(row["planId"]); plan != "" {
			note["planId"] = plan
		}
		out = append(out, note)
	}
	return pcNewest(out)
}

func pcTodos(v any, now json.Number) []any {
	out := []any{}
	seen := map[string]bool{}
	for _, entry := range pcList(v) {
		if len(out) >= 500 {
			break
		}
		row, _ := entry.(pcObject)
		id, text := pcTrim(row["id"]), pcClip(pcTrim(row["text"]), 1000)
		if id == "" || text == "" || seen[id] {
			continue
		}
		seen[id] = true
		todo := pcObject{"id": id, "text": text, "completed": row["completed"] == true, "createdAt": pcOr(row["createdAt"], now)}
		if plan := pcTrim(row["planId"]); plan != "" {
			todo["planId"] = plan
		}
		if deps := pcIDs(pcList(row["dependsOn"])); len(deps) > 0 {
			todo["dependsOn"] = deps
		}
		out = append(out, todo)
	}
	return out
}

func pcTitle(v any) string { return pcClip(pcTrim(v), 160) }

func pcPlans(v any, now json.Number) []any {
	out := []any{}
	ids, files := map[string]bool{}, map[string]bool{}
	for _, entry := range pcList(v) {
		if len(out) >= 500 {
			break
		}
		row, _ := entry.(pcObject)
		id, file, shared := pcTrim(row["id"]), pcTrim(row["file"]), row["shared"] == true
		key := fmt.Sprint(shared, "/", file)
		if id == "" || !pcFile.MatchString(file) || ids[id] || files[key] {
			continue
		}
		ids[id], files[key] = true, true
		plan := pcObject{"id": id, "file": file, "title": "Plan", "createdAt": pcOr(row["createdAt"], now), "pinned": row["pinned"] == true, "shared": shared}
		if title := pcTitle(row["title"]); title != "" {
			plan["title"] = title
		}
		if at, ok := pcStamp(row["updatedAt"]); ok {
			plan["updatedAt"] = at
		}
		out = append(out, plan)
	}
	return pcNewest(out)
}

func pcSessions(v any) pcObject {
	out := pcObject{}
	links, _ := v.(pcObject)
	for id, entry := range links {
		link, _ := entry.(pcObject)
		if session := pcTrim(link["sessionId"]); session != "" && strings.TrimFunc(id, pcSpace) != "" && len(out) < 500 {
			out[id] = pcObject{"sessionId": session, "linkedAt": pcOr(link["linkedAt"], "0")}
		}
	}
	return out
}

type pcStore struct {
	call    pcCall
	dir     string // the folder of every project
	file    string // notes and todos of this request, empty for the personal ones
	raw     any    // personal entries as the disk had them, for a store in the repository
	changed bool
	// Both files of a list changed, and each change is told.
	again bool
	bad   error // what is wrong with the project's id
}

func pcFind(rows []any, id string) int {
	return slices.IndexFunc(rows, func(v any) bool { return v.(pcObject)["id"] == id })
}

func pcStem(id string) string {
	if len(id) <= 200 {
		return id
	}
	return fmt.Sprintf("path_sha256_%x", sha256.Sum256([]byte(id)))
}

func (s *pcStore) path(parts ...string) string {
	return filepath.Join(append([]string{s.dir, pcStem(s.call.Storage)}, parts...)...)
}

// A missing file, broken JSON (nil value) and everything else differ.
func pcContextFile(path string) (v pcObject, missing bool, err error) {
	raw, err := pcReadFile(path)
	if pcGone(err) {
		return nil, true, nil
	}
	if err != nil {
		return nil, false, pcNode(err, "open", path)
	}
	value, _ := pcParse(raw)
	v, _ = value.(pcObject)
	return v, false, nil
}

func (s *pcStore) stored() (pcObject, bool, error) {
	v, missing, err := pcContextFile(s.path("context.json"))
	if err == nil && v != nil {
		_, entries := v["entries"]
		_, run := v["lastRunAt"]
		if entries || run {
			return nil, false, pcFail(409, "Project context points to an agent memory file")
		}
	}
	return v, missing, err
}

func (s *pcStore) local() (pcObject, error) {
	if s.bad != nil {
		return nil, s.bad
	}
	now := pcNow()
	v, missing, err := s.stored()
	if err != nil {
		return nil, err
	}
	if missing {
		if v, err = s.migrate(now); err != nil {
			return nil, err
		}
	} else if v == nil {
		return nil, pcFail(0, "Stored project context is malformed")
	}
	return pcObject{"version": json.Number("2"), "notes": pcNotes(v["notes"], now), "todos": pcTodos(v["todos"], now), "plans": pcPlans(v["plans"], now), "planSessions": pcSessions(v["planSessions"])}, nil
}

// Entries an early version kept in the project's own file.
func (s *pcStore) migrate(now json.Number) (pcObject, error) {
	path := filepath.Join(s.dir, pcStem(s.call.Id)+".json")
	legacy, _, err := pcContextFile(path)
	if err != nil {
		return nil, err
	}
	found := false
	for _, key := range []string{"projectNotes", "projectTodos", "projectPlanFiles"} {
		_, ok := legacy[key]
		found = found || ok
	}
	if !found {
		return nil, nil
	}
	links := []any{}
	for _, entry := range pcList(legacy["projectPlanFiles"]) {
		row, _ := entry.(pcObject)
		id, from := pcTrim(row["id"]), pcTrim(row["path"])
		file := filepath.Base(from)
		if id == "" || from == "" || !pcFile.MatchString(file) {
			continue
		}
		to := s.path("plans", file)
		raw, err := pcReadFile(to)
		if pcGone(err) {
			if raw, err = pcReadFile(from); pcGone(err) {
				continue
			}
			if err == nil {
				if err = os.MkdirAll(s.path("plans"), 0777); err == nil {
					err = os.WriteFile(to, raw, 0666)
				}
			}
		}
		if err != nil {
			return nil, pcNode(err, "open", from)
		}
		title, _ := pcMarkdown(string(raw))
		links = append(links, pcObject{"id": id, "file": file, "title": title, "createdAt": pcOr(row["createdAt"], now)})
	}
	moved := pcObject{"version": json.Number("2"), "notes": pcNotes(legacy["projectNotes"], now), "todos": pcTodos(legacy["projectTodos"], now), "plans": pcPlans(links, now)}
	if err = pcReplace(s.path("context.json"), pcPretty(moved), true); err != nil {
		return nil, err
	}
	raw, err := pcReadFile(path)
	if err != nil {
		return nil, pcNode(err, "open", path)
	}
	doc, err := pcDocument(raw)
	if err != nil || doc == nil {
		return moved, err
	}
	rest := doc.only(func(key string) bool {
		return key != "projectNotes" && key != "projectTodos" && key != "projectPlanFiles"
	})
	return moved, pcReplace(path, rest.pretty(), true)
}

func pcTeamEntries(path string, now json.Number) (pcObject, error) {
	v, missing, err := pcContextFile(path)
	if err != nil {
		return nil, err
	}
	list := func(key string) bool {
		value, there := v[key]
		_, ok := value.([]any)
		return !there || ok
	}
	if !missing && (v == nil || !list("notes") || !list("todos")) {
		return nil, &pcError{message: fmt.Sprintf("Notes and todos file %s is malformed", path), code: "MALFORMED_NOTES_TODOS_FILE"}
	}
	return pcObject{"notes": pcNotes(v["notes"], now), "todos": pcTodos(v["todos"], now)}, nil
}

func (s *pcStore) token(store string) string {
	return fmt.Sprintf("%s:%s.%d", store, pcRun, pcSwitches[s.call.Id])
}

func (s *pcStore) read() (pcObject, error) {
	doc, err := s.local()
	if err != nil {
		return nil, err
	}
	setup, err := s.setupFile()
	if err != nil {
		return nil, err
	}
	s.file = ""
	doc["notesTodosStore"] = s.token("local")
	if setup.get("notesTodosInRepository") != true {
		return doc, nil
	}
	project := s.project(setup)
	if project == "" {
		return nil, pcFail(0, "project checkout not found")
	}
	s.file = filepath.Join(project, ".openchamber", "notes-todos.json")
	team, err := pcTeamEntries(s.file, pcNow())
	if err != nil {
		return nil, err
	}
	doc["notes"], doc["todos"], doc["notesTodosStore"] = team["notes"], team["todos"], s.token("repository")
	return doc, nil
}

func (s *pcStore) write(doc pcObject) error {
	path := s.path("context.json")
	local := pcObject{"version": json.Number("2"), "notes": doc["notes"], "todos": doc["todos"], "plans": doc["plans"], "planSessions": doc["planSessions"]}
	if s.file == "" {
		s.changed = true
		return pcReplace(path, pcPretty(local), true)
	}
	now := pcNow()
	kept, _, err := s.stored()
	if err != nil {
		return err
	}
	if !reflect.DeepEqual([]any{pcPlans(kept["plans"], now), pcSessions(kept["planSessions"])}, []any{pcPlans(local["plans"], now), local["planSessions"]}) {
		for _, key := range []string{"notes", "todos"} {
			if local[key] = kept[key]; local[key] == nil {
				local[key] = []any{}
			}
		}
		if err = pcReplace(path, pcPretty(local), true); err != nil {
			return err
		}
	}
	team, err := pcTeamEntries(s.file, now)
	if err != nil {
		return err
	}
	next := pcObject{"notes": doc["notes"], "todos": doc["todos"]}
	if !bytes.Equal(pcCompact(team), pcCompact(next)) {
		next["version"] = json.Number("1")
		if err = pcReplace(s.file, pcPretty(next), false); err != nil {
			return err
		}
	}
	s.changed = true
	return nil
}

func pcRows(doc pcObject, kind string) []any { return pcList(doc[kind]) }

// An entry with another list in place of the old one.
func pcWith(doc pcObject, kind string, rows []any) pcObject {
	doc = maps.Clone(doc)
	doc[kind] = rows
	return doc
}

func pcSwap(rows []any, i int, row pcObject) []any {
	rows = slices.Clone(rows)
	rows[i] = row
	return rows
}

func pcWithout(rows []any, i int) []any { return slices.Delete(slices.Clone(rows), i, i+1) }

var pcHead = regexp.MustCompile(`^[\s\p{Z}\v\x{feff}]*#[\s\p{Z}\v\x{feff}]+([^\n]+?)[\s\p{Z}\v\x{feff}]*(?:\n+|$)`)
var pcHashes = regexp.MustCompile(`^#+[\s\p{Z}\v\x{feff}]*`)

func pcLines(raw string) string {
	return strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n")
}

func pcMarkdown(raw string) (string, string) {
	text := pcLines(raw)
	title, body := "", ""
	if m := pcHead.FindStringSubmatchIndex(text); m != nil {
		title, body = pcTitle(text[m[2]:m[3]]), strings.TrimLeft(text[m[1]:], "\n")
	} else {
		first, _, _ := strings.Cut(pcTrim(text), "\n")
		title, body = pcTitle(pcHashes.ReplaceAllString(pcTrim(first), "")), pcTrim(text)
	}
	if title == "" {
		title = "Plan"
	}
	return title, body
}

var pcSteps = regexp.MustCompile(`(?i)^##[\s\p{Z}\v\x{feff}]+steps[\s\p{Z}\v\x{feff}]*$`)
var pcEnd = regexp.MustCompile(`^#{1,2}[\s\p{Z}\v\x{feff}]`)
var pcCheck = regexp.MustCompile(`^[\s\p{Z}\v\x{feff}]*[-*+][\s\p{Z}\v\x{feff}]+\[([ xX])\][\s\p{Z}\v\x{feff}]`)

func pcProgress(raw string) any {
	steps := false
	done, total := 0, 0
	for line := range strings.SplitSeq(pcLines(raw), "\n") {
		if !steps {
			steps = pcSteps.MatchString(line)
			continue
		}
		if pcEnd.MatchString(line) {
			break
		}
		if m := pcCheck.FindStringSubmatch(line); m != nil {
			total++
			if m[1] != " " {
				done++
			}
		}
	}
	if total == 0 {
		return nil
	}
	return pcObject{"done": done, "total": total}
}

// A plan file itself, never a link to somewhere else. nil means no such file.
func pcPlanFile(path string, flag int) (*os.File, fs.FileInfo, error) {
	before, err := os.Lstat(path)
	if err == nil && before.Mode().IsRegular() {
		var f *os.File
		if f, err = os.OpenFile(path, flag|pcNoFollow, 0); err == nil {
			if info, e := f.Stat(); e == nil && os.SameFile(before, info) {
				return f, info, nil
			}
			f.Close()
			return nil, nil, nil
		}
	}
	for _, code := range []syscall.Errno{syscall.ENOENT, syscall.ELOOP, syscall.EISDIR, syscall.ENXIO, syscall.ENOTDIR} {
		if errors.Is(err, code) {
			return nil, nil, nil
		}
	}
	if err != nil {
		return nil, nil, pcNode(err, "open", path)
	}
	return nil, nil, nil
}

func pcPlanText(f *os.File) (string, bool, error) {
	raw, err := io.ReadAll(io.LimitReader(f, pcPlanBytes+1))
	if err != nil {
		return "", false, err
	}
	whole := len(raw) <= pcPlanBytes
	return strings.ToValidUTF8(string(raw[:min(len(raw), pcPlanBytes)]), "\uFFFD"), whole, nil
}

func pcReadPlan(path string) (string, bool, error) {
	f, _, err := pcPlanFile(path, os.O_RDONLY)
	if f == nil {
		return "", false, err
	}
	defer f.Close()
	text, whole, err := pcPlanText(f)
	if err == nil && !whole {
		err = &pcError{413, "The plan file is larger than 800 kB", "plan_file_too_large"}
	}
	return text, err == nil, err
}

type pcSummary struct {
	info     fs.FileInfo
	title    string
	progress any
}

var pcSummaries = map[string]pcSummary{}

func pcSummaryOf(path string) (*pcSummary, error) {
	f, info, err := pcPlanFile(path, os.O_RDONLY)
	if f == nil {
		delete(pcSummaries, path)
		return nil, err
	}
	defer f.Close()
	known, ok := pcSummaries[path]
	if ok && os.SameFile(known.info, info) && known.info.Size() == info.Size() && known.info.ModTime().Equal(info.ModTime()) {
		return &known, nil
	}
	text, whole, err := pcPlanText(f)
	if err != nil {
		return nil, err
	}
	known = pcSummary{info: info}
	known.title, _ = pcMarkdown(text)
	if whole {
		known.progress = pcProgress(text)
	}
	if len(pcSummaries) > 5000 {
		clear(pcSummaries)
	}
	pcSummaries[path] = known
	return &known, nil
}

// The folder of the team's plans, empty when the project itself is gone.
func (s *pcStore) team() (string, error) {
	setup, err := s.setupFile()
	if err != nil {
		return "", err
	}
	project := s.project(setup)
	if project == "" {
		return "", nil
	}
	rel, err := pcReadShared(project).plansDir()
	if err != nil {
		return "", err
	}
	root, err := filepath.EvalSymlinks(project)
	if errors.Is(err, syscall.ENOENT) || errors.Is(err, syscall.ENOTDIR) {
		return "", nil
	}
	if err != nil {
		return "", pcNode(err, "realpath", project)
	}
	real := filepath.Join(root, rel)
	missing := []string{}
	for real != root {
		found, err := filepath.EvalSymlinks(real)
		if err == nil {
			real = found
			break
		}
		if !pcGone(err) {
			return "", pcNode(err, "realpath", real)
		}
		if _, err = os.Lstat(real); err == nil {
			real = ""
			break
		}
		missing = append(missing, filepath.Base(real))
		real = filepath.Dir(real)
	}
	inside, err := filepath.Rel(root, real)
	if real == "" || err != nil || inside == ".." || strings.HasPrefix(inside, ".."+string(filepath.Separator)) {
		return "", pcFail(0, "The plans folder %s leads outside the project through a symbolic link", rel)
	}
	slices.Reverse(missing)
	return filepath.Join(append([]string{project, inside}, missing...)...), nil
}

func pcPublic(row pcObject) pcObject {
	plan := maps.Clone(row)
	delete(plan, "shared")
	plan["source"] = "personal"
	if row["shared"] == true {
		plan["source"] = "shared"
	}
	return plan
}

func (s *pcStore) teamPlans(taken map[string]bool) (string, []any, error) {
	dir, err := s.team()
	if err != nil || dir == "" {
		return "", nil, err
	}
	f, err := os.Open(dir)
	if pcGone(err) {
		return dir, nil, nil
	}
	if err != nil {
		return "", nil, pcNode(err, "scandir", dir)
	}
	entries, err := f.ReadDir(-1)
	f.Close()
	if err != nil {
		return "", nil, pcNode(err, "scandir", dir)
	}
	plans := []any{}
	for _, entry := range entries {
		name := entry.Name()
		if !entry.Type().IsRegular() || !pcFile.MatchString(name) || taken[name] {
			continue
		}
		summary, err := pcSummaryOf(filepath.Join(dir, name))
		if err != nil {
			return "", nil, err
		}
		if summary == nil {
			continue
		}
		plan := pcObject{"id": "shared:" + name, "file": name, "title": summary.title, "createdAt": pcNumber(float64(summary.info.ModTime().UnixMilli())), "pinned": false, "source": "shared"}
		if summary.progress != nil {
			plan["progress"] = summary.progress
		}
		plans = append(plans, plan)
	}
	return dir, pcNewest(plans), nil
}

// What a window sees: the stored entries with the plans as they are on disk.
func (s *pcStore) view() (pcObject, error) {
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	sessions := doc["planSessions"].(pcObject)
	delete(doc, "planSessions")
	taken := map[string]bool{}
	for _, v := range pcRows(doc, "plans") {
		if row := v.(pcObject); row["shared"] == true {
			taken[pcString(row["file"])] = true
		}
	}
	dir, shared, err := s.teamPlans(taken)
	doc["sharedPlansDir"] = nil
	if err != nil {
		doc["sharedPlansError"] = err.Error()
	} else if dir != "" {
		doc["sharedPlansDir"] = dir
	}
	plans := []any{}
	for _, v := range pcRows(doc, "plans") {
		row := v.(pcObject)
		folder := s.path("plans")
		if row["shared"] == true {
			if folder = dir; dir == "" {
				continue
			}
		}
		plan := pcPublic(row)
		if summary, err := pcSummaryOf(filepath.Join(folder, pcString(row["file"]))); err == nil && summary != nil && summary.progress != nil {
			plan["progress"] = summary.progress
		}
		plans = append(plans, plan)
	}
	plans = append(plans, shared...)
	for _, v := range plans {
		plan := v.(pcObject)
		if session := sessions[pcString(plan["id"])]; session != nil {
			plan["session"] = session
		}
	}
	doc["plans"] = plans
	return doc, nil
}

// The plan as a window sees it, with everything around it.
func (s *pcStore) shown(id string, otherwise pcObject) (pcObject, error) {
	view, err := s.view()
	if err != nil {
		return nil, err
	}
	out := pcObject{"context": view}
	if i := pcFind(pcRows(view, "plans"), id); i >= 0 {
		out["plan"] = pcRows(view, "plans")[i]
	} else if otherwise != nil {
		out["plan"] = pcPublic(otherwise)
	}
	return out, nil
}

func pcTeamFile(id string) string {
	file, ok := strings.CutPrefix(id, "shared:")
	if !ok || !pcFile.MatchString(file) {
		return ""
	}
	return file
}

func (s *pcStore) planExists(doc pcObject, id string) (bool, error) {
	file := pcTeamFile(id)
	if file == "" {
		return pcFind(pcRows(doc, "plans"), id) >= 0, nil
	}
	dir, err := s.team()
	if err != nil || dir == "" {
		return false, err
	}
	info, err := os.Lstat(filepath.Join(dir, file))
	return err == nil && info.Mode().IsRegular(), nil
}

func (s *pcStore) checkPlans(doc pcObject, before, after []any) error {
	checked := map[string]bool{}
	for _, v := range after {
		row := v.(pcObject)
		plan := pcString(row["planId"])
		if plan == "" || checked[plan] {
			continue
		}
		if i := pcFind(before, pcString(row["id"])); i >= 0 && before[i].(pcObject)["planId"] == plan {
			continue
		}
		there, err := s.planExists(doc, plan)
		if err != nil {
			return err
		}
		if !there {
			return pcFail(400, "Plan %s not found", plan)
		}
		checked[plan] = true
	}
	return nil
}

func pcTodoGraph(before, after []any) error {
	next, old := map[string]pcObject{}, map[string]pcObject{}
	for _, v := range after {
		next[pcString(v.(pcObject)["id"])] = v.(pcObject)
	}
	for _, v := range before {
		old[pcString(v.(pcObject)["id"])] = v.(pcObject)
	}
	for _, v := range after {
		row := v.(pcObject)
		id := pcString(row["id"])
		for _, d := range pcList(row["dependsOn"]) {
			key := pcString(d)
			if key == id {
				return pcFail(400, "A todo cannot depend on itself")
			}
			target := next[key]
			if target == nil {
				if !slices.Contains(pcList(old[id]["dependsOn"]), d) {
					return pcFail(400, "Dependency %s not found", key)
				}
				target = old[id]
			}
			if row["planId"] == nil || target["planId"] != row["planId"] {
				return pcFail(400, "A dependency must link two todos of the same plan")
			}
		}
	}
	state := map[string]int{}
	var visit func(pcObject) bool
	visit = func(row pcObject) bool {
		id := pcString(row["id"])
		if state[id] != 0 {
			return state[id] == 2
		}
		state[id] = 1
		for _, d := range pcList(row["dependsOn"]) {
			if target := next[pcString(d)]; target != nil && !visit(target) {
				return false
			}
		}
		state[id] = 2
		return true
	}
	for _, v := range after {
		if !visit(v.(pcObject)) {
			return pcFail(400, "Dependencies cannot form a cycle")
		}
	}
	return nil
}

func (s *pcStore) saveTodos(doc pcObject, rows []any) (pcObject, error) {
	before := pcRows(doc, "todos")
	if err := pcTodoGraph(before, rows); err != nil {
		return nil, err
	}
	if err := s.checkPlans(doc, before, rows); err != nil {
		return nil, err
	}
	next := pcWith(doc, "todos", rows)
	return next, s.write(next)
}

// Todos that depended on a removed one no longer do.
func pcUndepended(before, after []any) []any {
	out := slices.Clone(after)
	for i, v := range out {
		row := v.(pcObject)
		deps := slices.DeleteFunc(slices.Clone(pcList(row["dependsOn"])), func(d any) bool {
			return pcFind(before, pcString(d)) >= 0 && pcFind(after, pcString(d)) < 0
		})
		if len(deps) != len(pcList(row["dependsOn"])) {
			out[i] = pcLinks{deps: deps, set: true}.apply(row)
		}
	}
	return out
}

func pcInsertTodo(rows []any, row pcObject) []any {
	i := slices.IndexFunc(rows, func(v any) bool { return v.(pcObject)["completed"] == true })
	if i < 0 || row["completed"] == true {
		i = len(rows)
	}
	return slices.Insert(slices.Clone(rows), i, any(row))
}

func pcTodoText(v any) (string, error) {
	text := pcTrim(v)
	if text == "" {
		return "", pcFail(400, "text is required")
	}
	if pcUnits(text) > 1000 {
		return "", pcFail(400, "text must be at most 1000 characters")
	}
	return text, nil
}

// PUT of the whole list. Left out links stay as they were.
func (s *pcStore) putTodos(list []any, store any) (pcObject, error) {
	for _, v := range list {
		if _, err := pcLinksOf(v.(pcObject)); err != nil {
			return nil, err
		}
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	if store != nil && store != doc["notesTodosStore"] {
		return nil, pcFail(409, "Notes and todos moved to another store; reload the list")
	}
	before := pcRows(doc, "todos")
	merged := []any{}
	for _, v := range list {
		row := maps.Clone(v.(pcObject))
		if i := pcFind(before, pcTrim(row["id"])); i >= 0 {
			for _, key := range []string{"planId", "dependsOn"} {
				if _, ok := row[key]; !ok {
					row[key] = before[i].(pcObject)[key]
				}
			}
		}
		merged = append(merged, row)
	}
	return s.saveTodos(doc, pcUndepended(before, pcTodos(merged, pcNow())))
}

func (s *pcStore) addTodo(b pcObject) (pcObject, pcObject, error) {
	text, err := pcTodoText(b["text"])
	if err != nil {
		return nil, nil, err
	}
	links, err := pcLinksOf(b)
	if err != nil {
		return nil, nil, err
	}
	doc, err := s.read()
	if err != nil {
		return nil, nil, err
	}
	rows := pcRows(doc, "todos")
	if len(rows) >= 500 {
		return nil, nil, pcFail(400, "A project can hold at most 500 todos")
	}
	id := pcTrim(b["id"])
	if id == "" || pcFind(rows, id) >= 0 {
		id = pcUUID()
	}
	row := links.apply(pcObject{"id": id, "text": text, "completed": b["completed"] == true, "createdAt": pcNow()})
	next, err := s.saveTodos(doc, pcInsertTodo(rows, row))
	return row, next, err
}

func (s *pcStore) changeTodo(b pcObject) (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(400, "todoId is required")
	}
	links, err := pcLinksOf(b)
	if err != nil {
		return nil, err
	}
	given, edit := b["text"]
	done, complete := b["completed"]
	if !edit && !complete && links.plan == nil && !links.set {
		return nil, pcFail(400, "text, completed, planId or dependsOn is required")
	}
	text := ""
	if edit {
		if text, err = pcTodoText(given); err != nil {
			return nil, err
		}
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "todos")
	i := pcFind(rows, id)
	if i < 0 {
		return nil, pcFail(404, "Todo not found")
	}
	row := links.apply(rows[i].(pcObject))
	if edit {
		row["text"] = text
	}
	if complete && done != row["completed"] {
		row["completed"] = done
		return s.saveTodos(doc, pcInsertTodo(pcWithout(rows, i), row))
	}
	return s.saveTodos(doc, pcSwap(rows, i, row))
}

func (s *pcStore) dropTodo() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(400, "todoId is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "todos")
	i := pcFind(rows, id)
	if i < 0 {
		return nil, pcFail(404, "Todo not found")
	}
	next := pcWith(doc, "todos", pcUndepended(rows, pcWithout(rows, i)))
	return next, s.write(next)
}

func (s *pcStore) addNote(b pcObject) (pcObject, error) {
	body := pcTrim(pcClip(pcString(b["body"]), 3000))
	if body == "" {
		return nil, pcFail(0, "body is required")
	}
	links, err := pcLinksOf(pcOnly(b, "planId"))
	if err != nil {
		return nil, err
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "notes")
	if len(rows) >= 200 {
		return nil, pcFail(400, "A project can hold at most 200 notes")
	}
	now := pcNow()
	row := pcObject{"id": pcUUID(), "body": body, "createdAt": now, "updatedAt": now, "source": "manual", "pinned": false}
	if pcSource(b["source"]) {
		row["source"] = b["source"]
	}
	if origin := pcOrigin(b["origin"]); origin != nil {
		row["origin"] = origin
	}
	return s.saveNote(doc, links.apply(row), slices.Insert(slices.Clone(rows), 0, any(nil)), 0)
}

func (s *pcStore) saveNote(doc, row pcObject, rows []any, i int) (pcObject, error) {
	if err := s.checkPlans(doc, pcRows(doc, "notes"), []any{row}); err != nil {
		return nil, err
	}
	next := pcWith(doc, "notes", pcSwap(rows, i, row))
	if err := s.write(next); err != nil {
		return nil, err
	}
	return pcObject{"note": row, "context": next}, nil
}

func pcOnly(b pcObject, keys ...string) pcObject {
	out := pcObject{}
	for _, key := range keys {
		if v, ok := b[key]; ok {
			out[key] = v
		}
	}
	return out
}

func (s *pcStore) changeNote(b pcObject) (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "noteId is required")
	}
	links, err := pcLinksOf(pcOnly(b, "planId"))
	if err != nil {
		return nil, err
	}
	text, edit := b["body"].(string)
	pin, pinned := b["pinned"].(bool)
	if !edit && !pinned && links.plan == nil {
		return nil, pcFail(0, "body, pinned or planId is required")
	}
	body := pcTrim(pcClip(text, 3000))
	if edit && body == "" {
		return nil, pcFail(0, "body is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "notes")
	i := pcFind(rows, id)
	if i < 0 {
		return nil, pcFail(404, "Note not found")
	}
	row := links.apply(rows[i].(pcObject))
	if expected, ok := b["expectedBody"]; ok && expected != row["body"] {
		return nil, pcFail(409, "Project note changed; reload before saving")
	}
	if edit {
		row["body"], row["updatedAt"] = body, pcNow()
	}
	if pinned {
		row["pinned"] = pin
	}
	return s.saveNote(doc, row, rows, i)
}

func (s *pcStore) dropNote() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "noteId is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "notes")
	i := pcFind(rows, id)
	if i < 0 {
		return nil, pcFail(404, "Note not found")
	}
	next := pcWith(doc, "notes", pcWithout(rows, i))
	return next, s.write(next)
}

var pcNoPlan = pcFail(404, "Plan not found")

// The folder of a plan and its file there.
func (s *pcStore) planPath(row pcObject) (string, error) {
	folder := s.path("plans")
	if row["shared"] == true {
		dir, err := s.team()
		if err != nil {
			return "", err
		}
		if dir == "" {
			return "", pcNoPlan
		}
		folder = dir
	}
	return filepath.Join(folder, pcString(row["file"])), nil
}

func (s *pcStore) openPlan() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	row := pcObject{"id": id, "file": pcTeamFile(id), "shared": true, "createdAt": json.Number("0")}
	if row["file"] == "" {
		doc, err := s.read()
		if err != nil {
			return nil, err
		}
		i := pcFind(pcRows(doc, "plans"), id)
		if i < 0 {
			return nil, pcNoPlan
		}
		row = pcRows(doc, "plans")[i].(pcObject)
	}
	path, err := s.planPath(row)
	if err != nil {
		return nil, err
	}
	raw, there, err := pcReadPlan(path)
	if err != nil {
		return nil, err
	}
	if !there {
		return nil, pcNoPlan
	}
	title, body := pcMarkdown(raw)
	return pcObject{"id": id, "file": row["file"], "path": path, "createdAt": row["createdAt"], "title": title, "body": body, "raw": raw, "source": pcPublic(row)["source"]}, nil
}

// Written in place: an editor or Git that holds the file keeps it.
func pcWritePlan(path, raw string, expected any) error {
	f, _, err := pcPlanFile(path, os.O_RDWR)
	if err != nil {
		return err
	}
	if f == nil {
		return pcNoPlan
	}
	defer f.Close()
	if expected != nil {
		text, whole, err := pcPlanText(f)
		if err != nil {
			return err
		}
		if !whole || text != expected {
			return pcFail(409, "Plan changed; reload before saving")
		}
	}
	if err = f.Truncate(0); err == nil {
		_, err = f.WriteAt([]byte(raw), 0)
	}
	return err
}

func (s *pcStore) savePlan(b pcObject) (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	expected, guarded := b["expectedRaw"]
	if _, ok := expected.(string); guarded && !ok {
		return nil, pcFail(400, "expectedRaw must be a string")
	}
	raw := pcString(b["raw"])
	if len(raw) > pcPlanBytes {
		return nil, pcFail(400, "Plan markdown is too large")
	}
	title, body := pcMarkdown(raw)
	var out pcObject
	if file := pcTeamFile(id); file != "" {
		dir, err := s.team()
		if err == nil && dir == "" {
			err = pcNoPlan
		}
		if err == nil {
			err = pcWritePlan(filepath.Join(dir, file), raw, expected)
		}
		if err != nil {
			return nil, err
		}
		s.changed = true
		if out, err = s.shown(id, pcObject{"id": id, "file": file, "title": title, "createdAt": pcNow(), "pinned": false, "shared": true}); err != nil {
			return nil, err
		}
	} else {
		doc, err := s.read()
		if err != nil {
			return nil, err
		}
		rows := pcRows(doc, "plans")
		i := pcFind(rows, id)
		if i < 0 {
			return nil, pcNoPlan
		}
		row := maps.Clone(rows[i].(pcObject))
		path, err := s.planPath(row)
		if err == nil {
			err = pcWritePlan(path, raw, expected)
		}
		if err != nil {
			return nil, err
		}
		before, _ := pcOr(row["updatedAt"], "0").Float64()
		row["title"], row["updatedAt"] = title, pcNumber(max(float64(parityNow().UnixMilli()), before+1))
		if err = s.write(pcWith(doc, "plans", pcSwap(rows, i, row))); err != nil {
			return nil, err
		}
		if out, err = s.shown(id, row); err != nil {
			return nil, err
		}
	}
	out["title"], out["body"], out["raw"] = title, body, raw
	return out, nil
}

var pcMarks = regexp.MustCompile("[`*_#>\\[\\](){}.!?,:;\"']")
var pcSlug = regexp.MustCompile(`[^a-z0-9]+`)

func (s *pcStore) addPlan(b pcObject) (pcObject, error) {
	title := pcTitle(b["title"])
	if title == "" {
		title = "Plan"
	}
	body := pcTrim(pcClip(pcString(b["body"]), 200000))
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "plans")
	if len(rows) >= 500 {
		return nil, pcFail(400, "A project can hold at most 500 personal plans")
	}
	now := pcNow()
	slug := strings.Trim(pcSlug.ReplaceAllString(pcMarks.ReplaceAllString(strings.ToLower(title), ""), "-"), "-")
	if slug == "" {
		slug = "plan"
	}
	base := string(now) + "-" + slug
	taken := map[string]bool{}
	for _, v := range rows {
		if row := v.(pcObject); row["shared"] != true {
			taken[pcString(row["file"])] = true
		}
	}
	file := base + ".md"
	for n := 1; taken[file]; n++ {
		file = fmt.Sprintf("%s-%d.md", base, n)
	}
	raw := "# " + title + "\n"
	if body != "" {
		raw += "\n" + body
	}
	path := s.path("plans", file)
	if err = os.MkdirAll(filepath.Dir(path), 0777); err != nil {
		return nil, pcNode(err, "mkdir", filepath.Dir(path))
	}
	if err = os.WriteFile(path, []byte(raw), 0666); err != nil {
		return nil, pcNode(err, "open", path)
	}
	row := pcObject{"id": pcUUID(), "file": file, "title": title, "createdAt": now, "pinned": false}
	if err = s.write(pcWith(doc, "plans", slices.Insert(slices.Clone(rows), 0, any(row)))); err != nil {
		return nil, err
	}
	return s.shown(pcString(row["id"]), row)
}

func (s *pcStore) pinPlan(pinned bool) (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "plans")
	i := pcFind(rows, id)
	if i < 0 {
		return nil, pcNoPlan
	}
	row := maps.Clone(rows[i].(pcObject))
	row["pinned"] = pinned
	if err = s.write(pcWith(doc, "plans", pcSwap(rows, i, row))); err != nil {
		return nil, err
	}
	return s.shown(id, row)
}

func pcSession(doc pcObject, id string, link any) pcObject {
	sessions := maps.Clone(doc["planSessions"].(pcObject))
	delete(sessions, id)
	if link != nil {
		sessions[id] = link
	}
	doc = maps.Clone(doc)
	doc["planSessions"] = sessions
	return doc
}

// Notes and todos let go of a plan that is gone.
func pcUnlinked(doc pcObject, id string) (pcObject, bool) {
	found := false
	for _, kind := range []string{"notes", "todos"} {
		rows := slices.Clone(pcRows(doc, kind))
		for i, v := range rows {
			if row := v.(pcObject); row["planId"] == id {
				found = true
				row = maps.Clone(row)
				delete(row, "planId")
				delete(row, "dependsOn")
				rows[i] = row
			}
		}
		doc = pcWith(doc, kind, rows)
	}
	return doc, found
}

func (s *pcStore) dropPlan() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	if file := pcTeamFile(id); file != "" {
		dir, err := s.team()
		if err != nil {
			return nil, err
		}
		path := filepath.Join(dir, file)
		if _, err = os.Lstat(path); dir == "" || err != nil {
			if _, err = s.view(); err != nil {
				return nil, err
			}
			return nil, pcNoPlan
		}
		doc, err := s.read()
		if err != nil {
			return nil, err
		}
		if err = os.Remove(path); err != nil {
			return nil, pcNode(err, "rm", path)
		}
		s.changed = true
		next, linked := pcUnlinked(doc, id)
		if linked || doc["planSessions"].(pcObject)[id] != nil {
			if err = s.write(pcSession(next, id, nil)); err != nil {
				return nil, err
			}
		}
		return s.view()
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "plans")
	i := pcFind(rows, id)
	if i < 0 {
		if _, err = s.view(); err != nil {
			return nil, err
		}
		return nil, pcNoPlan
	}
	path, err := s.planPath(rows[i].(pcObject))
	if err != nil && err != pcNoPlan {
		return nil, err
	}
	next, linked := pcUnlinked(doc, id)
	if linked && s.file != "" {
		if err = s.write(next); err != nil {
			return nil, err
		}
		s.again = true
	}
	if err = s.write(pcSession(pcWith(next, "plans", pcWithout(rows, i)), id, nil)); err != nil {
		return nil, err
	}
	if path != "" {
		if err = os.Remove(path); err != nil && !pcGone(err) && !errors.Is(err, syscall.ENOTDIR) {
			return nil, pcNode(err, "rm", path)
		}
	}
	return s.view()
}

// Moves a plan under a name that is free where it goes.
func pcMovePlan(from, dir string, taken map[string]bool) (string, error) {
	if err := os.MkdirAll(dir, 0777); err != nil {
		return "", pcNode(err, "mkdir", dir)
	}
	file := filepath.Base(from)
	base := strings.TrimSuffix(file, ".md")
	for n := 1; ; n++ {
		if _, err := os.Lstat(filepath.Join(dir, file)); err != nil && !taken[file] {
			break
		}
		file = fmt.Sprintf("%s-%d.md", base, n)
	}
	to := filepath.Join(dir, file)
	err := os.Rename(from, to)
	if errors.Is(err, syscall.EXDEV) {
		var raw []byte
		var f *os.File
		if raw, err = os.ReadFile(from); err == nil {
			if f, err = os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0666); err == nil {
				if _, err = f.Write(raw); err == nil {
					err = f.Close()
				}
				if err == nil {
					err = os.Remove(from)
				}
			}
		}
	}
	if err != nil {
		return "", pcNode(err, "rename", from)
	}
	return file, nil
}

func (s *pcStore) sharePlan() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	dir, err := s.team()
	if err != nil {
		return nil, err
	}
	if dir == "" {
		return nil, pcFail(0, "shared plans folder is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "plans")
	i := pcFind(rows, id)
	if i < 0 || rows[i].(pcObject)["shared"] == true {
		return nil, pcNoPlan
	}
	row := maps.Clone(rows[i].(pcObject))
	from := s.path("plans", pcString(row["file"]))
	if _, err = os.Stat(from); err != nil {
		return nil, pcNoPlan
	}
	if row["file"], err = pcMovePlan(from, dir, nil); err != nil {
		return nil, err
	}
	row["shared"] = true
	if err = s.write(pcWith(doc, "plans", pcSwap(rows, i, row))); err != nil {
		return nil, err
	}
	return s.shown(id, nil)
}

func (s *pcStore) unsharePlan() (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	dir, err := s.team()
	if err != nil {
		return nil, err
	}
	if dir == "" {
		return nil, pcNoPlan
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	rows := pcRows(doc, "plans")
	taken := map[string]bool{}
	for _, v := range rows {
		if row := v.(pcObject); row["shared"] != true {
			taken[pcString(row["file"])] = true
		}
	}
	i := pcFind(rows, id)
	own := i >= 0 && rows[i].(pcObject)["shared"] == true
	file := pcTeamFile(id)
	if own {
		file = pcString(rows[i].(pcObject)["file"])
	}
	if file == "" {
		return nil, pcNoPlan
	}
	raw, there, err := pcReadPlan(filepath.Join(dir, file))
	if err != nil {
		return nil, err
	}
	if !there {
		return nil, pcNoPlan
	}
	if file, err = pcMovePlan(filepath.Join(dir, file), s.path("plans"), taken); err != nil {
		return nil, err
	}
	title, _ := pcMarkdown(raw)
	row := pcObject{"id": pcUUID(), "createdAt": pcNow(), "pinned": false}
	if own {
		row = maps.Clone(rows[i].(pcObject))
	}
	row["file"], row["title"], row["shared"] = file, title, false
	next := doc
	if own {
		next = pcWith(next, "plans", pcSwap(rows, i, row))
	} else {
		next = pcWith(next, "plans", slices.Insert(slices.Clone(rows), 0, any(row)))
		if link := doc["planSessions"].(pcObject)[id]; link != nil {
			next = pcSession(pcSession(next, id, nil), pcString(row["id"]), link)
		}
		for _, kind := range []string{"notes", "todos"} {
			entries := slices.Clone(pcRows(next, kind))
			for i, v := range entries {
				if entry := v.(pcObject); entry["planId"] == id {
					entry = maps.Clone(entry)
					entry["planId"] = row["id"]
					entries[i] = entry
				}
			}
			next = pcWith(next, kind, entries)
		}
	}
	if err = s.write(next); err != nil {
		return nil, err
	}
	return s.shown(pcString(row["id"]), row)
}

func (s *pcStore) linkPlan(session any) (pcObject, error) {
	id := pcTrim(s.call.Item)
	if id == "" {
		return nil, pcFail(0, "planId is required")
	}
	chat := pcTrim(session)
	if session != nil && chat == "" {
		return nil, pcFail(400, "sessionId is required")
	}
	doc, err := s.read()
	if err != nil {
		return nil, err
	}
	there, err := s.planExists(doc, id)
	if err != nil {
		return nil, err
	}
	if !there {
		return nil, pcNoPlan
	}
	var link any
	if chat != "" {
		link = pcObject{"sessionId": chat, "linkedAt": pcNow()}
	}
	if link != nil || doc["planSessions"].(pcObject)[id] != nil {
		if err = s.write(pcSession(doc, id, link)); err != nil {
			return nil, err
		}
	}
	out, err := s.shown(id, nil)
	if err == nil && out["plan"] == nil {
		return nil, pcNoPlan
	}
	return out, err
}

func pcMerge(into, from []any) []any {
	out := slices.Clone(into)
	for _, v := range from {
		i := pcFind(into, pcString(v.(pcObject)["id"]))
		if i < 0 {
			out = append(out, v)
			continue
		}
		kept, known := pcStamp(into[i].(pcObject)["updatedAt"])
		moved, also := pcStamp(v.(pcObject)["updatedAt"])
		old, _ := kept.Float64()
		newer, _ := moved.Float64()
		if !known || !also || old <= newer {
			out[i] = v
		}
	}
	return out
}

// Another project folder may be the same one behind a link.
func (s *pcStore) alone() bool {
	root, err := filepath.EvalSymlinks(s.dir)
	if err != nil {
		return false
	}
	owner := pcStem(s.call.Storage)
	real, err := filepath.EvalSymlinks(s.path("context.json"))
	if err != nil || real != filepath.Join(root, owner, "context.json") {
		return false
	}
	here, err := os.Stat(real)
	if err != nil {
		return false
	}
	peers, err := os.ReadDir(root)
	if err != nil {
		return false
	}
	for _, peer := range peers {
		if peer.Name() == owner || !peer.IsDir() && peer.Type()&fs.ModeSymlink == 0 {
			continue
		}
		other, err := os.Stat(filepath.Join(root, peer.Name(), "context.json"))
		if err == nil && os.SameFile(other, here) || err != nil && !pcGone(err) && !errors.Is(err, syscall.ENOTDIR) {
			return false
		}
	}
	return true
}

// Notes and todos go into the repository or back. The switch itself is saved
// between writing them there and clearing them here.
func (s *pcStore) move(on bool, file string, commit func() error) error {
	if on && file == "" {
		return pcFail(0, "project checkout not found")
	}
	local, err := s.local()
	if err != nil {
		return err
	}
	team := pcObject{"notes": []any{}, "todos": []any{}}
	if file != "" {
		found, err := pcTeamEntries(file, pcNow())
		if bad, ok := err.(*pcError); err != nil && (on || !ok || bad.code == "") {
			return err
		}
		if found != nil {
			team = found
		}
	}
	from, into := local, team
	if !on {
		from, into = team, local
	}
	merged := pcObject{"notes": pcMerge(pcRows(into, "notes"), pcRows(from, "notes")), "todos": pcMerge(pcRows(into, "todos"), pcRows(from, "todos"))}
	if len(pcRows(merged, "notes")) > 200 || len(pcRows(merged, "todos")) > 500 {
		return pcFail(400, "Together they exceed 200 notes or 500 todos")
	}
	keep := func(notes, todos any) error {
		return pcReplace(s.path("context.json"), pcPretty(pcObject{"version": json.Number("2"), "notes": notes, "todos": todos, "plans": local["plans"], "planSessions": local["planSessions"]}), true)
	}
	if !on {
		if err = keep(merged["notes"], merged["todos"]); err == nil {
			err = commit()
		}
		if err == nil {
			pcSwitches[s.call.Id]++
			s.changed = true
		}
		return err
	}
	if !bytes.Equal(pcCompact(team), pcCompact(merged)) {
		merged["version"] = json.Number("1")
		if err = pcReplace(file, pcPretty(merged), false); err != nil {
			return err
		}
	}
	if err = commit(); err != nil {
		return err
	}
	pcSwitches[s.call.Id]++
	s.changed = true
	if len(pcRows(local, "notes"))+len(pcRows(local, "todos")) > 0 && !s.call.Shared && s.alone() {
		return keep([]any{}, []any{})
	}
	return nil
}

func pcList(v any) []any {
	a, _ := v.([]any)
	return a
}

// What setup.json owns. Early versions kept it in the project's own file.
var pcSetupKeys = strings.Fields("setup-worktree setup-worktree-wait setupWorktreeMode teardownWorktree createWorktreeCommand projectActions projectActionsPrimaryId draftStarters hiddenSharedActionIds sharedTrust projectPath")
var pcSharedKeys = strings.Fields("version setupWorktree setupWorktreeWait teardownWorktree projectActions draftStarters plansDir")

func pcOwn(key string) bool { return slices.Contains(pcSetupKeys, key) }

func (s *pcStore) checkoutPath() string { return filepath.Join(s.dir, pcStem(s.call.Id)+".json") }

// nil means no such file. A value that is no object counts as an empty one.
func pcSetupDoc(path string) (*pcDoc, error) {
	raw, err := pcReadFile(path)
	if pcGone(err) || errors.Is(err, syscall.ENAMETOOLONG) {
		return nil, nil
	}
	if err != nil {
		return nil, pcNode(err, "open", path)
	}
	doc, err := pcDocument(raw)
	if doc == nil && err == nil {
		doc = &pcDoc{}
	}
	return doc, err
}

func (s *pcStore) checkout() (*pcDoc, error) {
	doc, err := pcSetupDoc(s.checkoutPath())
	if doc == nil && err == nil && pcStem(s.call.Id) != s.call.Id {
		doc, err = pcSetupDoc(filepath.Join(s.dir, s.call.Id+".json"))
	}
	if doc == nil && err == nil {
		doc = &pcDoc{}
	}
	return doc, err
}

func (s *pcStore) saveCheckout(doc *pcDoc) error {
	err := pcReplace(s.checkoutPath(), doc.pretty(), false)
	if err == nil && pcStem(s.call.Id) != s.call.Id {
		os.Remove(filepath.Join(s.dir, s.call.Id+".json"))
	}
	return err
}

func (s *pcStore) personal() (doc *pcDoc, early bool, err error) {
	if s.bad != nil {
		return nil, false, s.bad
	}
	if doc, err = pcSetupDoc(s.path("setup.json")); doc == nil && err == nil {
		early = true
		doc, err = s.checkout()
	}
	if err != nil {
		return nil, early, err
	}
	return doc.only(pcOwn), early, nil
}

func (s *pcStore) setupFile() (*pcDoc, error) {
	doc, _, err := s.personal()
	if err != nil {
		return nil, err
	}
	checkout, err := s.checkout()
	if err == nil && checkout.get("notesTodosInRepository") == true {
		doc.set("notesTodosInRepository", true)
	}
	return doc, err
}

// Setup that still lies in the project's own file leaves it.
func (s *pcStore) clearEarly() error {
	doc, err := s.checkout()
	if err != nil || !slices.ContainsFunc(pcSetupKeys, doc.has) {
		return err
	}
	return s.saveCheckout(doc.only(func(key string) bool { return !pcOwn(key) }))
}

var pcEncoded = regexp.MustCompile(`^path_[A-Za-z0-9_-]+$`)

func (s *pcStore) project(setup *pcDoc) string {
	if pcEncoded.MatchString(s.call.Id) {
		code := s.call.Id[5:]
		if len(code)%4 == 1 {
			code = code[:len(code)-1]
		}
		if raw, err := base64.RawURLEncoding.DecodeString(code); err == nil && len(raw) > 0 {
			return strings.ToValidUTF8(string(raw), "\uFFFD")
		}
	}
	return pcTrim(setup.get("projectPath"))
}

// .openchamber/project.json as read: status missing, ok or invalid.
type pcSharedFile struct {
	status, reason string
	unread         bool
	doc            *pcDoc
	config         pcObject
}

func pcSharedEmpty() pcObject {
	return pcObject{"setupWorktree": []any{}, "setupWorktreeWait": nil, "teardownWorktree": []any{}, "projectActions": []any{}, "draftStarters": []any{}, "plansDir": nil}
}

func pcReadShared(project string) pcSharedFile {
	if project == "" {
		return pcSharedFile{status: "missing", config: pcSharedEmpty()}
	}
	path := filepath.Join(project, ".openchamber", "project.json")
	raw, err := pcReadFile(path)
	if pcGone(err) {
		return pcSharedFile{status: "missing", config: pcSharedEmpty()}
	}
	out := pcSharedFile{status: "invalid", config: pcSharedEmpty()}
	if err != nil {
		out.reason, out.unread = pcNode(err, "open", path).Error(), true
		return out
	}
	doc, err := pcDocument(raw)
	if err != nil {
		out.reason = "invalid JSON: " + err.Error()
		return out
	}
	if doc == nil {
		out.reason = "not an object"
		return out
	}
	if n, ok := doc.get("version").(json.Number); !ok || pcOr(n, "") != "1" {
		out.reason = "unsupported version undefined"
		if doc.has("version") {
			out.reason = "unsupported version " + string(pcCompact(doc.get("version")))
		}
		return out
	}
	out.doc = doc
	patch := pcObject{}
	for _, key := range pcSharedKeys {
		if doc.has(key) {
			patch[key] = doc.get(key)
		}
	}
	for _, key := range pcSharedKeys[1:] {
		v, ok := patch[key]
		_, list := v.([]any)
		_, wait := v.(bool)
		switch {
		case !ok:
		case key == "setupWorktreeWait" && !wait:
			out.reason = "setupWorktreeWait must be a boolean"
		case key == "plansDir" && v != nil && pcPlansDir(v) == "":
			out.reason = "plansDir must be a relative path inside the repository"
		case key != "setupWorktreeWait" && key != "plansDir" && !list:
			out.reason = key + " must be an array"
		}
		if out.reason != "" {
			return out
		}
	}
	out.status = "ok"
	pcPatchShared(out.config, patch)
	return out
}

func pcPlansDir(v any) string {
	raw := strings.ReplaceAll(pcTrim(v), `\`, "/")
	if strings.HasPrefix(raw, "/") || len(raw) > 1 && raw[1] == ':' && (raw[0]|32) >= 'a' && (raw[0]|32) <= 'z' {
		return ""
	}
	parts := slices.DeleteFunc(strings.Split(raw, "/"), func(part string) bool { return part == "" || part == "." })
	if slices.Contains(parts, "..") {
		return ""
	}
	return strings.Join(parts, "/")
}

func (f pcSharedFile) plansDir() (string, error) {
	rel := ""
	if f.status == "ok" {
		rel = pcString(f.config["plansDir"])
	}
	if f.status == "invalid" {
		if f.doc == nil || f.doc.get("plansDir") != nil {
			if f.doc != nil {
				rel = pcPlansDir(f.doc.get("plansDir"))
			}
			if rel == "" {
				return "", pcFail(0, ".openchamber/project.json is invalid: %s", f.reason)
			}
		}
	}
	if rel == "" {
		rel = ".openchamber/plans"
	}
	return rel, nil
}

func pcSetupText(v any, limit int) string { return pcClip(pcTrim(v), limit) }

func pcSetupRows(key string, value any) []any {
	out := []any{}
	seen := map[string]bool{}
	for _, entry := range pcList(value) {
		row, _ := entry.(pcObject)
		name := pcTrim(row["name"])
		switch key {
		case "draftStarters":
			kind := pcString(row["type"])
			id := kind + ":" + name
			if (kind == "command" || kind == "skill") && name != "" && !seen[id] {
				seen[id] = true
				out = append(out, pcObject{"type": kind, "name": name})
			}
		case "projectActions":
			id, command := pcTrim(row["id"]), pcSetupText(row["command"], 4000)
			if id == "" || seen[id] || command == "" || name == "" {
				continue
			}
			seen[id] = true
			action := pcObject{"id": id, "name": pcClip(name, 80), "command": command, "icon": nil}
			if icon := pcTrim(row["icon"]); icon != "" {
				action["icon"] = icon
			}
			for field, limit := range map[string]int{"openUrl": 2000, "desktopOpenSshForward": 300} {
				if text := pcSetupText(row[field], limit); text != "" {
					action[field] = text
				}
			}
			if row["autoOpenUrl"] == true {
				action["autoOpenUrl"] = true
			}
			if row["runIn"] == "parent" {
				action["runIn"] = "parent"
			}
			platforms := []any{}
			for _, raw := range pcList(row["platforms"]) {
				p := strings.ToLower(pcTrim(raw))
				if (p == "linux" || p == "macos" || p == "windows") && !slices.Contains(platforms, any(p)) {
					platforms = append(platforms, p)
				}
			}
			if len(platforms) > 0 {
				action["platforms"] = platforms
			}
			out = append(out, action)
		case "hiddenSharedActionIds":
			if id := pcTrim(entry); id != "" && !seen[id] {
				seen[id] = true
				out = append(out, id)
			}
		default:
			if command := pcSetupText(entry, 4000); command != "" {
				out = append(out, command)
				if len(out) == 50 {
					return out
				}
			}
		}
	}
	return out
}

func pcListPatch(patch pcObject, key string) ([]any, bool, error) {
	v, ok := patch[key]
	if !ok {
		return nil, false, nil
	}
	list, valid := v.([]any)
	if !valid {
		kind := "an array"
		if key == "setupWorktree" || key == "teardownWorktree" {
			kind = "an array of commands"
		}
		return nil, true, pcFail(0, "%s must be %s", key, kind)
	}
	return pcSetupRows(key, list), true, nil
}

func pcPatchShared(config, patch pcObject) error {
	for _, key := range pcSharedKeys[1:] {
		v, ok := patch[key]
		if !ok {
			continue
		}
		switch key {
		case "setupWorktreeWait":
			if _, wait := v.(bool); v != nil && !wait {
				return pcFail(0, "setupWorktreeWait must be a boolean or null")
			}
			config[key] = v
		case "plansDir":
			config[key] = nil
			if text, isText := v.(string); v == nil || isText && strings.TrimFunc(text, pcSpace) == "" {
				continue
			}
			dir := pcPlansDir(v)
			if dir == "" {
				return pcFail(0, "plansDir must be a relative path inside the repository")
			}
			config[key] = dir
		default:
			rows, _, err := pcListPatch(patch, key)
			if err != nil {
				return err
			}
			config[key] = rows
		}
	}
	return nil
}

// Changes of setup.json by a request, in the order they are checked.
func pcPatchPersonal(doc *pcDoc, patch pcObject) error {
	set := func(key string, value any, keep bool) {
		if keep {
			doc.set(key, value)
		} else {
			doc.remove(key)
		}
	}
	stored := map[string]string{"setupWorktree": "setup-worktree", "setupWorktreeWait": "setup-worktree-wait"}
	for _, key := range strings.Fields("setupWorktree setupWorktreeWait teardownWorktree createWorktreeCommand projectActions projectActionsPrimaryId draftStarters hiddenSharedActionIds setupWorktreeMode sharedTrustHash notesTodosInRepository projectPath") {
		v, ok := patch[key]
		if !ok {
			continue
		}
		text, isText := v.(string)
		flag, isFlag := v.(bool)
		name := key
		if stored[key] != "" {
			name = stored[key]
		}
		switch key {
		case "setupWorktreeWait":
			if !isFlag {
				return pcFail(0, "setupWorktreeWait must be a boolean")
			}
			set(name, flag, true)
		case "createWorktreeCommand":
			if !isText {
				return pcFail(0, "createWorktreeCommand must be a string")
			}
			command := pcSetupText(text, 4000)
			set(name, command, command != "")
		case "projectActionsPrimaryId":
			if v != nil && !isText {
				return pcFail(0, "projectActionsPrimaryId must be a string or null")
			}
			set(name, pcTrim(text), pcTrim(text) != "")
		case "setupWorktreeMode":
			if text != "append" && text != "replace" {
				return pcFail(0, `setupWorktreeMode must be "append" or "replace"`)
			}
			set(name, text, true)
		case "sharedTrustHash":
			if v != nil && pcTrim(text) == "" {
				return pcFail(0, "sharedTrustHash must be a non-empty string or null")
			}
			set("sharedTrust", pcObject{"hash": pcTrim(text), "trustedAt": pcNow()}, v != nil)
		case "notesTodosInRepository":
			if !isFlag {
				return pcFail(0, "notesTodosInRepository must be a boolean")
			}
		case "projectPath":
			if !isText {
				return pcFail(0, "projectPath must be a string")
			}
			if path := pcTrim(text); path != "" {
				set(name, path, true)
			}
		default:
			rows, _, err := pcListPatch(patch, key)
			if err != nil {
				return err
			}
			set(name, rows, true)
		}
	}
	return nil
}

// Match the web client's JSON.stringify order and escaping for stored grants.
// Saving shared settings must not grant permission to run a changed command.
func pcSetupHash(shared pcObject) any {
	actions := slices.Clone(pcList(shared["projectActions"]))
	setup, teardown := pcList(shared["setupWorktree"]), pcList(shared["teardownWorktree"])
	if len(actions)+len(setup)+len(teardown) == 0 {
		return nil
	}
	slices.SortFunc(actions, func(a, b any) int {
		return slices.Compare(utf16.Encode([]rune(pcString(a.(pcObject)["id"]))), utf16.Encode([]rune(pcString(b.(pcObject)["id"]))))
	})
	var b bytes.Buffer
	b.WriteString(`{"setupWorktree":`)
	pcWrite(&b, setup)
	b.WriteString(`,"projectActions":[`)
	for i, v := range actions {
		if i > 0 {
			b.WriteByte(',')
		}
		pcWrite(&b, pcOnly(v.(pcObject), "id", "command", "runIn"))
	}
	b.WriteByte(']')
	if len(teardown) > 0 {
		b.WriteString(`,"teardownWorktree":`)
		pcWrite(&b, teardown)
	}
	b.WriteByte('}')
	return fmt.Sprintf("sha256:%x", sha256.Sum256(b.Bytes()))
}

func pcPersonalView(doc *pcDoc) pcObject {
	view := pcObject{"setupWorktreeWait": nil, "setupWorktreeMode": "append", "createWorktreeCommand": pcSetupText(doc.get("createWorktreeCommand"), 4000),
		"projectActionsPrimaryId": nil, "sharedTrust": nil, "notesTodosInRepository": doc.get("notesTodosInRepository") == true,
		"setupWorktree": pcSetupRows("setupWorktree", doc.get("setup-worktree"))}
	if wait, ok := doc.get("setup-worktree-wait").(bool); ok {
		view["setupWorktreeWait"] = wait
	}
	if doc.get("setupWorktreeMode") == "replace" {
		view["setupWorktreeMode"] = "replace"
	}
	for _, key := range []string{"teardownWorktree", "projectActions", "draftStarters", "hiddenSharedActionIds"} {
		view[key] = pcSetupRows(key, doc.get(key))
	}
	if id := pcTrim(doc.get("projectActionsPrimaryId")); id != "" && pcFind(pcList(view["projectActions"]), id) >= 0 {
		view["projectActionsPrimaryId"] = id
	}
	trust, _ := doc.get("sharedTrust").(pcObject)
	if hash := pcTrim(trust["hash"]); hash != "" {
		at := json.Number("0")
		if n, ok := trust["trustedAt"].(json.Number); ok {
			if f, err := n.Float64(); err == nil {
				at = pcNumber(f)
			}
		}
		view["sharedTrust"] = pcObject{"hash": hash, "trustedAt": at}
	}
	return view
}

// What applies to the project: the team's setup and the personal one together.
func (s *pcStore) setupView(doc *pcDoc) pcObject {
	personal := pcPersonalView(doc)
	file := pcReadShared(s.project(doc))
	shared := file.config
	hash := pcSetupHash(shared)
	trust, _ := personal["sharedTrust"].(pcObject)
	view := pcObject{"trust": pcObject{"hash": hash, "trusted": hash == nil || hash == trust["hash"]}, "projectActionsPrimaryId": personal["projectActionsPrimaryId"], "personal": personal,
		"setupWorktree": personal["setupWorktree"], "setupWorktreeWait": shared["setupWorktreeWait"] == true,
		"teardownWorktree": slices.Concat(pcList(shared["teardownWorktree"]), pcList(personal["teardownWorktree"]))}
	if personal["setupWorktreeMode"] != "replace" {
		view["setupWorktree"] = slices.Concat(pcList(shared["setupWorktree"]), pcList(personal["setupWorktree"]))
	}
	if personal["setupWorktreeWait"] != nil {
		view["setupWorktreeWait"] = personal["setupWorktreeWait"]
	}
	from := func(rows []any, v any, source string) []any {
		row := maps.Clone(v.(pcObject))
		row["source"] = source
		return append(rows, row)
	}
	actions, starters := []any{}, []any{}
	for _, v := range pcList(shared["projectActions"]) {
		id := pcString(v.(pcObject)["id"])
		if !slices.Contains(pcList(personal["hiddenSharedActionIds"]), any(id)) && pcFind(pcList(personal["projectActions"]), id) < 0 {
			actions = from(actions, v, "shared")
		}
	}
	for _, v := range pcList(personal["projectActions"]) {
		actions = from(actions, v, "personal")
	}
	for _, v := range pcList(shared["draftStarters"]) {
		starters = from(starters, v, "shared")
	}
	for _, v := range pcList(personal["draftStarters"]) {
		if !slices.ContainsFunc(pcList(shared["draftStarters"]), func(other any) bool { return reflect.DeepEqual(other, v) }) {
			starters = from(starters, v, "personal")
		}
	}
	view["projectActions"], view["draftStarters"] = actions, starters
	block := maps.Clone(shared)
	block["status"], block["path"] = file.status, ".openchamber/project.json"
	if file.reason != "" {
		block["reason"] = file.reason
	}
	view["shared"] = block
	return view
}

// Both setup files stay locked while one request changes them.
func (s *pcStore) holdSetup() (func(), error) {
	if s.bad != nil {
		return nil, s.bad
	}
	first, err := pcHold(s.path("setup.json"))
	if err != nil {
		return nil, err
	}
	second, err := pcHold(s.checkoutPath())
	if err != nil {
		first()
		return nil, err
	}
	return func() { second(); first() }, nil
}

func (s *pcStore) putSetup(patch pcObject) (pcObject, error) {
	if err := pcPatchPersonal(&pcDoc{}, patch); err != nil {
		return nil, err
	}
	release, err := s.holdSetup()
	if err != nil {
		return nil, err
	}
	defer release()
	doc, early, err := s.personal()
	if err != nil {
		return nil, err
	}
	checkout, err := s.checkout()
	if err != nil {
		return nil, err
	}
	pcPatchPersonal(doc, patch)
	was := checkout.get("notesTodosInRepository") == true
	on := was
	if flag, ok := patch["notesTodosInRepository"].(bool); ok {
		on = flag
	}
	commit := func() error {
		if err := pcReplace(s.path("setup.json"), doc.only(pcOwn).pretty(), false); err != nil {
			return err
		}
		if early || on != was {
			checkout.remove("notesTodosInRepository")
			if on {
				checkout.set("notesTodosInRepository", true)
			}
			if err := s.saveCheckout(checkout); err != nil {
				return err
			}
		}
		if early {
			return s.clearEarly()
		}
		return nil
	}
	if on != was {
		file := ""
		if project := s.project(doc); project != "" {
			file = filepath.Join(project, ".openchamber", "notes-todos.json")
		}
		err = s.move(on, file, commit)
	} else {
		err = commit()
	}
	if err != nil {
		return nil, err
	}
	if on {
		doc.set("notesTodosInRepository", true)
	}
	return s.setupView(doc), nil
}

func (s *pcStore) putShared(patch pcObject) (pcObject, error) {
	release, err := s.holdSetup()
	if err != nil {
		return nil, err
	}
	defer release()
	doc, early, err := s.personal()
	if err != nil {
		return nil, err
	}
	project := s.project(doc)
	if info, err := os.Stat(project); project == "" || err != nil || !info.IsDir() {
		return nil, pcFail(0, "project checkout not found")
	}
	file := pcReadShared(project)
	if file.unread {
		return nil, pcFail(0, "%s", file.reason)
	}
	if err = pcPatchShared(file.config, patch); err != nil {
		return nil, err
	}
	next := &pcDoc{}
	next.set("version", 1)
	for _, key := range pcSharedKeys[1:] {
		v := file.config[key]
		if rows, ok := v.([]any); v == nil || ok && len(rows) == 0 {
			continue
		}
		if key == "projectActions" {
			rows := []any{}
			for _, entry := range pcList(v) {
				action := maps.Clone(entry.(pcObject))
				if action["icon"] == nil {
					delete(action, "icon")
				}
				rows = append(rows, action)
			}
			v = rows
		}
		next.set(key, v)
	}
	if file.doc != nil {
		for _, key := range file.doc.keys {
			if !slices.Contains(pcSharedKeys, key) {
				next.keys = append(next.keys, key)
				next.values[key] = file.doc.values[key]
			}
		}
	}
	path := filepath.Join(project, ".openchamber", "project.json")
	if len(next.keys) > 1 {
		err = pcReplace(path, append(next.pretty(), '\n'), false)
	} else if err = os.Remove(path); err != nil && !pcGone(err) {
		err = pcNode(err, "rm", path)
	} else {
		err = nil
		os.Remove(filepath.Dir(path))
	}
	if err != nil {
		return nil, err
	}
	doc.remove("sharedTrust")
	if hash := pcSetupHash(file.config); hash != nil {
		doc.set("sharedTrust", pcObject{"hash": hash, "trustedAt": pcNow()})
	}
	if err = pcReplace(s.path("setup.json"), doc.pretty(), false); err != nil {
		return nil, err
	}
	if early {
		if err = s.clearEarly(); err != nil {
			return nil, err
		}
	}
	checkout, err := s.checkout()
	if err != nil {
		return nil, err
	}
	if checkout.get("notesTodosInRepository") == true {
		doc.set("notesTodosInRepository", true)
	}
	return s.setupView(doc), nil
}

func pcTodoList(v any) bool {
	list, ok := v.([]any)
	for _, entry := range list {
		row, isRow := entry.(pcObject)
		_, id := row["id"].(string)
		_, text := row["text"].(string)
		done, given := row["completed"]
		_, flag := done.(bool)
		at, dated := row["createdAt"]
		_, number := at.(json.Number)
		ok = ok && isRow && id && text && (!given || flag) && (!dated || number)
	}
	return ok
}

// One address of the old server: what its body must be, then the work.
func (s *pcStore) serve(route int, body any) (int, pcObject, error) {
	b, object := body.(pcObject)
	refuse := func(message string) (int, pcObject, error) { return 0, nil, pcFail(400, "%s", message) }
	wrong := func(key, kind string) bool {
		v, ok := b[key]
		_, text := v.(string)
		_, flag := v.(bool)
		return ok && !(kind == "string" && text || kind == "boolean" && flag)
	}
	switch route {
	case 1251, 1253, 1255, 1256, 1258, 1260, 1267, 1268:
		if !object {
			return refuse("Body must be an object")
		}
	}
	status := 200
	var out pcObject
	var err error
	switch route {
	case 1250:
		out, err = s.view()
	case 1251:
		if !pcTodoList(b["todos"]) {
			return refuse("todos must be an array of todo items")
		}
		store, given := b["store"]
		token := pcString(store)
		if list, ok := store.([]any); ok && len(list) == 1 {
			token = pcString(list[0]) // `${["local:x"]}`
		}
		if given && !strings.HasPrefix(token, "local:") && !strings.HasPrefix(token, "repository:") {
			return refuse("store must be the notesTodosStore token of a read")
		}
		if _, ok := store.(string); given && !ok {
			store = false
		}
		out, err = s.putTodos(pcList(b["todos"]), store)
	case 1252:
		if _, ok := b["text"].(string); !ok {
			return refuse("text must be a string")
		}
		if wrong("id", "string") {
			return refuse("id must be a string")
		}
		status = 201
		_, out, err = s.addTodo(pcOnly(b, "text", "id", "planId", "dependsOn"))
	case 1253:
		if wrong("text", "string") {
			return refuse("text must be a string")
		}
		if wrong("completed", "boolean") {
			return refuse("completed must be a boolean")
		}
		out, err = s.changeTodo(b)
	case 1254:
		out, err = s.dropTodo()
	case 1255:
		if _, ok := b["body"].(string); !ok {
			return refuse("body must be a string")
		}
		if source, ok := b["source"]; ok && !pcSource(source) {
			return refuse("source must be manual, selection, or agent")
		}
		if origin, ok := b["origin"]; ok {
			if _, ok = origin.(pcObject); !ok {
				return refuse("origin must be an object")
			}
		}
		status = 201
		out, err = s.addNote(b)
	case 1256:
		if wrong("body", "string") {
			return refuse("body must be a string")
		}
		if wrong("pinned", "boolean") {
			return refuse("pinned must be a boolean")
		}
		out, err = s.changeNote(pcOnly(b, "body", "pinned", "planId"))
	case 1257:
		out, err = s.dropNote()
	case 1258:
		if _, ok := b["body"].(string); !ok {
			return refuse("body must be a string")
		}
		if wrong("title", "string") {
			return refuse("title must be a string")
		}
		status = 201
		out, err = s.addPlan(b)
	case 1259:
		out, err = s.openPlan()
	case 1260:
		if _, ok := b["raw"].(string); !ok {
			return refuse("raw must be a string")
		}
		out, err = s.savePlan(b)
	case 1261:
		pinned, ok := b["pinned"].(bool)
		if !ok {
			return refuse("pinned must be a boolean")
		}
		out, err = s.pinPlan(pinned)
	case 1262:
		out, err = s.dropPlan()
	case 1263:
		out, err = s.sharePlan()
	case 1264:
		out, err = s.unsharePlan()
	case 1265:
		session, given := b["sessionId"]
		if _, ok := session.(string); !given || !ok && session != nil {
			return refuse("sessionId must be a string or null")
		}
		out, err = s.linkPlan(session)
	case 1266:
		var doc *pcDoc
		if doc, err = s.setupFile(); err == nil {
			out = s.setupView(doc)
			out["platform"] = map[string]any{"linux": "linux", "darwin": "macos", "windows": "windows"}[plat.Name]
		}
	case 1267:
		out, err = s.putSetup(b)
	case 1268:
		out, err = s.putShared(b)
	default:
		err = pcFail(404, "Not found")
	}
	return status, out, err
}

func pcExecute(c pcCall) (int, []byte, int) {
	pcLock.Lock()
	defer pcLock.Unlock()
	s := pcStore{call: c, dir: filepath.Join(c.Profile, "projects")}
	status, out, err := 0, pcObject(nil), error(nil)
	id := strings.TrimFunc(c.Id, pcSpace)
	s.call.Id = id
	if s.call.Storage == "" {
		s.call.Storage = id
	}
	var body any
	if c.Body != "" {
		body, err = pcParse([]byte(c.Body))
	}
	known := func() error {
		if id == "" {
			return pcFail(400, "projectId is required")
		}
		if !pcID.MatchString(id) {
			return pcFail(400, "projectId contains unsupported characters")
		}
		return nil
	}
	if err == nil && c.Route <= pcFirstSchedule {
		s.bad = known()
		status, out = 200, pcObject{}
		if c.Route == pcFirstSchedule {
			if err = s.bad; err == nil {
				err = s.firstSchedule()
			}
		} else {
			err = s.adopt(c.Route)
		}
	} else if err == nil && c.Route == 182 {
		input, _ := body.(pcObject)
		if err = known(); err == nil {
			out, err = s.knowledge(input)
		}
		status = 200
	} else if err == nil {
		// A wrong body is refused before a wrong project.
		s.bad = known()
		status, out, err = s.serve(c.Route, body)
	}
	if err != nil {
		fault, ok := err.(*pcError)
		if !ok {
			fault = &pcError{message: err.Error()}
		}
		has := func(words ...string) bool {
			return slices.ContainsFunc(words, func(word string) bool { return strings.Contains(fault.message, word) })
		}
		status = 500
		switch {
		case fault.status != 0:
			status = fault.status
		case has("is required", "unsupported characters"), c.Route >= 1266 && c.Route <= 1268 && has("must be", "not found"):
			status = 400
		}
		if c.Route >= 1266 && c.Route <= 1268 && fault.status != 0 && !has("must be", "is required", "unsupported characters", "not found") {
			status = 500
		}
		out = pcObject{"error": fault.message}
		if fault.code == "plan_file_too_large" {
			out["code"] = fault.code
		}
	}
	changes := 0
	if s.changed {
		changes++
	}
	if s.again {
		changes++
	}
	return status, pcCompact(out), changes
}

// A project that gets a new identity takes along what it has saved. Item names
// the folder it leaves and Storage the one it goes to.
func (s *pcStore) adopt(route int) error {
	if s.bad != nil {
		return s.bad
	}
	source := *s
	source.call.Storage = s.call.Item
	if !pcID.MatchString(source.call.Storage) || !pcID.MatchString(s.call.Storage) {
		return pcFail(400, "projectId contains unsupported characters")
	}
	if source.call.Storage == s.call.Storage {
		return nil
	}
	if route == pcAdoptSetup {
		return s.adoptSetup(&source)
	}
	return s.adoptContext(&source)
}

func pcUnion(into, from []any, key func(any) string) []any {
	out := slices.Clone(into)
	for _, v := range from {
		if !slices.ContainsFunc(into, func(kept any) bool { return key(kept) == key(v) }) {
			out = append(out, v)
		}
	}
	return out
}

func pcRowID(v any) string { return pcString(v.(pcObject)["id"]) }

func (s *pcStore) adoptSetup(source *pcStore) error {
	release, err := pcHold(s.path("setup.json"))
	if err != nil {
		return err
	}
	defer release()
	other, err := pcHold(source.path("setup.json"))
	if err != nil {
		return err
	}
	defer other()
	from, early, err := source.personal()
	if err != nil {
		return err
	}
	if len(from.keys) > 0 {
		if early {
			if err = pcReplace(source.path("setup.json"), from.pretty(), false); err != nil {
				return err
			}
		}
		into, err := pcSetupDoc(s.path("setup.json"))
		if err != nil {
			return err
		}
		if into == nil {
			into = &pcDoc{}
		}
		joined := &pcDoc{}
		for _, doc := range []*pcDoc{from, into} {
			for _, key := range doc.keys {
				joined.set(key, doc.get(key))
			}
		}
		for stored, key := range map[string]string{"setup-worktree": "setupWorktree", "teardownWorktree": "teardownWorktree", "hiddenSharedActionIds": "hiddenSharedActionIds", "projectActions": "projectActions", "draftStarters": "draftStarters"} {
			if !joined.has(stored) {
				continue
			}
			name := pcString
			switch key {
			case "projectActions":
				name = pcRowID
			case "draftStarters":
				name = func(v any) string {
					row := v.(pcObject)
					return pcString(row["type"]) + ":" + pcString(row["name"])
				}
			}
			joined.set(stored, pcUnion(pcSetupRows(key, into.get(stored)), pcSetupRows(key, from.get(stored)), name))
		}
		if err = pcReplace(s.path("setup.json"), joined.only(pcOwn).pretty(), false); err != nil {
			return err
		}
	}
	checkout, err := pcHold(s.checkoutPath())
	if err != nil {
		return err
	}
	defer checkout()
	return s.clearEarly()
}

func (s *pcStore) adoptContext(source *pcStore) error {
	into, missing, err := pcContextFile(s.path("context.json"))
	if err != nil {
		return err
	}
	if !missing && into == nil {
		return pcFail(0, "Stored project context %s is malformed", s.path("context.json"))
	}
	from, gone, err := pcContextFile(source.path("context.json"))
	if err != nil {
		return err
	}
	if gone {
		if _, err = source.migrate(pcNow()); err != nil {
			return err
		}
	}
	plans, err := os.ReadDir(source.path("plans"))
	if err != nil && !pcGone(err) {
		return pcNode(err, "scandir", source.path("plans"))
	}
	if len(plans) > 0 {
		if err = os.MkdirAll(s.path("plans"), 0777); err != nil {
			return pcNode(err, "mkdir", s.path("plans"))
		}
	}
	for _, plan := range plans {
		to := s.path("plans", plan.Name())
		if _, err = os.Stat(to); err != nil {
			if err = os.Rename(source.path("plans", plan.Name()), to); err != nil {
				return pcNode(err, "rename", source.path("plans", plan.Name()))
			}
		}
	}
	if from, gone, err = pcContextFile(source.path("context.json")); err != nil || gone {
		return err
	}
	if from == nil {
		return pcFail(0, "Stored project context %s is malformed", source.path("context.json"))
	}
	now := pcNow()
	next := maps.Clone(from)
	maps.Copy(next, into)
	next["version"] = json.Number("2")
	next["notes"] = pcUnion(pcNotes(into["notes"], now), pcNotes(from["notes"], now), pcRowID)
	next["todos"] = pcUnion(pcTodos(into["todos"], now), pcTodos(from["todos"], now), pcRowID)
	next["plans"] = pcUnion(pcPlans(into["plans"], now), pcPlans(from["plans"], now), pcRowID)
	links := pcSessions(from["planSessions"])
	maps.Copy(links, pcSessions(into["planSessions"]))
	next["planSessions"] = links
	return pcReplace(s.path("context.json"), pcPretty(next), true)
}

// The scheduler writes the file of every listed project as the server starts.
func (s *pcStore) firstSchedule() error {
	release, err := pcHold(s.checkoutPath())
	if err != nil {
		return err
	}
	defer release()
	doc, err := s.checkout()
	if err != nil {
		return err
	}
	was := doc.pretty()
	doc.set("version", json.Number("1"))
	if _, ok := doc.get("scheduledTasks").([]any); !ok {
		doc.set("scheduledTasks", []any{})
	}
	if bytes.Equal(was, doc.pretty()) {
		return nil
	}
	return s.saveCheckout(doc)
}

// Calls this server makes itself, never a request.
const (
	pcAdoptSetup = 1 + iota
	pcAdoptContext
	pcFirstSchedule
)

// Only fields named by the control contract can become storage inputs.
// In particular no request field establishes the calling session.
func pcKnowledgeInput(c *pcCall, in pcObject) (pcObject, string) {
	c.knowledge, c.Item = c.Item, pcTrim(in["id"])
	has := func(k string) bool { _, ok := in[k]; return ok }
	kind := pcString(in["kind"])
	b := pcObject{"kind": kind}
	validKind := kind == "note" || kind == "plan" || kind == "todo"
	if c.knowledge == "knowledge.list" {
		c.Route = 1250
		if has("planId") {
			id := pcTrim(in["planId"])
			if id == "" {
				return nil, "planId must be a non-empty string"
			}
			b["planId"] = id
		}
		if _, ok := in["ready"].(bool); has("ready") && !ok {
			return nil, "ready must be a boolean"
		}
		b["ready"] = in["ready"] == true
		if has("kind") && !validKind {
			return nil, "kind must be note, todo, plan"
		}
		return b, ""
	}
	if c.knowledge == "knowledge.show" && kind != "plan" {
		return nil, "kind must be plan"
	}
	if !validKind {
		return nil, "kind must be note, todo, plan"
	}
	if c.knowledge != "knowledge.save" {
		if c.Item == "" {
			return nil, "id must be a non-empty string"
		}
		switch c.knowledge {
		case "knowledge.show":
			c.Route = 1259
		case "knowledge.delete":
			c.Route = map[string]int{"todo": 1254, "note": 1257, "plan": 1262}[kind]
		default:
			return nil, "Invalid action"
		}
		return b, ""
	}
	if kind == "todo" && has("expected") {
		return nil, "expected applies to notes and plans; a todo save changes only the fields it names"
	}
	for _, key := range map[string][]string{"note": {"dependsOn", "sessionId"}, "todo": {"sessionId"}, "plan": {"planId", "dependsOn"}}[kind] {
		if has(key) {
			return nil, key + " does not apply to a " + kind
		}
	}
	create := !has("id")
	if kind == "plan" && has("sessionId") {
		if create {
			return nil, "sessionId links an existing plan: save the plan first, then pass its id"
		}
		if has("body") || has("expected") {
			return nil, "Save the plan markdown and its sessionId in separate calls"
		}
		if in["sessionId"] != nil && pcTrim(in["sessionId"]) == "" {
			return nil, "sessionId must be a non-empty string"
		}
		if c.Item == "" {
			return nil, "id must be a non-empty string"
		}
		c.Route = 1265
		b["sessionId"] = in["sessionId"]
		return b, ""
	}
	if create && has("expected") {
		return nil, "expected requires an id: pass the id of the note or plan you are replacing, or leave expected out to create"
	}
	if kind == "todo" && has("completed") {
		if _, ok := in["completed"].(bool); !ok {
			return nil, "completed must be a boolean"
		}
		b["completed"] = in["completed"]
	}
	if kind != "plan" && !create && c.Item == "" {
		return nil, "id must be a non-empty string"
	}
	if kind == "note" && has("expected") {
		if _, ok := in["expected"].(string); !ok {
			return nil, "expected must be a string"
		}
		b["expectedBody"] = in["expected"]
	}
	body := pcString(in["body"])
	if create || kind == "plan" || has("body") {
		if pcTrim(body) == "" {
			return nil, "body must be a non-empty string"
		}
		maximum := map[string]int{"todo": 1000, "note": 3000, "plan": 200000}[kind]
		if pcClip(body, maximum) != body {
			return nil, fmt.Sprintf("body must be at most %d characters", maximum)
		}
	}
	switch kind {
	case "plan":
		if create {
			if !pcHeading.MatchString(body) {
				return nil, "A plan starts with a # title line"
			}
			c.Route = 1258
			b["title"], b["body"] = pcMarkdown(body)
		} else {
			if c.Item == "" {
				return nil, "id must be a non-empty string"
			}
			c.Route = 1260
			b["raw"] = body
			if has("expected") {
				if _, ok := in["expected"].(string); !ok {
					return nil, "expected must be a string"
				}
				b["expectedRaw"] = in["expected"]
			}
		}
	case "note":
		if create {
			if strings.TrimFunc(c.Session, pcSpace) == "" {
				return nil, "Creating a note requires a calling session"
			}
			c.Route = 1255
			b["source"], b["origin"] = "agent", pcObject{"sessionId": c.Session}
			b["body"] = body
			break
		}
		c.Route = 1256
		if !has("body") && !has("planId") {
			return nil, "body or planId is required to change a note"
		}
		if has("body") {
			b["body"] = body
		}
	case "todo":
		c.Route = 1253
		if create {
			c.Route = 1252
		}
		if !has("body") && !has("completed") && !has("planId") && !has("dependsOn") {
			return nil, "body, completed, planId or dependsOn is required to change a todo"
		}
		if has("body") {
			b["text"] = body
		}
	}
	if has("planId") {
		b["planId"] = nil
		if in["planId"] != nil {
			id := pcTrim(in["planId"])
			if id == "" {
				return nil, "planId must be a non-empty string or null"
			}
			b["planId"] = id
		}
	}
	if has("dependsOn") {
		values, ok := in["dependsOn"].([]any)
		if !ok {
			return nil, "dependsOn must be an array of todo ids"
		}
		deps := []any{}
		seen := map[string]bool{}
		for _, value := range values {
			id := pcTrim(value)
			if id == "" {
				return nil, "dependsOn must be an array of todo ids"
			}
			if !seen[id] {
				deps = append(deps, id)
				seen[id] = true
			}
		}
		b["dependsOn"] = deps
	}
	return b, ""
}

var pcHeading = regexp.MustCompile(`^\s*#\s+\S`)

// The same entries for an agent's tool, which answers with one of them.
func (s *pcStore) knowledge(in pcObject) (pcObject, error) {
	if in == nil {
		in = pcObject{}
	}
	b, message := pcKnowledgeInput(&s.call, in)
	if message != "" {
		return nil, pcFail(400, "%s", message)
	}
	kind, id := pcString(b["kind"]), s.call.Item
	lost := func(err error) error {
		if fault, ok := err.(*pcError); ok && fault.status == 404 && kind != "todo" {
			return pcFail(404, "%s not found: %s", map[string]string{"note": "Note", "plan": "Plan"}[kind], id)
		}
		return err
	}
	entry := func(plan pcObject, path string) pcObject {
		out := pcOnly(plan, "id", "title", "source", "createdAt", "progress", "session")
		out["path"] = path
		return out
	}
	switch s.call.Route {
	case 1250:
		return s.knowledgeList(b, entry)
	case 1252:
		todo, _, err := s.addTodo(b)
		return pcObject{"todo": todo}, err
	case 1253:
		next, err := s.changeTodo(b)
		if err != nil {
			return nil, err
		}
		rows := pcRows(next, "todos")
		return pcObject{"todo": rows[pcFind(rows, id)]}, nil
	case 1254, 1257, 1262:
		err := map[int]func() (pcObject, error){1254: s.dropTodo, 1257: s.dropNote, 1262: s.dropPlan}[s.call.Route]
		_, failed := err()
		return pcObject{"deleted": true}, lost(failed)
	case 1255, 1256:
		save := s.addNote
		if s.call.Route == 1256 {
			save = s.changeNote
		}
		out, err := save(b)
		if err != nil {
			return nil, lost(err)
		}
		return pcObject{"note": out["note"]}, nil
	case 1259:
		out, err := s.openPlan()
		if err != nil {
			return nil, lost(err)
		}
		return pcOnly(out, "id", "title"), nil
	}
	var out pcObject
	var err error
	switch s.call.Route {
	case 1258:
		out, err = s.addPlan(b)
	case 1260:
		out, err = s.savePlan(b)
	default:
		out, err = s.linkPlan(b["sessionId"])
	}
	if err != nil {
		return nil, lost(err)
	}
	plan, _ := out["plan"].(pcObject)
	s.call.Item = pcString(plan["id"])
	stored, err := s.openPlan()
	if err != nil {
		return nil, lost(err)
	}
	reply := pcObject{"plan": entry(plan, pcString(stored["path"]))}
	if s.call.Route != 1265 && pcProgress(pcString(in["body"])) == nil {
		reply["warning"] = `This plan has no "## Steps" checklist ("- [ ] step" lines under a "## Steps" heading), so its progress cannot be shown. Add one with the plan's coarse steps.`
	}
	return reply, nil
}

func (s *pcStore) knowledgeList(b pcObject, entry func(pcObject, string) pcObject) (pcObject, error) {
	view, err := s.view()
	if err != nil {
		return nil, err
	}
	done := map[any]bool{}
	for _, v := range pcRows(view, "todos") {
		row := v.(pcObject)
		done[row["id"]] = row["completed"] == true
	}
	out := pcObject{}
	for _, kind := range []string{"note", "todo", "plan"} {
		list := []any{}
		for _, v := range pcRows(view, kind+"s") {
			row := v.(pcObject)
			link := row["planId"]
			if kind == "plan" {
				link = row["id"]
			}
			waits := row["completed"] == true || slices.ContainsFunc(pcList(row["dependsOn"]), func(id any) bool { return !done[id] })
			if b["kind"] != "" && b["kind"] != kind || b["planId"] != nil && link != b["planId"] || kind == "todo" && b["ready"] == true && waits {
				continue
			}
			if kind == "plan" {
				dir := s.path("plans")
				if row["source"] == "shared" {
					dir = pcString(view["sharedPlansDir"])
				}
				if dir == "" {
					continue
				}
				row = entry(row, filepath.Join(dir, pcString(row["file"])))
			}
			list = append(list, row)
		}
		out[kind+"s"] = list
	}
	if b["kind"] == "" || b["kind"] == "plan" {
		if failed := view["sharedPlansError"]; failed != nil {
			out["sharedPlansError"] = failed
		}
	}
	return out, nil
}

// Status, whether a window has something new to load, and the answer's size.
//
//export oc_project_context
func oc_project_context(p *C.char, n C.uint64_t, out *C.char, capacity C.uint64_t) C.uint64_t {
	var c pcCall
	if n > 80<<20 || capacity > 1<<30 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &c) != nil {
		return 0
	}
	status, body, changes := pcExecute(c)
	if len(body) > int(capacity) {
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(capacity)), body)
	result := C.uint64_t(status*100000000 + len(body))
	return result + C.uint64_t(changes)*1000000000000
}
