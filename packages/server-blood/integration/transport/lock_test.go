package main

import (
	"os"
	"syscall"
	"testing"
)

func TestMoveLock(t *testing.T) {
	const id = "ses_12345678"
	const other = "ses_87654321"
	const op = "e8722ad6-0d14-4763-8f83-d9892634fb21"
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	profile, err := os.Open(dir)
	check(err)
	defer profile.Close()
	fd := int(profile.Fd())
	defer moveFenceDone(fd)
	defer moveDrop(fd, &moveReservations)
	write := func(session string) int {
		t.Helper()
		worker, err := os.Open(dir)
		check(err)
		defer worker.Close()
		return moveWriter(int(worker.Fd()), session)
	}
	expect := func(session string, want int) {
		t.Helper()
		got := write(session)
		if got >= 0 {
			check(syscall.Close(got))
			got = 0
		}
		if got != want {
			t.Fatalf("%s writer got %d want %d", session, got, want)
		}
	}
	save := func(phase string) {
		t.Helper()
		check(moveJournal(fd, func(s *moveState) error {
			s.Participants[op] = moveJSON(moveEntry{Owner: "fixture", Session: id, Phase: phase})
			return nil
		}))
	}

	first, second := write(id), write(id)
	if first < 0 || second < 0 {
		t.Fatal("ordinary writes must coexist")
	}
	check(syscall.Close(first))
	if moveFence(fd, id) == nil {
		t.Fatal("capture overtook second writer")
	}
	check(syscall.Close(second))
	any := write("")
	if any < 0 || moveFence(fd, id) == nil {
		t.Fatal("capture overtook a bulk request")
	}
	check(syscall.Close(any))

	check(moveReserve(fd, id, &moveReservations))
	expect(id, -1)
	expect("", -1)
	expect(other, 0)
	check(moveJournal(fd, func(s *moveState) error { return nil }))
	expect(id, -1)
	check(moveFence(fd, id))
	save("source")
	moveDrop(fd, &moveReservations)
	expect(id, -1)
	expect(other, 0)
	save("released")
	expect(id, 0)

	check(moveFence(fd, id))
	expect(id, -1)
	save("checkout-ready")
	for _, phase := range []string{"checkout-ready", "importing", "prepared", "discarding", "deleting"} {
		save(phase)
		expect(id, -1)
	}
	save("discarded")
	expect(id, 0)
	save("deleted")
	expect(id, -2)
	expect(other, 0)
	check(os.WriteFile(dir+"/machine-work/session-moves.json", []byte("truncated"), 0600))
	expect(other, -3)
}
