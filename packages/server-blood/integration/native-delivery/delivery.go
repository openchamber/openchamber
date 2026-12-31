// Paired image. Each descriptor has one serial reader for one generation.
package main

/*
#cgo linux CFLAGS: -D_GNU_SOURCE
#include "local.h"
static int connected(int fd) { return !oc_local_lost(fd); }
*/
import "C"

import (
	"encoding/json"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"sync"
	"unsafe"
)

type object = map[string]any

func obj(v any) object { m, _ := v.(object); return m }
func str(v any) string { s, _ := v.(string); return s }

// Match ECMAScript trim, including the byte order mark before a slash.
func trimmed(text string) string {
	return strings.Trim(text, "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")
}

var sessionID = regexp.MustCompile(`^ses_[\w-]+$`)
var messageID = regexp.MustCompile(`^msg_[\w-]+$`)
var promptID = regexp.MustCompile(`^msg_[0-9a-f]{48}$`)

type launch struct{ instance, generation, root, project string }

func (l launch) valid(row object, session string) bool {
	return row["id"] == session && row["projectID"] == l.project &&
		obj(row["location"])["directory"] == l.root && obj(row["time"])["archived"] == nil &&
		(row["parentID"] == nil || row["parentID"] == "") && row["revert"] == nil
}

// Each Core call yields once to the Session.Service bridge. Only the native
// continuation can choose another operation, report acceptance or retire IDs.
type continuation func(any) object
type reader struct {
	sync.Mutex
	launch
	next    continuation
	pending map[string]string
}

var readers = map[int]*reader{6: {}, 8: {pending: make(map[string]string)}}

func (r *reader) ask(method string, args any, next continuation) object {
	r.next = next
	return object{"method": method, "args": args}
}

func done(result any) object { return object{"result": result} }

func (r *reader) start(fd int, data object) object {
	image, req := obj(data["launch"]), obj(data["request"])
	l := launch{str(image["instance"]), str(image["generation"]), str(image["root"]), str(image["projectID"])}
	if l.instance == "" || l.generation == "" || l.root == "" || l.project == "" ||
		req["instance"] != l.instance || req["generation"] != l.generation || req["directory"] != l.root ||
		(r.instance != "" && r.launch != l) {
		return nil
	}
	r.launch = l
	if fd == 8 {
		return r.submit(obj(req["body"]), data["receipts"] == true)
	}
	return r.delivery(req)
}

//export oc_delivery_step
func oc_delivery_step(fd, start C.int, input *C.char, length C.int, output *C.char, capacity C.int) C.int {
	r := readers[int(fd)]
	if r == nil {
		return 0
	}
	r.Lock()
	defer r.Unlock()
	next := r.next
	r.next = nil
	if input == nil || output == nil || length <= 0 || capacity <= 0 || C.connected(fd) != 1 {
		return 0
	}
	var data any
	if json.Unmarshal(unsafe.Slice((*byte)(unsafe.Pointer(input)), int(length)), &data) != nil {
		return 0
	}
	var command object
	if start == 1 && next == nil {
		command = r.start(int(fd), obj(data))
	} else if start == 0 && next != nil {
		command = next(data)
	}
	if command == nil {
		return 0
	}
	encoded, err := json.Marshal(command)
	if err != nil || len(encoded) > int(capacity) || C.connected(fd) != 1 {
		r.next = nil
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(output)), len(encoded)), encoded)
	return C.int(len(encoded))
}

func (r *reader) active(session string, next continuation) object {
	return r.ask("active", session, next)
}

func (r *reader) sweep() object {
	targets := make(map[string]bool)
	for _, session := range r.pending {
		targets[session] = true
	}
	retired := []string{}
	var advance func() object
	advance = func() object {
		for session := range targets {
			delete(targets, session)
			return r.active(session, func(active any) object {
				if active != false {
					return advance()
				}
				return r.ask("inbox", session, func(rows any) object {
					items, ok := rows.([]any)
					if !ok {
						return nil
					}
					if len(items) != 0 {
						return advance()
					}
					return r.active(session, func(busy any) object {
						if busy == false {
							for id, target := range r.pending {
								if target == session {
									retired = append(retired, id)
								}
							}
						}
						return advance()
					})
				})
			})
		}
		sort.Strings(retired)
		for _, id := range retired {
			delete(r.pending, id)
		}
		return done(object{"retired": retired})
	}
	return advance()
}

// Look up a single ID in the live inbox first. Only the session-scoped
// history operation may supply a record without a sessionID.
func (r *reader) find(session, id string, next func(object) object) object {
	return r.ask("inbox", session, func(rows any) object {
		items, ok := rows.([]any)
		if !ok {
			return nil
		}
		for _, item := range items {
			row := obj(item)
			if row["id"] == id {
				if row["sessionID"] != session {
					return nil
				}
				return next(row)
			}
		}
		return r.ask("message", object{"sessionID": session, "messageID": id}, func(value any) object {
			row := obj(value)
			if value != nil && (row["id"] != id || (row["sessionID"] != nil && row["sessionID"] != session)) {
				return nil
			}
			return next(row)
		})
	})
}

func (r *reader) submit(body object, receipts bool) object {
	session, id, text := str(body["sessionID"]), str(body["id"]), str(body["text"])
	if body["kind"] == "Sweep" {
		return r.sweep()
	}
	if !sessionID.MatchString(session) {
		return nil
	}
	if body["kind"] == "Active" {
		return r.active(session, func(busy any) object {
			if busy != true {
				return nil
			}
			return r.ask("get", session, func(row any) object {
				if !r.valid(obj(row), session) {
					return nil
				}
				return r.active(session, func(still any) object {
					if still != true {
						return nil
					}
					return done(object{"sessionID": session})
				})
			})
		})
	}
	clean := trimmed(text)
	if body["kind"] != "Submit" || !promptID.MatchString(id) || clean == "" ||
		strings.HasPrefix(clean, "/") || len(r.pending) >= 512 || r.pending[id] != "" {
		return nil
	}
	refuse := func() object {
		if receipts {
			return done(object{"type": "refused", "sessionID": session, "id": id})
		}
		return nil
	}
	return r.ask("get", session, func(row any) object {
		if !r.valid(obj(row), session) {
			return refuse()
		}
		return r.find(session, id, func(known object) object {
			if known != nil {
				return refuse()
			}
			args := object{"sessionID": session, "id": id, "text": text, "delivery": "queue"}
			return r.ask("prompt", args, func(value any) object {
				ack := obj(value)
				if ack["id"] != id || ack["sessionID"] != session || ack["type"] != "user" {
					return nil
				}
				return r.ask("get", session, func(after any) object {
					if !r.valid(obj(after), session) {
						return nil
					}
					r.pending[id] = session
					return done(object{"type": "user", "sessionID": session, "id": id})
				})
			})
		})
	})
}

type delivery struct {
	*reader
	action, session, id, text, kind string
	body, config                    object
}

func (r *reader) delivery(req object) object {
	d := &delivery{reader: r, session: str(req["session"]), id: str(req["message"]), action: str(req["action"])}
	if !sessionID.MatchString(d.session) || !messageID.MatchString(d.id) ||
		json.Unmarshal([]byte(str(req["body"])), &d.body) != nil {
		return nil
	}
	d.text = str(d.body["text"])
	if trimmed(d.text) == "" {
		return nil
	}
	switch d.action {
	case "page", "synthetic", "wait-lookup":
		d.kind = "synthetic"
		meta := obj(d.body["metadata"])
		if d.body["resume"] != true || d.body["delivery"] != "steer" || d.body["id"] != d.id {
			return nil
		}
		if d.action == "page" {
			if meta["source"] != "openchamber-share-answer" || str(meta["callId"]) == "" || str(meta["recipientId"]) == "" {
				return nil
			}
		} else if meta["source"] != "openchamber-wait" || meta["type"] != "timer" {
			return nil
		}
	case "prompt", "lookup", "status":
		d.kind = "user"
		d.config = obj(d.body["sendConfig"])
		if str(d.config["providerID"]) == "" || str(d.config["modelID"]) == "" || strings.HasPrefix(d.text, "/") {
			return nil
		}
		d.body = object{"text": d.text}
	default:
		return nil
	}
	return d.ask("get", d.session, func(value any) object {
		if !d.eligible(obj(value)) {
			return nil
		}
		if d.action == "status" {
			return d.activity()
		}
		return d.find(d.session, d.id, func(row object) object {
			if row != nil {
				return d.receipt(row)
			}
			if d.action == "lookup" || d.action == "wait-lookup" {
				return nil
			}
			return d.activity()
		})
	})
}

func variant(v any) any {
	if v == nil {
		return "default"
	}
	return v
}

func (d *delivery) eligible(row object) bool {
	if !d.valid(row, d.session) {
		return false
	}
	if d.kind == "synthetic" {
		return true
	}
	model := obj(row["model"])
	return model["providerID"] == d.config["providerID"] && model["id"] == d.config["modelID"] &&
		reflect.DeepEqual(variant(model["variant"]), variant(d.config["variant"])) &&
		(d.config["agent"] == nil || d.config["agent"] == "" || reflect.DeepEqual(row["agent"], d.config["agent"]))
}

func (d *delivery) matches(row object) bool {
	mode, present := row["delivery"]
	if row["id"] != d.id || row["type"] != d.kind || (present && mode != "steer") {
		return false
	}
	payload := row
	if row["payload"] != nil {
		payload = obj(row["payload"])
	}
	for _, field := range []string{"agents", "skills", "files"} {
		if payload[field] != nil {
			if entries, ok := payload[field].([]any); !ok || len(entries) != 0 {
				return false
			}
		}
	}
	for _, field := range []string{"text", "description", "metadata"} {
		value, present := payload[field]
		want, expected := d.body[field]
		if present != expected || !reflect.DeepEqual(value, want) {
			return false
		}
	}
	return true
}

func (d *delivery) receipt(row object) object {
	if !d.matches(row) {
		return nil
	}
	return d.ask("get", d.session, func(after any) object {
		if !d.eligible(obj(after)) {
			return nil
		}
		return done(3)
	})
}

// Core appends an idle row when a turn ends, whatever its outcome. A completed
// assistant can also be the last row before that marker is written.
func settled(last object) bool {
	if last["type"] == "idle" {
		return last["outcome"] == "succeeded" || last["outcome"] == "failed" || last["outcome"] == "interrupted"
	}
	completed, _ := obj(last["time"])["completed"].(float64)
	return last["type"] == "assistant" && completed != 0
}

func (d *delivery) activity() object {
	return d.active(d.session, func(busy any) object {
		if d.kind == "synthetic" {
			return d.send()
		}
		if busy != false {
			return done(2)
		}
		return d.ask("inbox", d.session, func(rows any) object {
			items, ok := rows.([]any)
			if !ok {
				return nil
			}
			if len(items) != 0 {
				return done(2)
			}
			return d.ask("messages", object{"sessionID": d.session, "limit": 1, "order": "desc"}, func(value any) object {
				rows, ok := value.([]any)
				if !ok {
					return nil
				}
				if len(rows) > 0 {
					if !settled(obj(rows[0])) {
						return done(2)
					}
				}
				if d.action == "status" {
					return done(1)
				}
				return d.send()
			})
		})
	})
}

func (d *delivery) send() object {
	return d.ask("get", d.session, func(row any) object {
		if !d.eligible(obj(row)) {
			return nil
		}
		args := object{"sessionID": d.session, "id": d.id, "text": d.text}
		verify := func(result any) object {
			ack := obj(result)
			if ack["sessionID"] != d.session || !d.matches(ack) {
				return nil
			}
			return d.find(d.session, d.id, d.receipt)
		}
		if d.kind == "synthetic" {
			args["delivery"], args["resume"], args["metadata"] = "steer", true, d.body["metadata"]
			if description, ok := d.body["description"]; ok {
				args["description"] = description
			}
			return d.ask("synthetic", args, verify)
		}
		return d.active(d.session, func(busy any) object {
			if busy != false {
				return nil
			}
			return d.ask("prompt", args, verify)
		})
	})
}
