package main

import "time"

// Kinds whose files a request of this server reads, changes and replaces.
// The old server did both in one thread, so neither could lose a change.
var acctSharedFiles = map[string]bool{"profile": true, "magic-prompts": true, "snippets": true, "agents": true, "commands": true,
	"skills": true, "plugins": true, "skill-catalogs": true, "opencode-config": true, "mcp": true}

// withWrites runs while Blood holds the lock its saving requests take.
func (r *acctRuntime) withWrites(run func()) {
	r.turn++
	id, given := r.turn, make(chan struct{})
	if r.turns == nil {
		r.turns = map[int]chan struct{}{}
	}
	r.turns[id] = given
	r.tell("writes-turn", map[string]any{"id": id})
	defer func() {
		delete(r.turns, id)
		r.tell("writes-done", map[string]any{"id": id})
	}()
	got := false
	r.await(func() {
		select {
		case <-given:
			got = true
		case <-time.After(30 * time.Second):
		}
	})
	if !got {
		acctMissing("Settings are busy")
	}
	run()
}
