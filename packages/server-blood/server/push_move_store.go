package main

/*
#cgo linux LDFLAGS: -lsqlite3
#include <stdlib.h>
#if defined(__linux__) || defined(_WIN32)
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
#endif

// Core alone imports the session. SQLite needs write access to finish the WAL
// checkpoint; never create a database, change journal mode or write a row.
static int move_checkpoint(const char *file, const char *session, const char *operation, const char *digest) {
#if defined(__linux__) || defined(_WIN32)
    sqlite3 *db = NULL;
    int log = -1, saved = -1;
    int ok = sqlite3_open_v2(file, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_NOFOLLOW, NULL) == SQLITE_OK &&
        sqlite3_db_readonly(db, "main") == 0 &&
        sqlite3_busy_timeout(db, 100) == SQLITE_OK &&
        sqlite3_exec(db, "PRAGMA synchronous=FULL; PRAGMA checkpoint_fullfsync=ON;", NULL, NULL, NULL) == SQLITE_OK &&
        move_witness(db, session, operation, digest) &&
        sqlite3_wal_checkpoint_v2(db, "main", SQLITE_CHECKPOINT_FULL, &log, &saved) == SQLITE_OK &&
        log >= 0 && saved == log &&
        move_witness(db, session, operation, digest);
    return sqlite3_close(db) == SQLITE_OK && ok;
#else
    return 0;
#endif
}
*/
import "C"

import (
	"errors"
	"strings"
	"unsafe"
)

var errMoveStore = errors.New("cannot confirm the managed session import")

func moveStoreCheckpoint(pin moveStorePin, session, operation, digest string) error {
	if !pin.current() || !moveSessionID.MatchString(session) || !moveUUID.MatchString(operation) ||
		len(digest) != 64 || strings.Trim(digest, "0123456789abcdef") != "" {
		return errMoveStore
	}
	file, id, op, hash := C.CString(pin.path), C.CString(session), C.CString(operation), C.CString(digest)
	defer C.free(unsafe.Pointer(file))
	defer C.free(unsafe.Pointer(id))
	defer C.free(unsafe.Pointer(op))
	defer C.free(unsafe.Pointer(hash))
	if C.move_checkpoint(file, id, op, hash) != 1 || !pin.current() {
		return errMoveStore
	}
	return nil
}
