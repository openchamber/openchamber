package main

import (
	"bytes"
	"path/filepath"
	"time"
)

// extensions.ts. The rest of the server installs and lists extensions, see
// domains/ocext/synced.blood.
func (r *acctRuntime) extensionsKind() *acctAdapter {
	a := &acctAdapter{ns: "extensions", delay: acctUsual, scopeOf: func(string) string { return "global" }}
	file := filepath.Join(r.dir, "extensions.json")
	all := func() (out acctMap[*syncItem]) {
		rows, ok := r.consultFor(5*time.Minute, "extensions", nil).([]any)
		if !ok {
			acctMissing("The extensions of this machine cannot be read")
		}
		for _, row := range rows {
			item, _ := row.([]any)
			if len(item) == 2 {
				out.set(pcString(item[0]), acctJSONItem(item[1]))
			}
		}
		return out
	}
	a.list = func() acctListing {
		items := all()
		out := acctListing{scopes: map[string]bool{"global": true}}
		for _, key := range items.keys {
			out.items = append(out.items, acctLocal{key, "global", *acctItemRevision(items.m[key])})
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		items := all()
		if !items.has(key) {
			acctMissing("Extension source disappeared")
		}
		return items.m[key], *acctItemRevision(items.m[key])
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		for _, op := range ops {
			var item, before any
			if op.item != nil {
				value, ok := acctParse(op.item.Body)
				if !ok || value == nil || op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 || !bytes.Equal(acctJSONItem(value).Body, op.item.Body) {
					out = append(out, acctResultOf(op.key, "rejected", "Invalid extension source or approval"))
					continue
				}
				item = value
			}
			items := all()
			held := items.m[op.key]
			if !acctSame(acctItemRevision(held), op.expected) {
				out = append(out, acctResultOf(op.key, "changed", ""))
				continue
			}
			if held != nil {
				before = acctItemValue(held)
			}
			answer, _ := r.consultFor(10*time.Minute, "extension", map[string]any{"key": op.key, "before": before, "item": item}).(map[string]any)
			result, reason := pcString(answer["result"]), pcString(answer["reason"])
			switch result {
			case "applied":
				out = append(out, acctApplied(op.key, acctItemRevision(op.item)))
			case "":
				out = append(out, acctResultOf(op.key, "deferred", "The extensions of this machine did not answer"))
			default:
				out = append(out, acctResultOf(op.key, result, reason))
			}
		}
		return out
	}
	a.merge = func(m acctMerge) acctMerged {
		if m.local.item == nil || m.remote.item == nil {
			return acctMerged{take: "remote"}
		}
		merged := m.fields(acctItemObject)
		switch {
		case acctAlike(merged, acctItemObject(m.local.item)):
			return acctMerged{take: "local"}
		case acctAlike(merged, acctItemObject(m.remote.item)):
			return acctMerged{take: "remote"}
		}
		return acctMerged{take: "merged", item: acctJSONItem(merged)}
	}
	a.print = func() string { return acctStamps(file) }
	a.snapshot = func(dir string) {
		items := all()
		for _, key := range items.keys {
			acctDurable(filepath.Join(dir, key+".json"), items.m[key].Body)
		}
	}
	return a
}
