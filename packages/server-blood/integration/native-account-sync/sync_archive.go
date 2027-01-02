package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"path"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

type syncItem struct {
	Body        []byte         `json:"body"`
	ContentType string         `json:"contentType"`
	Meta        map[string]any `json:"meta"`
}

func syncPretty(value any) []byte {
	var out bytes.Buffer
	writer := json.NewEncoder(&out)
	writer.SetEscapeHTML(false)
	writer.SetIndent("", "  ")
	if writer.Encode(value) != nil {
		return nil
	}
	return out.Bytes()
}

func syncPath(name, key string) string {
	if !regexp.MustCompile(`^[a-z][a-z0-9-]*$`).MatchString(name) || strings.HasPrefix(key, "$") {
		return ""
	}
	for _, part := range strings.Split(key, "/") {
		if !regexp.MustCompile(`^(?:[^%]|%2[45F])*$`).MatchString(part) {
			return ""
		}
		part = strings.NewReplacer("%24", "$", "%25", "%", "%2F", "_", "\\", "_", "\x00", "_").Replace(part)
		if part == "" {
			part = "_"
		}
		if strings.Trim(part, ".") == "" {
			part = strings.Repeat("_", len(part))
		}
		name += "/" + part
	}
	return name
}

func syncTarName(name string) bool {
	if len(name) <= 100 {
		return true
	}
	for i := range name {
		if name[i] == '/' && i <= 155 && len(name)-i-1 <= 100 {
			return true
		}
	}
	return false
}

func syncArchive(raw []byte, include bool) []byte {
	var doc struct {
		Lease struct {
			Active, Allowed, Secrets bool
			Keyspace                 string
			Generation               int
		}
		Remote   map[string]map[string]*syncItem
		Rejected map[string]int
		Retired  map[string]bool
		Omitted  map[string]bool
	}
	if json.Unmarshal(raw, &doc) != nil || !doc.Lease.Active || !doc.Lease.Allowed || doc.Lease.Keyspace == "" || doc.Lease.Generation <= 0 {
		return nil
	}
	now := parityNow().UTC()
	stamp := now.Format("2006-01-02")
	root := "openchamber-export-" + stamp + "/"
	type file struct {
		name string
		body []byte
	}
	files := []file{}
	seen := map[string]bool{}
	renamed := map[string]string{}
	size := 0
	add := func(p string, b []byte) {
		name := root + p
		for i := 2; seen[name]; i++ {
			name = fmt.Sprintf("%s%s.%d", root, p, i)
		}
		if !syncTarName(name) {
			short := "long-names/" + fmt.Sprintf("%x", sha256.Sum256([]byte(name)))[:24]
			renamed[short] = p
			name = root + short
		}
		seen[name] = true
		size += len(b) + 1024
		files = append(files, file{name, b})
	}
	spaces := []map[string]any{}
	names := []string{}
	for name := range doc.Omitted {
		if name != "secrets" && name != "ssh-keys" || (include && doc.Lease.Secrets) {
			return nil
		}
		names = append(names, name)
	}
	for name, rows := range doc.Remote {
		if len(rows) > 0 || doc.Rejected[name] > 0 || doc.Retired[name] {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	for _, name := range names {
		report := map[string]any{"namespace": name, "items": 0, "left": nil, "rejected": 0}
		spaces = append(spaces, report)
		if (name == "secrets" || name == "ssh-keys") && !(include && doc.Lease.Secrets) {
			report["left"] = "secrets"
			continue
		}
		report["rejected"] = doc.Rejected[name]
		keys := []string{}
		for key, item := range doc.Remote[name] {
			if item != nil && !strings.HasPrefix(key, "$") {
				keys = append(keys, key)
			}
		}
		sort.Strings(keys)
		for _, key := range keys {
			item := doc.Remote[name][key]
			p := syncPath(name, key)
			if p == "" {
				return nil
			}
			if item.ContentType == "application/json" {
				var value any
				if json.Unmarshal(item.Body, &value) != nil {
					add(p+".bin", item.Body)
				} else {
					if obj, ok := value.(map[string]any); ok && name == "memory" {
						title, a := obj["title"].(string)
						body, b := obj["body"].(string)
						_, c := obj["type"].(string)
						_, d := obj["type"]
						if a && b && (c || !d) {
							add(p+".md", []byte("# "+title+"\n\n"+body+"\n"))
						}
					}
					add(p+".json", syncPretty(value))
				}
			} else {
				if name == "plans" && !regexp.MustCompile(`^\.[A-Za-z0-9]+$`).MatchString(path.Ext(p)) {
					p += ".md"
				}
				add(p, item.Body)
				if len(item.Meta) > 0 {
					add(p+".meta.json", syncPretty(item.Meta))
				}
			}
			if size > 64<<20 {
				return nil
			}
		}
		report["items"] = len(keys)
	}
	report := map[string]any{"exportedAt": now.UnixMilli(), "keyspace": doc.Lease.Keyspace, "generation": doc.Lease.Generation, "complete": true, "namespaces": spaces}
	head := []file{{root + "export.json", syncPretty(report)}}
	if len(renamed) > 0 {
		head = append(head, file{root + "long-names.json", syncPretty(renamed)})
	}
	var buf bytes.Buffer
	buf.WriteString(stamp)
	zip := gzip.NewWriter(&buf)
	w := tar.NewWriter(zip)
	for _, f := range append(head, files...) {
		if !utf8.ValidString(f.name) {
			return nil
		}
		h := tar.Header{Name: f.name, Typeflag: tar.TypeReg, Mode: 0600, Size: int64(len(f.body)), ModTime: now.Truncate(time.Second)}
		if w.WriteHeader(&h) != nil {
			return nil
		}
		if _, err := w.Write(f.body); err != nil {
			return nil
		}
	}
	if w.Close() != nil || zip.Close() != nil || buf.Len() > 64<<20 {
		return nil
	}
	return buf.Bytes()
}
