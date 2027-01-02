package main

/*
#cgo linux LDFLAGS: -lsqlite3
#cgo darwin LDFLAGS: -lsqlite3
#include <stdlib.h>
#include <string.h>
#include <sqlite3.h>

static int move_witness(sqlite3 *db, const char *session, const char *operation, const char *digest) {
    sqlite3_stmt *q = NULL;
    const char *sql = "SELECT 1 FROM main.session_v2 WHERE id = ?1 "
        "AND json_extract(metadata, '$.openchamber.movedFrom.operation') = ?2 "
        "AND json_extract(metadata, '$.openchamber.movedFrom.digest') = ?3";
    int ok = sqlite3_prepare_v2(db, sql, -1, &q, NULL) == SQLITE_OK &&
        sqlite3_bind_text(q, 1, session, -1, SQLITE_STATIC) == SQLITE_OK &&
        sqlite3_bind_text(q, 2, operation, -1, SQLITE_STATIC) == SQLITE_OK &&
        sqlite3_bind_text(q, 3, digest, -1, SQLITE_STATIC) == SQLITE_OK &&
        sqlite3_step(q) == SQLITE_ROW && sqlite3_step(q) == SQLITE_DONE;
    return sqlite3_finalize(q) == SQLITE_OK && ok;
}

static int move_wal(sqlite3 *db) {
    sqlite3_stmt *q = NULL;
    int ok = sqlite3_prepare_v2(db, "PRAGMA main.journal_mode", -1, &q, NULL) == SQLITE_OK &&
        sqlite3_step(q) == SQLITE_ROW && strcmp((const char *)sqlite3_column_text(q, 0), "wal") == 0;
    sqlite3_finalize(q);
    return ok;
}

// OpenCode alone imports the session. This connection only forces the import
// onto the disk: it never creates a database, changes its mode or writes a row.
static int move_checkpoint(const char *file, const char *session, const char *operation, const char *digest) {
    sqlite3 *db = NULL;
    int log = -1, saved = -1;
    int ok = sqlite3_open_v2(file, &db, SQLITE_OPEN_READWRITE, NULL) == SQLITE_OK &&
        sqlite3_busy_timeout(db, 100) == SQLITE_OK &&
        sqlite3_exec(db, "PRAGMA synchronous=FULL; PRAGMA checkpoint_fullfsync=ON;", NULL, NULL, NULL) == SQLITE_OK &&
        move_wal(db) && move_witness(db, session, operation, digest) &&
        sqlite3_wal_checkpoint_v2(db, "main", SQLITE_CHECKPOINT_FULL, &log, &saved) == SQLITE_OK &&
        log >= 0 && saved == log;
    sqlite3_close(db);
    return ok;
}
*/
import "C"

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/json/jsontext"
	"ocplace/plat"
	"os"
	"path/filepath"
	"slices"
	"unsafe"
)

const moveDomain = "openchamber-session-move-v2"

// Normalises string escapes without turning HTML characters into a different
// signed statement.
func moveJSON(v any) json.RawMessage {
	raw, err := json.Marshal(v)
	text := jsontext.Value(raw)
	if err != nil || text.Format(jsontext.PreserveRawStrings(false)) != nil {
		return nil
	}
	return json.RawMessage(text)
}

func moveDigest(body json.RawMessage) string { return moveHash(moveJSON(body)) }

func moveHash(text []byte) string {
	sum := sha256.Sum256(text)
	return hex.EncodeToString(sum[:])
}

// signed-envelope.ts signs the digest of the exact text JSON.stringify wrote,
// so a body is never parsed and written again here.
func moveStatement(from, to, context string, body []byte) string {
	return string(moveJSON([]string{moveDomain, from, to, context, moveHash(body)}))
}

func moveSign(dir int, from, to, context, body string) ([]byte, error) {
	signer, err := relaySigningKey(dir, relayFrame{Op: "sign"})
	if err != nil || relayIdentity(signer) != from || to == "" || context == "" || body == "" {
		return nil, badPush
	}
	var fields map[string]string
	sig, err := relaySignature(signer, moveStatement(from, to, context, []byte(body)))
	if err != nil || json.Unmarshal(sig, &fields) != nil {
		return nil, badPush
	}
	var out bytes.Buffer
	out.WriteString(`{"body":`)
	out.WriteString(body)
	out.WriteString(`,"key":`)
	out.Write(moveJSON(pushJWK(signer)))
	out.WriteString(`,"signature":`)
	out.Write(moveJSON(fields["sig"]))
	out.WriteString(`}`)
	return out.Bytes(), nil
}

func moveVerify(from, to, context, wire string) ([]byte, error) {
	var frame struct {
		Body      json.RawMessage   `json:"body"`
		Key       map[string]string `json:"key"`
		Signature string            `json:"signature"`
	}
	if json.Unmarshal([]byte(wire), &frame) != nil || to == "" || context == "" || len(frame.Body) == 0 ||
		!projectSigned(from, frame.Key, moveStatement(from, to, context, frame.Body), frame.Signature) {
		return nil, badPush
	}
	return frame.Body, nil
}

type moveRequest struct {
	Proof                             projectProof
	From, To, Context                 string
	Purpose, File, Session, Operation string
	Paths                             []string
	Digest                            string
}

func moveWork(dir int, in relayFrame) ([]byte, error) {
	var ask moveRequest
	if json.Unmarshal(in.Body, &ask) != nil {
		return nil, badPush
	}
	switch in.Op {
	case "move-sign":
		return moveSign(dir, in.ServerID, ask.To, ask.Context, in.Content)
	case "move-verify":
		return moveVerify(ask.From, in.ServerID, ask.Context, in.Content)
	case "move-seal":
		recipient, err := ask.Proof.verify(ask.To)
		if err != nil {
			return nil, badPush
		}
		sealed, err := projectSeal(recipient, []byte(in.Content), moveJSON([]string{ask.To, ask.Purpose}))
		return []byte(sealed), err
	case "move-unseal":
		_, key, err := projectKeys(dir, in.ServerID)
		if err != nil {
			return nil, err
		}
		return projectOpen(key, in.Content, moveJSON([]string{in.ServerID, ask.Purpose}))
	case "move-save":
		return moveSave(dir, in.Content)
	case "move-files":
		return moveFiles(ask.File, ask.Paths)
	case "move-checkpoint":
		return moveCheckpoint(ask)
	}
	return nil, badPush
}

// The journal decides whether a session may be deleted, so it reaches the disk
// before the next step. An empty text only confirms what is already there.
func moveSave(dir int, text string) ([]byte, error) {
	const folder, name, spare = "machine-work", "session-moves.json", "session-moves.json.tmp"
	profile, err := plat.Root(dir)
	if err != nil {
		return nil, err
	}
	defer profile.Close()
	if _, err := profile.Lstat(folder); os.IsNotExist(err) {
		if err := plat.Mkdirat(dir, folder, 0700); err != nil {
			return nil, err
		}
		if err := plat.Sync(dir); err != nil {
			return nil, err
		}
	}
	root, err := profile.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if text != "" {
		file, err := root.OpenFile(spare, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0600)
		if err != nil {
			return nil, err
		}
		_, err = file.WriteString(text)
		if err == nil {
			err = file.Sync()
		}
		if shut := file.Close(); err == nil {
			err = shut
		}
		if err == nil {
			err = root.Rename(spare, name)
		}
		if err != nil {
			return nil, err
		}
	}
	handle, err := root.Open(".")
	if err != nil {
		return nil, err
	}
	defer handle.Close()
	if err := plat.Sync(int(handle.Fd())); err != nil {
		return nil, err
	}
	return []byte("{}"), nil
}

// Every carried file and every folder above it, before the journal says the
// checkout is ready.
func moveFiles(root string, paths []string) ([]byte, error) {
	flush := func(target string, before os.FileInfo) error {
		file, err := os.Open(target)
		if err != nil {
			return err
		}
		defer file.Close()
		if now, err := file.Stat(); err != nil || !os.SameFile(before, now) {
			return badPush
		}
		return file.Sync()
	}
	seen := map[string]bool{}
	folders := []string{}
	for _, name := range paths {
		target := filepath.Join(root, filepath.FromSlash(name))
		if info, err := os.Lstat(target); err == nil && info.Mode().IsRegular() {
			if err := flush(target, info); err != nil {
				return nil, err
			}
		}
		parent := filepath.Dir(target)
		for {
			if info, err := os.Lstat(parent); err == nil && info.IsDir() {
				break
			}
			next := filepath.Dir(parent)
			if next == parent {
				return nil, badPush
			}
			parent = next
		}
		parent, err := filepath.EvalSymlinks(parent)
		if err != nil {
			return nil, err
		}
		for !seen[parent] {
			seen[parent] = true
			folders = append(folders, parent)
			if next := filepath.Dir(parent); next != parent {
				parent = next
			}
		}
	}
	slices.SortStableFunc(folders, func(a, b string) int { return len(b) - len(a) })
	for _, folder := range folders {
		info, err := os.Lstat(folder)
		if err != nil {
			return nil, err
		}
		if err := flush(folder, info); err != nil {
			return nil, err
		}
	}
	return []byte("{}"), nil
}

func moveCheckpoint(ask moveRequest) ([]byte, error) {
	info, err := os.Stat(ask.File)
	if err != nil || !info.Mode().IsRegular() {
		return nil, badPush
	}
	file, id, op, hash := C.CString(ask.File), C.CString(ask.Session), C.CString(ask.Operation), C.CString(ask.Digest)
	defer C.free(unsafe.Pointer(file))
	defer C.free(unsafe.Pointer(id))
	defer C.free(unsafe.Pointer(op))
	defer C.free(unsafe.Pointer(hash))
	if C.move_checkpoint(file, id, op, hash) == 0 {
		return nil, badPush
	}
	return []byte("{}"), nil
}
