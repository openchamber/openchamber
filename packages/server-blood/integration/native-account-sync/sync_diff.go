package main

// #include <stdint.h>
import "C"

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"slices"
	"sort"
	"strings"
	"unsafe"
)

// Match account-core/src/merge/diff3.ts, including its 2000-edit cutoff
// and the tie break for adjacent same-length replacements.
type syncHunk struct{ start, end, from, to, side int }

func syncMatches(a, b []string) [][2]int {
	v := make([]int, 4003)
	var trace [][]int
	for d := 0; d <= min(len(a)+len(b), 2000); d++ {
		trace = append(trace, slices.Clone(v[2000-d:2003+d]))
		for k := -d; k <= d; k += 2 {
			i := 2001 + k
			x := v[i-1] + 1
			if k == -d || (k != d && v[i-1] < v[i+1]) {
				x = v[i+1]
			}
			y := x - k
			for x < len(a) && y < len(b) && a[x] == b[y] {
				x++
				y++
			}
			v[i] = x
			if x < len(a) || y < len(b) {
				continue
			}
			var matches [][2]int
			for j := d; j >= 0; j-- {
				row := trace[j]
				diagonal := x - y
				index := diagonal + j + 1
				prev := diagonal - 1
				if diagonal == -j || (diagonal != j && row[index-1] < row[index+1]) {
					prev = diagonal + 1
				}
				px := row[prev+j+1]
				py := px - prev
				for x > px && y > py {
					x--
					y--
					matches = append(matches, [2]int{x, y})
				}
				x, y = px, py
			}
			slices.Reverse(matches)
			return matches
		}
	}
	return nil
}

func syncLines(item *syncItem) []string {
	if item == nil {
		return []string{}
	}
	lines := strings.SplitAfter(string(item.Body), "\n")
	if lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

func syncMergeText(base, local, remote *syncItem) map[string]any {
	b := syncLines(base)
	sides := [2][]string{syncLines(local), syncLines(remote)}
	hash := sha256.Sum256(local.Body)
	out := map[string]any{"revision": base64.RawURLEncoding.EncodeToString(hash[:])}
	if slices.Equal(sides[0], sides[1]) {
		out["merged"] = local.Body
		return out
	}
	if base == nil {
		out["chunks"] = []any{map[string]any{"type": "conflict", "base": b, "local": sides[0], "remote": sides[1]}}
		return out
	}
	var hunks []syncHunk
	for side, lines := range sides {
		o, x := 0, 0
		for _, p := range append(syncMatches(b, lines), [2]int{len(b), len(lines)}) {
			if p[0] > o || p[1] > x {
				hunks = append(hunks, syncHunk{o, p[0], x, p[1], side})
			}
			o, x = p[0]+1, p[1]+1
		}
	}
	sort.SliceStable(hunks, func(i, j int) bool {
		a, b := hunks[i], hunks[j]
		if a.start == b.start {
			return a.end < b.end
		}
		return a.start < b.start
	})
	keeps := func(h syncHunk) bool { return h.end > h.start && h.end-h.start == h.to-h.from }
	chunks := []map[string]any{}
	ok := func(lines []string) {
		if len(lines) == 0 {
			return
		}
		if n := len(chunks); n > 0 && chunks[n-1]["type"] == "ok" {
			chunks[n-1]["lines"] = append(chunks[n-1]["lines"].([]string), lines...)
		} else {
			chunks = append(chunks, map[string]any{"type": "ok", "lines": slices.Clone(lines)})
		}
	}
	cursor := 0
	conflict := false
	for i := 0; i < len(hunks); {
		first := i
		start, end := hunks[i].start, hunks[i].end
		i++
		for i < len(hunks) && hunks[i].start <= end {
			if hunks[i].start == end && keeps(hunks[i]) && !slices.ContainsFunc(hunks[first:i], func(h syncHunk) bool { return h.end == end && !keeps(h) }) {
				break
			}
			end = max(end, hunks[i].end)
			i++
		}
		ok(b[cursor:start])
		var parts [2][]string
		for side, lines := range sides {
			from, to := -1, 0
			for _, h := range hunks[first:i] {
				if h.side != side {
					continue
				}
				if from < 0 {
					from = h.from - (h.start - start)
				}
				to = h.to + (end - h.end)
			}
			if from >= 0 {
				parts[side] = lines[from:to]
			}
		}
		if parts[0] == nil {
			ok(parts[1])
		} else if parts[1] == nil || slices.Equal(parts[0], parts[1]) {
			ok(parts[0])
		} else {
			conflict = true
			chunks = append(chunks, map[string]any{"type": "conflict", "base": b[start:end], "local": parts[0], "remote": parts[1]})
		}
		cursor = end
	}
	ok(b[cursor:])
	if conflict {
		out["chunks"] = chunks
	} else {
		var text strings.Builder
		for _, c := range chunks {
			text.WriteString(strings.Join(c["lines"].([]string), ""))
		}
		out["merged"] = []byte(text.String())
	}
	return out
}

//export oc_sync_diff
func oc_sync_diff(input unsafe.Pointer, n C.uint64_t, output unsafe.Pointer, capacity C.uint64_t) C.uint64_t {
	var parts struct {
		Base, Local, Remote *syncItem
		Switches            bool
	}
	if n > 8<<20 || json.Unmarshal(C.GoBytes(input, C.int(n)), &parts) != nil || parts.Local == nil || parts.Remote == nil {
		return 0
	}
	var merged map[string]any
	if parts.Switches {
		body, ok := configSwitchMerge(parts.Base, parts.Local, parts.Remote)
		if !ok {
			return 0
		}
		merged = map[string]any{"merged": body}
	} else {
		merged = syncMergeText(parts.Base, parts.Local, parts.Remote)
	}
	result, err := json.Marshal(merged)
	if err != nil || len(result) > int(capacity) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(output), len(result)), result))
}
