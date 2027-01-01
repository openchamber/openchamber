package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// Every kind this machine syncs, in the order main runs them.
func (r *acctRuntime) syncAdapters(at acctPlace) []*acctAdapter {
	config := r.configStore(at)
	return []*acctAdapter{r.profileKind(), r.themesKind(), r.promptsKind(), r.snippetsKind(),
		r.markdownKind("agents", "agent", "modes", "mode"), r.markdownKind("commands", "command"),
		r.skillsKind(), r.pluginsKind(), r.catalogsKind(),
		r.secretsKind(config), r.sshKind(), r.signinsKind(at), config.documentKind(), config.serversKind(),
		r.memoryKind(), r.contextKind("notes"), r.contextKind("todos"), r.plansKind(),
		r.tasksKind(at), r.extensionsKind(), r.foldersKind(at), r.draftsKind()}
}

func (r *acctRuntime) markdownKind(ns string, legacy ...string) *acctAdapter {
	roots := []string{filepath.Join(r.code, ns)}
	for _, name := range legacy {
		roots = append(roots, filepath.Join(r.code, name))
	}
	return acctTree{roots, []string{"global"}, func(name string) bool { return strings.HasSuffix(name, ".md") }}.adapter(ns)
}

// snippets.ts.
type acctSnippet struct {
	path, fingerprint string
	duplicate         bool
}

var (
	acctSnippetFile = regexp.MustCompile(`(?i)^[a-z0-9][a-z0-9_-]{0,79}\.md$`)
	acctSnippetKey  = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,79}\.md$`)
)

func (r *acctRuntime) snippetFiles() (out acctMap[acctSnippet]) {
	for _, root := range []string{filepath.Join(r.code, "snippets"), filepath.Join(r.code, "snippet")} {
		stat := acctLstat(root)
		if stat == nil {
			continue
		}
		if !stat.IsDir() {
			acctMissing("Snippet folder is not a directory")
		}
		for _, entry := range acctMust(os.ReadDir(root)) {
			if !acctSnippetFile.MatchString(entry.Name()) || !strings.HasSuffix(entry.Name(), ".md") {
				continue
			}
			file := filepath.Join(root, entry.Name())
			stat := acctMust(os.Lstat(file))
			if !stat.Mode().IsRegular() {
				acctMissing("Snippet is not a regular file")
			}
			name := strings.ToLower(entry.Name())
			out.set(name, acctSnippet{file, fmt.Sprintf("%s:%d:%d", file, stat.ModTime().UnixNano(), stat.Size()), out.has(name)})
		}
	}
	return out
}

func (r *acctRuntime) snippetsKind() *acctAdapter {
	fileOf := func(key string) string {
		if parts := acctExact(key); len(parts) == 2 && parts[0] == "global" && acctSnippetKey.MatchString(parts[1]) {
			return parts[1]
		}
		return ""
	}
	listing := func() (out []acctLocal) {
		files := r.snippetFiles()
		for _, name := range files.keys {
			file := files.m[name]
			out = append(out, acctLocal{acctKey("global", name), "global", fmt.Sprintf("%s:%v", file.fingerprint, file.duplicate)})
		}
		return out
	}
	put := func(op acctOp) acctResult {
		name := fileOf(op.key)
		if name == "" || op.scope != "global" {
			return acctResultOf(op.key, "rejected", "Invalid snippet key")
		}
		files := r.snippetFiles()
		current, found := files.m[name]
		var revision *string
		if found {
			revision = acctText(acctRevision(acctMust(os.ReadFile(current.path))))
		}
		if !acctSame(revision, op.expected) {
			return acctResultOf(op.key, "changed", "")
		}
		if op.item == nil {
			if current.duplicate {
				return acctResultOf(op.key, "deferred", "A second local snippet uses this filename")
			}
			if found {
				if err := os.Remove(current.path); err != nil {
					panic(err)
				}
			}
			return acctApplied(op.key, nil)
		}
		if !utf8.Valid(op.item.Body) {
			panic(errors.New("Snippet is not UTF-8"))
		}
		file := current.path
		if !found {
			dir := filepath.Join(r.code, "snippet")
			if _, err := os.Stat(dir); err != nil {
				if _, err = os.Stat(filepath.Join(r.code, "snippets")); err == nil {
					dir = filepath.Join(r.code, "snippets")
				}
			}
			file = filepath.Join(dir, name)
		}
		acctReplace(file, op.item.Body, 0644)
		return acctApplied(op.key, acctText(acctRevision(op.item.Body)))
	}
	return &acctAdapter{ns: "snippets", delay: 5 * time.Second,
		scopeOf: func(string) string { return "global" },
		list:    func() acctListing { return acctListing{scopes: map[string]bool{"global": true}, items: listing()} },
		read: func(key string) (*syncItem, string) {
			files := r.snippetFiles()
			file, found := files.m[fileOf(key)]
			if !found {
				acctMissing("Snippet disappeared")
			}
			raw := acctMust(os.ReadFile(file.path))
			return acctFileItem(raw, nil), acctRevision(raw)
		},
		apply: func(ops []acctOp) (out []acctResult) {
			for _, op := range ops {
				out = append(out, put(op))
			}
			return out
		},
		print: func() string { return fmt.Sprint(listing()) },
		snapshot: func(dir string) {
			files := r.snippetFiles()
			for _, name := range files.keys {
				acctDurable(filepath.Join(dir, name), acctMust(os.ReadFile(files.m[name].path)))
			}
		},
	}
}
