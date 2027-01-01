package main

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
)

func TestMoveStore(t *testing.T) {
	const session = "ses_abcdefgh"
	const operation = "12345678-1234-4234-8123-123456789abc"
	digest := strings.Repeat("a", 64)
	dir := t.TempDir() + "/opencode"
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	// Hold an older snapshot across the import. The receipt is visible in
	// the WAL but cannot reach the main file until that reader finishes.
	cmd := exec.Command("bun", "--no-env-file", "-e", `
import { Database } from 'bun:sqlite';
import { readSync } from 'node:fs';
const [file, session, operation, digest] = process.argv.slice(1);
const db = new Database(file);
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE session_v2(id TEXT PRIMARY KEY, metadata TEXT)');
const reader = new Database(file);
reader.exec('BEGIN; SELECT * FROM session_v2');
const metadata = JSON.stringify({openchamber: {movedFrom: {operation, digest}}});
db.run('INSERT INTO session_v2 VALUES (?, ?)', session, metadata);
console.log('busy');
readSync(0, new Uint8Array(1));
reader.exec('ROLLBACK');
console.log('ready');
readSync(0, new Uint8Array(1));
const main = Database.deserialize(await Bun.file(file).bytes());
if (main.query('SELECT metadata FROM session_v2 WHERE id = ?').get(session)?.metadata !== metadata) process.exit(1);
`, dir+"/opencode.db", session, operation, digest)
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer in.Close()
	defer func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	s := bufio.NewScanner(out)
	if !s.Scan() || s.Text() != "busy" {
		t.Fatal("missing reader")
	}
	checkpoint := func(session, operation, digest string) error {
		_, err := moveCheckpoint(moveRequest{File: dir + "/opencode.db", Session: session, Operation: operation, Digest: digest})
		return err
	}
	if checkpoint(session, operation, digest) == nil {
		t.Fatal("accepted blocked checkpoint")
	}
	fmt.Fprintln(in)
	if !s.Scan() || s.Text() != "ready" {
		t.Fatal("reader still busy")
	}
	if checkpoint(session+"x", operation, digest) == nil ||
		checkpoint(session, "2"+operation[1:], digest) == nil ||
		checkpoint(session, operation, "b"+digest[1:]) == nil {
		t.Fatal("accepted a different import")
	}
	if err := checkpoint(session, operation, digest); err != nil {
		t.Fatal(err)
	}
	fmt.Fprintln(in)
	if err := cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	if os.Remove(dir+"/opencode.db") != nil || checkpoint(session, operation, digest) == nil {
		t.Fatal("accepted a database that is gone")
	}
}
