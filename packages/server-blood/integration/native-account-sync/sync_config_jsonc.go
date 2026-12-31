package main

import (
	"bytes"
	"encoding/json"
	"os"
	"reflect"
	"sort"
)

// Keep byte offsets stable when exposing JSONC to encoding/json. In particular
// a URL, an escaped quote or a comment containing a comma is not punctuation.
func configMask(raw []byte) ([]byte, error) {
	b := bytes.Clone(raw)
	quoted := false
	for i := 0; i < len(b); i++ {
		if b[i] == '"' {
			quoted = !quoted
			continue
		}
		if quoted {
			if b[i] == '\\' {
				i++
			}
			continue
		}
		if b[i] != '/' || i+1 == len(b) {
			continue
		}
		start := i
		switch b[i+1] {
		case '/':
			i += 2
			for i < len(b) && b[i] != '\n' && b[i] != '\r' {
				i++
			}
			i--
		case '*':
			n := bytes.Index(b[i+2:], []byte("*/"))
			if n < 0 {
				return nil, os.ErrInvalid
			}
			i += n + 3
		default:
			return nil, os.ErrInvalid
		}
		for j := start; j <= i; j++ {
			b[j] = ' '
		}
	}
	quoted = false
	last := -1
	for i := 0; i < len(b); i++ {
		ch := b[i]
		if ch == '"' {
			quoted = !quoted
			last = i
			continue
		}
		if quoted {
			if ch == '\\' {
				i++
			}
			continue
		}
		if ch == ' ' || ch == '\r' || ch == '\n' || ch == '\t' {
			continue
		}
		if (ch == '}' || ch == ']') && last >= 0 && b[last] == ',' {
			prev := bytes.TrimSpace(b[:last])
			if len(prev) == 0 || prev[len(prev)-1] == '{' || prev[len(prev)-1] == '[' {
				return nil, os.ErrInvalid
			}
			b[last] = ' '
		}
		last = i
	}
	if !json.Valid(b) {
		return nil, os.ErrInvalid
	}
	return b, nil
}

type configNode struct {
	start, end int
	fields     map[string]*configNode
	keys       []string
	keyStart   []int
	items      []*configNode
	value      any
}

func configParse(d *json.Decoder, b []byte, depth int) (*configNode, error) {
	if depth > 64 {
		return nil, os.ErrInvalid
	}
	start := int(d.InputOffset())
	for start < len(b) && bytes.IndexByte([]byte(" \t\r\n,:"), b[start]) >= 0 {
		start++
	}
	token, err := d.Token()
	if err != nil {
		return nil, err
	}
	n := &configNode{value: token, start: start}
	switch token {
	case json.Delim('{'):
		obj := syncMap{}
		n.fields = map[string]*configNode{}
		for d.More() {
			i := int(d.InputOffset())
			for i < len(b) && b[i] != '"' {
				i++
			}
			k, e := d.Token()
			key, ok := k.(string)
			if e != nil || !ok || n.fields[key] != nil {
				return nil, os.ErrInvalid
			}
			child, e := configParse(d, b, depth+1)
			if e != nil {
				return nil, e
			}
			n.keys = append(n.keys, key)
			n.keyStart = append(n.keyStart, i)
			n.fields[key] = child
			obj[key] = child.value
		}
		n.value = obj
		_, err = d.Token()
	case json.Delim('['):
		arr := []any{}
		for d.More() {
			child, e := configParse(d, b, depth+1)
			if e != nil {
				return nil, e
			}
			arr = append(arr, child.value)
			n.items = append(n.items, child)
		}
		n.value = arr
		_, err = d.Token()
	}
	n.end = int(d.InputOffset())
	return n, err
}

func configDecode(raw []byte) (*configNode, error) {
	b, err := configMask(raw)
	if err != nil {
		return nil, err
	}
	n, err := configParse(json.NewDecoder(bytes.NewReader(b)), b, 0)
	if err != nil || n.fields == nil {
		return nil, os.ErrInvalid
	}
	return n, nil
}

// Emit only changed values. Copy intervening trivia even when the member
// immediately following it has been deleted. A trailing comma is optional.
func (n *configNode) render(out *bytes.Buffer, raw []byte, v any) {
	if reflect.DeepEqual(n.value, v) {
		out.Write(raw[n.start:n.end])
		return
	}
	if arr, ok := v.([]any); ok && n.renderArray(out, raw, arr) {
		return
	}
	obj, ok := v.(syncMap)
	if !ok || n.fields == nil {
		out.Write(syncJSON(v))
		return
	}
	out.WriteByte('{')
	pos := n.start + 1
	count := 0
	for i, key := range n.keys {
		child := n.fields[key]
		val, keep := obj[key]
		if keep && count > 0 {
			out.WriteByte(',')
		}
		gap := raw[pos:n.keyStart[i]]
		if i > 0 {
			// Only the delimiter outside comments is removed.
			gap = configTrivia(gap)
		}
		out.Write(gap)
		if keep {
			out.Write(raw[n.keyStart[i]:child.start])
			child.render(out, raw, val)
			count++
		}
		pos = child.end
	}
	added := []string{}
	for k := range obj {
		if n.fields[k] == nil {
			added = append(added, k)
		}
	}
	sort.Strings(added)
	for _, k := range added {
		if count > 0 {
			out.WriteByte(',')
		}
		out.Write(syncJSON(k))
		out.WriteByte(':')
		out.Write(syncJSON(obj[k]))
		count++
	}
	tail := raw[pos : n.end-1]
	if count == 0 {
		tail = configTrivia(tail)
	}
	out.Write(tail)
	out.WriteByte('}')
}

// Entries may only leave the array or join its end. The rest keep their bytes,
// so a number or a comment inside one of them never changes.
func (n *configNode) renderArray(out *bytes.Buffer, raw []byte, arr []any) bool {
	if len(n.items) == 0 {
		return false
	}
	keep := make([]bool, len(n.items))
	next := 0
	for i, item := range n.items {
		if next < len(arr) && reflect.DeepEqual(item.value, arr[next]) {
			keep[i] = true
			next++
		}
	}
	if next == 0 {
		return false
	}
	out.WriteByte('[')
	pos := n.start + 1
	count := 0
	for i, item := range n.items {
		if keep[i] && count > 0 {
			out.WriteByte(',')
		}
		gap := raw[pos:item.start]
		if i > 0 {
			gap = configTrivia(gap)
		}
		out.Write(gap)
		if keep[i] {
			out.Write(raw[item.start:item.end])
			count++
		}
		pos = item.end
	}
	for _, v := range arr[next:] {
		out.WriteByte(',')
		out.Write(syncJSON(v))
	}
	out.Write(raw[pos : n.end-1])
	out.WriteByte(']')
	return true
}

func configTrivia(gap []byte) []byte {
	for i := 0; i < len(gap); i++ {
		if gap[i] == ',' {
			return append(bytes.Clone(gap[:i]), gap[i+1:]...)
		}
		if gap[i] == '/' && i+1 < len(gap) {
			if gap[i+1] == '/' {
				for i < len(gap) && gap[i] != '\r' && gap[i] != '\n' {
					i++
				}
			} else {
				i += bytes.Index(gap[i+2:], []byte("*/")) + 3
			}
		}
	}
	return gap
}
