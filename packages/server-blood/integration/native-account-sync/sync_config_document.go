package main

import (
	"bytes"
	"encoding/json"
	"net/url"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

type configDocument struct {
	file    string
	raw     []byte
	node    *configNode
	value   syncMap
	changed bool
}

var configServerName = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$`)
var configSecretField = regexp.MustCompile(`^(apikey|clientsecret|password|passphrase|token|secret|authorization|accesstoken|refreshtoken|idtoken|privatekey|authtoken|bearertoken|secretaccesskey|sessiontoken|tokens|verifier|codeverifier|expiresat|redirecturi|callbackport|tls|headers|env|environment)$`)
var configQuerySecret = regexp.MustCompile(`(?i)token|secret|password|key|auth`)
var configBound = regexp.MustCompile(`(?i)^(?:[/\\]|[a-z]:[/\\]|file:)|\{(?:file|env):`)
var configRef = regexp.MustCompile(`(?i)^(?:(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*(?:@[a-z0-9*^~][a-z0-9.*^~+-]*)?|(?:github|gitlab|bitbucket|gist):[a-z0-9._-]+/[a-z0-9._-]+(?:#[a-z0-9._/-]+)?)$`)

// Until the credential owner can resolve a reference under the same lease,
// never emit a partial document or materialize an inline credential.
func configEncodable(value any) bool {
	switch v := value.(type) {
	case syncMap:
		for key, child := range v {
			field := strings.ToLower(strings.NewReplacer("_", "", "-", "").Replace(key))
			if key == "__proto__" || key == "prototype" || key == "constructor" || strings.HasPrefix(key, "$") && key != "$schema" || configSecretField.MatchString(field) {
				return false
			}
			if field == "command" {
				if args, ok := child.([]any); ok {
					for i, arg := range args {
						if _, ok := arg.(string); !ok || i > 0 && arg != "-y" && arg != "--yes" && arg != "--stdio" {
							return false
						}
					}
				}
			}
			if !configEncodable(child) {
				return false
			}
		}
	case []any:
		for _, child := range v {
			if !configEncodable(child) {
				return false
			}
		}
	case string:
		if configBound.MatchString(v) {
			return false
		}
		lower := strings.ToLower(v)
		if strings.HasPrefix(lower, "http:") || strings.HasPrefix(lower, "https:") {
			u, err := url.Parse(v)
			if err != nil || u.Host == "" || u.User != nil {
				return false
			}
			query, err := url.ParseQuery(u.RawQuery)
			if err != nil {
				return false
			}
			for key := range query {
				if configQuerySecret.MatchString(key) {
					return false
				}
			}
		}
	}
	return true
}

func configObject(parent syncMap, key string) (syncMap, error) {
	val, present := parent[key]
	if !present {
		return syncMap{}, nil
	}
	obj, ok := val.(syncMap)
	if !ok {
		return nil, os.ErrInvalid
	}
	return obj, nil
}

func configServer(value any) bool {
	server, ok := value.(syncMap)
	return ok && (server["type"] == "local" || server["type"] == "remote")
}

// The same references web calls portable. Its pattern ignores case in ASCII
// only, and a name with a trailing ".*" is an instruction, not a plugin.
func configPortableRef(ref string) bool {
	return !strings.HasPrefix(ref, "opencode.") && !strings.HasSuffix(ref, ".*") &&
		!strings.ContainsFunc(ref, func(r rune) bool { return r > 0x7f }) && configRef.MatchString(ref)
}
func configRefKey(ref string) string { return "ref/" + strings.ReplaceAll(ref, "/", "%2F") }

// The package and whether it has options, in the three forms OpenCode accepts.
// Options and fields unknown here stay on this machine.
func configPluginEntry(entry any) (string, bool) {
	var name, options any
	switch v := entry.(type) {
	case string:
		name = v
	case []any:
		if len(v) > 0 {
			name = v[0]
		}
		if len(v) > 1 {
			options = v[1]
		}
	case syncMap:
		if name = v["package"]; name == nil {
			name = v["spec"]
		}
		options = v["options"]
	}
	ref, _ := name.(string)
	fields, _ := options.(syncMap)
	return strings.TrimSpace(ref), len(fields) > 0
}

// Whether two versions of the document differ in nothing but the plugin lists.
func configSamePlugins(a, b *syncItem) bool {
	rest := func(item *syncItem) (syncMap, bool) {
		doc := syncMap{}
		if item != nil && json.Unmarshal(item.Body, &doc) != nil {
			return nil, false
		}
		delete(doc, "plugin")
		delete(doc, "plugins")
		return doc, true
	}
	x, ok := rest(a)
	y, same := rest(b)
	return ok && same && reflect.DeepEqual(x, y)
}

func (c *configSync) addObject(key string, value any) error {
	raw := syncJSON(value)
	c.budget -= len(raw)
	if !configEncodable(value) || len(key) > 1024 || len(raw) > 5000000 || c.budget < 0 || c.items[key] != nil {
		return accountUnavailable
	}
	c.items[key] = &syncItem{raw, "application/json", syncMap{}}
	return nil
}

func (c *configSync) readDocument() error {
	file := "opencode.json"
	raw, mode, err := configRead(c.dir, file)
	if err != nil {
		return err
	}
	if raw == nil || c.ns == "plugins" {
		other, m, e := configRead(c.dir, file+"c")
		if e != nil || other != nil && raw != nil {
			return accountUnavailable
		}
		if other != nil {
			file += "c"
			raw, mode = other, m
		}
	}
	if mode&0111 != 0 || !utf8.Valid(raw) {
		return accountUnavailable
	}
	text := raw
	if raw == nil {
		text = []byte("{}")
	}
	node, err := configDecode(text)
	if err != nil {
		return err
	}
	var value syncMap
	if err = json.Unmarshal(syncJSON(node.value), &value); err != nil {
		return err
	}
	c.doc = &configDocument{file: file, raw: raw, node: node, value: value}
	switch c.ns {
	case "opencode-config":
		fields := syncMap{}
		for k, v := range value {
			if k != "mcp" {
				fields[k] = v
			}
		}
		if len(fields) > 0 {
			return c.addObject("opencode.json", fields)
		}
	case "mcp":
		mcp, e := configObject(value, "mcp")
		if e != nil {
			return e
		}
		servers, e := configObject(mcp, "servers")
		if e != nil {
			return e
		}
		for k, v := range mcp {
			if k == "servers" || k == "timeout" || !configServer(v) {
				continue
			}
			if !configServerName.MatchString(k) || k == "constructor" || k == "prototype" || c.addObject(k, v) != nil {
				return accountUnavailable
			}
		}
		for k, v := range servers {
			if !configServerName.MatchString(k) || k == "constructor" || k == "prototype" || !configServer(v) || c.addObject(k, v) != nil {
				return accountUnavailable
			}
		}
	case "plugins":
		c.options = map[string]bool{}
		for _, section := range []string{"plugin", "plugins"} {
			if v, ok := value[section]; ok {
				arr, ok := v.([]any)
				if !ok {
					return accountUnavailable
				}
				for _, entry := range arr {
					ref, options := configPluginEntry(entry)
					if ref == "" {
						return accountUnavailable
					}
					if !configPortableRef(ref) {
						continue
					}
					key := configRefKey(ref)
					if options {
						c.options[key] = true
					}
					if c.items[key] == nil && c.addObject(key, syncMap{"ref": ref}) != nil {
						return accountUnavailable
					}
				}
			}
		}
	}
	return c.check()
}

func (c *configSync) edit(key string, item *syncItem) error {
	doc := c.doc.value
	var obj syncMap
	if item != nil {
		if item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 || len(item.Body) > 5000000 || !utf8.Valid(item.Body) {
			return os.ErrInvalid
		}
		node, err := configDecode(item.Body)
		if err != nil || !bytes.Equal(item.Body, syncJSON(node.value)) || !configEncodable(node.value) {
			return os.ErrInvalid
		}
		obj = node.value.(syncMap)
	}
	switch c.ns {
	case "opencode-config":
		if _, ok := obj["mcp"]; ok || key != "opencode.json" || item != nil && len(obj) == 0 {
			return os.ErrInvalid
		}
		for k := range doc {
			if k != "mcp" {
				delete(doc, k)
			}
		}
		for k, v := range obj {
			doc[k] = v
		}
	case "mcp":
		if !configServerName.MatchString(key) || key == "constructor" || key == "prototype" || item != nil && !configServer(obj) {
			return os.ErrInvalid
		}
		mcp, err := configObject(doc, "mcp")
		if err != nil {
			return err
		}
		servers, err := configObject(mcp, "servers")
		if err != nil {
			return err
		}
		if key != "servers" && key != "timeout" && configServer(mcp[key]) {
			delete(mcp, key)
		}
		if item == nil {
			delete(servers, key)
		} else {
			servers[key] = obj
		}
		if len(servers) == 0 {
			delete(mcp, "servers")
		} else {
			mcp["servers"] = servers
		}
		if len(mcp) == 0 {
			delete(doc, "mcp")
		} else {
			doc["mcp"] = mcp
		}
	case "plugins":
		ref := strings.ReplaceAll(strings.TrimPrefix(key, "ref/"), "%2F", "/")
		if !configPortableRef(ref) || configRefKey(ref) != key {
			return os.ErrInvalid
		}
		if item != nil {
			if len(obj) != 1 || obj["ref"] != ref {
				return os.ErrInvalid
			}
			arr, _ := doc["plugins"].([]any)
			doc["plugins"] = append(arr, ref)
		} else {
			for _, k := range []string{"plugins", "plugin"} {
				arr, _ := doc[k].([]any)
				kept := slices.DeleteFunc(slices.Clone(arr), func(v any) bool {
					name, _ := configPluginEntry(v)
					return name == ref
				})
				if len(kept) == len(arr) {
					continue
				}
				if len(kept) == 0 {
					delete(doc, k)
				} else {
					doc[k] = kept
				}
			}
		}
	default:
		return os.ErrInvalid
	}
	c.doc.changed = true
	return nil
}

func (c *configSync) saveDocument() error {
	d := c.doc
	if !d.changed {
		return nil
	}
	var old *syncItem
	raw := syncJSON(d.value)
	if d.raw != nil {
		var out bytes.Buffer
		out.Write(d.raw[:d.node.start])
		d.node.render(&out, d.raw, d.value)
		out.Write(d.raw[d.node.end:])
		raw = out.Bytes()
		old = &syncItem{d.raw, syncFileType, syncMap{}}
	}
	if len(raw) > 5000000 {
		return os.ErrInvalid
	}
	verify, err := configDecode(raw)
	if err != nil || !reflect.DeepEqual(verify.value, d.value) {
		return os.ErrInvalid
	}
	if d.file == "opencode.jsonc" || d.raw == nil {
		other := "opencode.json"
		if d.raw == nil {
			other += "c"
		}
		if b, _, e := configRead(c.dir, other); e != nil || b != nil {
			return syncChanged
		}
	}
	return c.store(c.dir, d.file, old, &syncItem{raw, syncFileType, syncMap{}})
}
