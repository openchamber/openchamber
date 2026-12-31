package main

import (
	"context"
	"fmt"
	"regexp"
	"time"
)

var promptID = regexp.MustCompile(`^msg_[A-Za-z0-9_-]{1,252}$`)

// The dispatch receipt's assignmentId is also the ID of the user message in
// history. While the prompt waits in the inbox, history doesn't contain it.
//
// Only text before the next user message belongs to this prompt. Control
// history omits turn boundaries, so once another prompt joins the session,
// later text cannot be attributed. started reports any assistant message after
// this prompt, including one that answers someone else.
func answer(rows []object, prompt string) (reply object, found, started bool) {
	closed := false
	for _, row := range rows {
		switch text(row, "role") {
		case "user":
			if text(row, "id") == prompt {
				found = true
			} else if found {
				closed = true
			}
		case "assistant":
			if found {
				started = true
				if !closed {
					reply = row
				}
			}
		}
	}
	return reply, found, started
}

func (c *command) history(ctx context.Context, limit int) []object {
	r := c.read(ctx, "messages", object{"sessionId": c.id, "directory": c.directory, "role": "all", "limit": limit})
	return c.rows(r, "messages")
}

// The native CLI polls all actions locally. Without a prompt, wait for idle
// as web does. With one, idle counts only if it was read after the prompt
// reached history: the run that took it from the inbox has then ended, whatever
// else ran in this session. A nil reply means the turn left no text that can be
// attributed to the prompt.
func (c *command) await(prompt string) (object, object) {
	const recent, deep = 25, 400
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(c.timeout)*time.Second)
	defer cancel()
	delivered, active, search := false, false, true
	stopped := ""
	for {
		r := c.read(ctx, "status", object{"sessionId": c.id, "directory": c.directory})
		status := child(r, "sessionStatus")
		switch text(status, "type") {
		case "waiting":
			if prompt == "" || !c.assistant {
				return status, nil
			}
			reply, _, _ := answer(c.history(ctx, recent), prompt)
			return status, reply
		case "busy":
			active, search, stopped = true, true, ""
		case "idle":
			if prompt == "" {
				return status, nil
			}
			rows := c.history(ctx, recent)
			reply, found, started := answer(rows, prompt)
			// A long turn can push the prompt out of the short page. Repeat the
			// deep read only after new activity.
			if !found && len(rows) == recent && (search || delivered) {
				search = false
				reply, found, started = answer(c.history(ctx, deep), prompt)
			}
			if !found {
				if delivered {
					c.fail(1, "Cannot find the sent prompt in recent session history. Check the session before retrying.")
				}
				break
			}
			if !delivered {
				// This status may predate the run. Read it again right away.
				delivered = true
				continue
			}
			if reply != nil {
				if millis(reply, "completedAt") > 0 {
					return status, reply
				}
				// A new run can start between the two reads, so confirm once.
				if id := text(reply, "id"); id != "" && stopped == id {
					c.fail(1, "The answer stopped before it was complete. Check the session before retrying.")
				} else {
					stopped = id
				}
			} else if active || started {
				return status, nil
			}
		}
		select {
		case <-ctx.Done():
			c.fail(1, c.expired())
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func (c *command) expired() string {
	return fmt.Sprintf("Session did not become idle within %d seconds", c.timeout)
}
