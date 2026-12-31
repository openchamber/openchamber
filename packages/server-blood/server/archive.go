package main

import (
	"context"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"

	"ocplace/plat"
)

type archiveReport struct {
	Saved    int      `json:"saved"`
	Failed   int      `json:"failed"`
	TooLarge []string `json:"tooLarge"`
	Listed   bool     `json:"listed"`
}

type archiveIO interface {
	inside(context.Context, string, int64) ([]byte, error)
	importChat(context.Context, []byte) int
	removeChat(context.Context, string) bool
	previous(context.Context, string, string) bool
}

type archiveRow struct{ id, title string }
type archivePart struct {
	offset, size int64
	parent       string
}

func archiveList(ctx context.Context, peer archiveIO) ([]archiveRow, int, error) {
	var rows []archiveRow
	failed := 0
	cursor := ""
	for page := 0; page < 10; page++ {
		deadline, cancel := context.WithTimeout(ctx, 10*time.Second)
		raw, err := peer.inside(deadline, "/api/session?limit=100"+cursor, 8<<20)
		cancel()
		if err != nil {
			return nil, 0, err
		}
		var data []json.RawMessage
		var envelope struct {
			Data   []json.RawMessage `json:"data"`
			Cursor struct {
				Next string `json:"next"`
			} `json:"cursor"`
		}
		if json.Unmarshal(raw, &data) != nil {
			if json.Unmarshal(raw, &envelope) != nil {
				return nil, 0, archiveInvalid
			}
			data = envelope.Data
		}
		if data == nil {
			return nil, 0, archiveInvalid
		}
		for _, item := range data {
			var fields map[string]json.RawMessage
			var id, title string
			if json.Unmarshal(item, &fields) != nil || json.Unmarshal(fields["id"], &id) != nil || !archiveSession.MatchString(id) || len(rows) >= 1000 {
				failed++
				continue
			}
			_ = json.Unmarshal(fields["title"], &title)
			title = strings.TrimSpace(title)
			if title == "" {
				title = id
			}
			if units := utf16.Encode([]rune(title)); len(units) > 200 {
				title = string(utf16.Decode(units[:200]))
			}
			rows = append(rows, archiveRow{id, title})
		}
		if len(data) == 0 || envelope.Cursor.Next == "" {
			return rows, failed, nil
		}
		cursor = "&cursor=" + url.QueryEscape(envelope.Cursor.Next)
	}
	return rows, failed + 1, nil
}

type archiveObject = map[string]any

func archiveNumber(n any, instant bool) bool {
	v, ok := n.(float64)
	return ok && v >= 0 && (!instant || v <= 9007199254740991 && float64(int64(v)) == v)
}

// Keep message JSON verbatim. Only rebuilt session metadata crosses into the host.
func archiveExport(raw []byte, id, directory string, at int64) ([]byte, string, error) {
	var result struct {
		Data struct {
			Info     archiveObject   `json:"info"`
			Messages json.RawMessage `json:"messages"`
		} `json:"data"`
	}
	if json.Unmarshal(raw, &result) != nil {
		return nil, "", archiveInvalid
	}
	info := result.Data.Info
	project, _ := info["projectID"].(string)
	if info["id"] != id || project == "" || len(utf16.Encode([]rune(project))) > 256 || !archiveNumber(info["cost"], false) {
		return nil, "", archiveInvalid
	}
	location := archiveObject{"directory": directory}
	record := archiveObject{"id": id, "projectID": project, "cost": info["cost"], "location": location, "permissions": []archiveObject{{"action": "*", "resource": "*", "effect": "deny"}}}
	parent, _ := info["parentID"].(string)
	if _, ok := info["parentID"]; ok && !archiveSession.MatchString(parent) {
		return nil, "", archiveInvalid
	}
	if title, ok := info["title"]; ok {
		s, valid := title.(string)
		if !valid || len(utf16.Encode([]rune(s))) > 4096 {
			return nil, "", archiveInvalid
		}
		record["title"] = s
	}
	if outcome, ok := info["outcome"]; ok {
		if outcome != "succeeded" && outcome != "interrupted" && outcome != "failed" {
			return nil, "", archiveInvalid
		}
		record["outcome"] = outcome
	}
	times, _ := info["time"].(archiveObject)
	clock := archiveObject{"archived": at}
	for _, key := range []string{"created", "updated", "idle"} {
		n, ok := times[key]
		if key == "idle" && !ok {
			continue
		}
		if !archiveNumber(n, true) {
			return nil, "", archiveInvalid
		}
		clock[key] = n
	}
	record["time"] = clock
	tokens, _ := info["tokens"].(archiveObject)
	cache, _ := tokens["cache"].(archiveObject)
	for _, n := range []any{tokens["input"], tokens["output"], tokens["reasoning"], cache["read"], cache["write"]} {
		if !archiveNumber(n, false) {
			return nil, "", archiveInvalid
		}
	}
	record["tokens"] = archiveObject{"input": tokens["input"], "output": tokens["output"], "reasoning": tokens["reasoning"], "cache": archiveObject{"read": cache["read"], "write": cache["write"]}}
	var messages []struct {
		ID   string `json:"id"`
		Type string `json:"type"`
	}
	if json.Unmarshal(result.Data.Messages, &messages) != nil || messages == nil {
		return nil, "", archiveInvalid
	}
	for _, message := range messages {
		if message.ID == "" || message.Type == "" {
			return nil, "", archiveInvalid
		}
	}
	data, err := json.Marshal(archiveObject{"info": record, "messages": result.Data.Messages, "location": location})
	return data, parent, err
}

func archiveOrder(rows []archiveRow, parts map[string]archivePart) []string {
	seen := map[string]bool{}
	var order []string
	var visit func(string)
	visit = func(id string) {
		if _, ok := parts[id]; !ok || seen[id] {
			return
		}
		seen[id] = true
		visit(parts[id].parent)
		order = append(order, id)
	}
	for _, row := range rows {
		visit(row.id)
	}
	return order
}

func archiveImport(ctx context.Context, peer archiveIO, f *os.File, part archivePart, keepParent bool) int {
	data := make([]byte, part.size)
	if _, err := f.ReadAt(data, part.offset); err != nil {
		return 0
	}
	if keepParent {
		var doc map[string]json.RawMessage
		var info archiveObject
		if json.Unmarshal(data, &doc) != nil || json.Unmarshal(doc["info"], &info) != nil {
			return 0
		}
		info["parentID"] = part.parent
		doc["info"], _ = json.Marshal(info)
		data, _ = json.Marshal(doc)
	}
	return peer.importChat(ctx, data)
}

func archiveSave(profile *os.File, path, id, name, project string, peer archiveIO, allow bool) (archiveReport, error) {
	r := archiveReport{TooLarge: []string{}}
	if !archiveID.MatchString(id) {
		return r, archiveInvalid
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	rows, failed, err := archiveList(ctx, peer)
	if err != nil {
		return r, nil
	}
	r.Listed, r.Failed = true, failed
	if len(rows) == 0 || !allow && failed != 0 {
		return r, nil
	}
	root, err := archiveRoot(profile, true)
	if err != nil {
		return r, err
	}
	defer root.Close()
	old, err := archiveRead(root, id)
	if err != nil && err != syscall.ENOENT {
		return r, err
	}
	before := map[string]bool{}
	for _, chat := range old.Chats {
		before[chat] = true
	}
	entry := archiveEntry{1, id, name, &project, time.Now().UnixMilli(), old.Chats}
	dir := filepath.Join(path, "spaces", "archive", id)
	f, err := plat.Temp(root, ".incoming-")
	if err != nil {
		return r, err
	}
	defer f.Close()
	if err = plat.Unlinkat(int(root.Fd()), f.Name()); err != nil {
		return r, err
	}
	parts := map[string]archivePart{}
	for _, row := range rows {
		if ctx.Err() != nil {
			r.Failed++
			continue
		}
		deadline, stop := context.WithTimeout(ctx, 5*time.Minute)
		raw, err := peer.inside(deadline, "/api/experimental/session/"+row.id+"/export", 256<<20)
		stop()
		if err == archiveTooLarge {
			r.TooLarge = append(r.TooLarge, row.title)
			continue
		}
		if err != nil {
			r.Failed++
			continue
		}
		data, parent, err := archiveExport(raw, row.id, dir, entry.At)
		if err != nil {
			r.Failed++
			continue
		}
		offset, err := f.Seek(0, io.SeekCurrent)
		if err != nil {
			return r, err
		}
		if _, err = f.Write(data); err != nil {
			return r, err
		}
		parts[row.id] = archivePart{offset, int64(len(data)), parent}
	}
	if !allow && (r.Failed != 0 || len(r.TooLarge) != 0) {
		return r, nil
	}
	order := archiveOrder(rows, parts)
	if len(order) == 0 {
		return r, nil
	}
	folder, err := archiveDir(root, id, true)
	if err != nil {
		return r, err
	}
	folder.Close()
	// Lock every candidate before the first import. A crash or uncertain reply
	// leaves the IDs guarded; only a verified import can authorize deletion.
	pending := entry
	for _, chat := range order {
		if !before[chat] {
			pending.Chats = append(pending.Chats, chat)
		}
	}
	if err = archiveWrite(root, pending); err != nil {
		return r, err
	}
	saved := map[string]bool{}
	var added []string
	for _, chat := range order {
		part := parts[chat]
		_, keep := parts[part.parent]
		status := 424
		if !keep || saved[part.parent] {
			status = archiveImport(ctx, peer, f, part, keep)
		}
		if status == 0 {
			return r, archiveInvalid
		}
		if status == 200 || status == 409 && before[chat] && peer.previous(ctx, chat, dir) {
			saved[chat] = true
			r.Saved++
			if status == 200 {
				added = append(added, chat)
			}
			if !before[chat] {
				entry.Chats = append(entry.Chats, chat)
			}
			continue
		}
		r.Failed++
		if allow {
			continue
		}
		for i := len(added) - 1; i >= 0; i-- {
			if !peer.removeChat(ctx, added[i]) {
				return r, archiveInvalid
			}
		}
		r.Saved = 0
		entry.Chats = old.Chats
		if old.ID != "" {
			entry = old
		}
		break
	}
	return r, archiveWrite(root, entry)
}
