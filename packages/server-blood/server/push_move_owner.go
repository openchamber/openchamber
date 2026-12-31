package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"encoding/json/jsontext"
	"errors"
	"fmt"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"
)

// The coordinator never receives a hub credential. Yield the signed wire to
// the same Blood worker for a fresh policy, registration and caller check.
type ownerEndpoint struct{ ID, Server, Name string }
type ownerInput struct {
	Core                                 moveCore
	Source, Target                       ownerEndpoint
	Session, Directory, Identity, Origin string
	Dev, Inode                           uint64
	Push, LocalSession                   bool
}
type ownerMove struct {
	ownerInput
	dir          int
	server, root string
	exchange     func(ownerEndpoint, string) string
}
type ownerDestination struct {
	Node      *string `json:"nodeId"`
	Machine   string  `json:"machine"`
	Session   string  `json:"sessionId"`
	Directory string  `json:"directory"`
	Key       *string `json:"key"`
	At        int64   `json:"at"`
}
type ownerReceipt struct {
	ownerDestination
	Pushed bool `json:"pushed"`
}
type ownerJob struct {
	Source       string            `json:"source"`
	Target       string            `json:"target"`
	Session      string            `json:"sessionId"`
	Copy         string            `json:"copyId"`
	Phase        string            `json:"phase"`
	Durable      bool              `json:"durable,omitempty"`
	Pushed       bool              `json:"pushed,omitempty"`
	Destination  *ownerDestination `json:"destination,omitempty"`
	SourceServer string            `json:"sourceServer"`
	TargetServer string            `json:"targetServer"`
	Directory    string            `json:"directory"`
}
type ownerObject = map[string]any

var ownerInsecure = &movePeerError{Status: 409, Code: "insecure_route", Message: "Update OpenChamber on both computers before moving a session"}
var ownerBusy = &movePeerError{Status: 503, Code: "session_moving", Message: "Retry when both computers are available to finish this move"}
var ownerProof = &movePeerError{Status: 409, Code: "move_proof_invalid", Message: "Could not verify the imported session"}

func (m *ownerMove) call(peer ownerEndpoint, request ownerObject, out any) error {
	body := moveJSON(request)
	wire, err := moveSign(m.dir, m.server, peer.Server, "request", body)
	if err != nil {
		return ownerInsecure
	}
	if peer.ID == "local" {
		verified, err := moveVerify(m.server, m.server, "request", wire)
		if err != nil {
			return ownerInsecure
		}
		ctx := moveContext{Owner: m.server, Server: m.server, Directory: m.root, Identity: m.Identity, Origin: m.Origin, Dev: m.Dev, Inode: m.Inode, Core: m.Core}
		if m.LocalSession {
			ctx.SessionID = m.Session
		}
		reply, err := moveParticipant(m.dir, ctx, verified)
		if err != nil {
			return err
		}
		wire, err = moveSign(m.dir, m.server, m.server, moveDigest(body), reply)
		if err != nil {
			return ownerInsecure
		}
	} else {
		wire = json.RawMessage(m.exchange(peer, string(wire)))
	}
	reply, err := moveVerify(peer.Server, m.server, moveDigest(body), wire)
	if err != nil || !jsontext.Value(reply).IsValid() || json.Unmarshal(reply, out) != nil {
		return ownerInsecure
	}
	return nil
}

type ownerCheckout struct {
	Directory string `json:"directory"`
	Name      string `json:"name"`
	Identity  string `json:"identity"`
}
type ownerPlan struct {
	Identity    string          `json:"identity"`
	Branch      json.RawMessage `json:"branch"`
	Commit      string          `json:"commit"`
	OnRemote    *bool           `json:"onRemote"`
	Uncommitted *bool           `json:"uncommitted"`
	NewFiles    []string        `json:"newFiles"`
	NeedsPush   bool            `json:"needsPush"`
	CanPush     bool            `json:"canPush"`
	Checkouts   []ownerCheckout `json:"checkouts"`
}

// A peer may use a different OS. Validate its wire spelling without
// resolving paths against the coordinator's filesystem.
func moveDrive(dir string) bool {
	return len(dir) >= 3 && dir[0] >= 'A' && dir[0] <= 'Z' && dir[1:3] == ":/"
}

func moveCheckoutPath(dir string) bool {
	if strings.ContainsRune(dir, 0) || path.Clean(dir) != dir {
		return false
	}
	if path.IsAbs(dir) {
		return !strings.HasPrefix(dir, "/nodes/")
	}
	if !moveDrive(dir) || strings.ContainsAny(dir[3:], `:\`) {
		return false
	}
	for name := range strings.SplitSeq(dir[3:], "/") {
		if strings.HasSuffix(name, ".") || strings.HasSuffix(name, " ") {
			return false
		}
	}
	return true
}

// Only Core may return native separators. Keep signed wire fields exact.
func moveCorePath(raw, root string) string {
	if moveDrive(root) && len(raw) >= 3 && (raw[0] == root[0] || raw[0] == root[0]+'a'-'A') && raw[1] == ':' && (raw[2] == '/' || raw[2] == '\\') {
		return root[:1] + strings.ReplaceAll(raw[1:], `\`, "/")
	}
	return raw
}

func moveURIPath(dir string) string {
	if moveDrive(dir) {
		return "/" + dir
	}
	return dir
}

func (m *ownerMove) plan() (ownerPlan, error) {
	var p ownerPlan
	if err := m.call(m.Source, ownerObject{"action": "plan", "sessionId": m.Session}, &p); err != nil {
		return p, err
	}
	var branch *string
	if p.Identity == "" || p.Commit == "" || p.OnRemote == nil || p.Uncommitted == nil || p.NewFiles == nil || json.Unmarshal(p.Branch, &branch) != nil {
		return p, ownerInsecure
	}
	p.NeedsPush = !*p.OnRemote
	p.CanPush = p.NeedsPush && branch != nil
	p.Checkouts = nil
	if err := m.call(m.Target, ownerObject{"action": "projects", "identity": p.Identity}, &p.Checkouts); err != nil {
		return p, err
	}
	if p.Checkouts == nil {
		return p, ownerInsecure
	}
	for _, c := range p.Checkouts {
		if c.Identity != p.Identity || c.Name == "" || !moveCheckoutPath(c.Directory) {
			return p, ownerInsecure
		}
	}
	return p, nil
}

func ownerRedirect(dir int, session string) (json.RawMessage, error) {
	var redirect json.RawMessage
	err := moveJournal(dir, func(s *moveState) error {
		redirect = s.Redirects[session]
		if redirect == nil {
			redirect = s.HubRedirects[session]
		}
		return nil
	})
	return redirect, err
}

func ownerSave(dir int, op string, job ownerJob) error {
	return moveJournal(dir, func(s *moveState) error {
		s.Jobs[op] = moveJSON(job)
		return nil
	})
}

func (m *ownerMove) settle(op string, job ownerJob) (any, error) {
	commit := job.Phase == "commit" && job.Durable && job.Destination != nil
	if !commit && job.Phase != "locking" && job.Phase != "staging" {
		return nil, ownerBusy
	}
	source := ownerObject{"action": "release-source", "operation": op, "sessionId": job.Session}
	target := ownerObject{"action": "discard-target", "operation": op, "sessionId": job.Copy}
	if commit {
		dest := *job.Destination
		if dest.Session != job.Copy || dest.Directory != job.Directory || !dest.matches(job.Target) {
			return nil, ownerBusy
		}
		if m.Source.ID != "local" {
			dest.Key = nil
			dest.Node = nil
		}
		source["action"] = "delete-source"
		source["destination"] = dest
		target["action"] = "publish-target"
	}
	ack := func(peer ownerEndpoint, req ownerObject) bool {
		var reply struct{ OK bool }
		return m.call(peer, req, &reply) == nil && reply.OK
	}
	if !ack(m.Source, source) || job.Phase != "locking" && !ack(m.Target, target) {
		return nil, ownerBusy
	}
	err := moveJournal(m.dir, func(s *moveState) error {
		if commit && m.Source.ID != "local" {
			s.HubRedirects[job.Session] = moveJSON(job.Destination)
		}
		delete(s.Jobs, op)
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !commit {
		return nil, nil
	}
	return ownerReceipt{*job.Destination, job.Pushed}, nil
}

func (d ownerDestination) matches(target string) bool {
	if target == "local" {
		return d.Node == nil && d.Key != nil && *d.Key == d.Directory
	}
	return d.Node != nil && *d.Node == target
}

func (m *ownerMove) run(action string) (any, error) {
	if action == "move-owner-redirect" {
		dest, err := ownerRedirect(m.dir, m.Session)
		return ownerObject{"redirect": dest}, err
	}
	if m.Source.Server == m.Target.Server || m.Source.Server == "" || m.Target.Server == "" {
		return nil, ownerInsecure
	}
	if action == "move-owner-plan" {
		return m.plan()
	}
	if action != "move-owner-start" || (m.Target.ID == "local" || m.Source.ID == "local") && !m.Core.managed() {
		return nil, ownerInsecure
	}
	var prior ownerDestination
	var op string
	var job ownerJob
	err := moveJournal(m.dir, func(s *moveState) error {
		if s.HubRedirects[m.Session] != nil {
			if m.Target.ID == "local" && json.Unmarshal(s.HubRedirects[m.Session], &prior) == nil && prior.matches("local") && prior.Directory == m.Directory {
				return nil
			}
			return &movePeerError{Status: 409, Code: "session_moved", Message: "This session already moved"}
		}
		for id, raw := range s.Jobs {
			var pending ownerJob
			if json.Unmarshal(raw, &pending) != nil {
				return errMoveJournal
			}
			if pending.Session != m.Session || pending.Source != m.Source.ID {
				continue
			}
			if op != "" || pending.Target != m.Target.ID || pending.SourceServer != m.Source.Server || pending.TargetServer != m.Target.Server || pending.Directory != m.Directory {
				return ownerBusy
			}
			op, job = id, pending
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if prior.Session != "" {
		return prior, nil
	}
	if op != "" {
		result, err := m.settle(op, job)
		if err != nil || result != nil {
			return result, err
		}
	}
	if m.Source.ID == "local" {
		dest, err := ownerRedirect(m.dir, m.Session)
		if err != nil {
			return nil, err
		}
		if dest != nil {
			var prior ownerDestination
			if json.Unmarshal(dest, &prior) != nil || prior.Node == nil || *prior.Node != m.Target.ID || prior.Directory != m.Directory {
				return nil, moveConflict
			}
			return prior, nil
		}
	}
	p, err := m.plan()
	if err != nil {
		return nil, err
	}
	found := false
	for _, c := range p.Checkouts {
		if c.Directory == m.Directory {
			found = true
		}
	}
	if !found {
		return nil, &movePeerError{Status: 404, Code: "not_a_project", Message: "Choose a registered checkout of this repository"}
	}
	if !*p.OnRemote || *p.Uncommitted || len(p.NewFiles) != 0 {
		return nil, ownerInsecure
	}
	hubProof, err := projectTransfer(m.dir, relayFrame{Op: "project-key", ServerID: m.server, Body: json.RawMessage(`{}`)})
	if err != nil {
		return nil, ownerInsecure
	}
	key := string(hubProof)
	if m.Target.ID != "local" {
		key = m.exchange(m.Target, "")
	}
	var proof projectProof
	if json.Unmarshal([]byte(key), &proof) != nil || proof.ID != m.Target.Server {
		return nil, ownerInsecure
	}
	if _, err := proof.verify(m.Target.Server); err != nil {
		return nil, ownerInsecure
	}
	var uuid [16]byte
	rand.Read(uuid[:])
	uuid[6] = uuid[6]&15 | 64
	uuid[8] = uuid[8]&63 | 128
	op = fmt.Sprintf("%x-%x-%x-%x-%x", uuid[:4], uuid[4:6], uuid[6:8], uuid[8:10], uuid[10:])
	copyID := fmt.Sprintf("ses_%012x%s", ^(time.Now().UnixMilli()<<12)&0xffffffffffff, rand.Text()[:14])
	job = ownerJob{Source: m.Source.ID, Target: m.Target.ID, Session: m.Session, Copy: copyID, Phase: "locking", SourceServer: m.Source.Server, TargetServer: m.Target.Server, Directory: m.Directory}
	if err := ownerSave(m.dir, op, job); err != nil {
		return nil, err
	}
	err = m.stage(op, &job, p, proof, string(hubProof))
	// After an ambiguous journal write, neither rollback nor deletion is safe.
	if errors.Is(err, errMoveJournal) {
		return nil, err
	}
	answer, settleErr := m.settle(op, job)
	if settleErr != nil {
		return nil, settleErr
	}
	return answer, err
}

func (m *ownerMove) stage(op string, job *ownerJob, plan ownerPlan, proof projectProof, hubProof string) error {
	var capture struct{ Sealed string }
	if err := m.call(m.Source, ownerObject{"action": "capture", "operation": op, "sessionId": m.Session, "push": false, "hubProof": hubProof}, &capture); err != nil {
		return err
	}
	purpose := func(action string) string { return "session-move-v2:" + action + ":" + op }
	raw, err := moveOpen(m.dir, m.server, purpose("capture"), capture.Sealed)
	if err != nil || !jsontext.Value(raw).IsValid() {
		return ownerProof
	}
	var snap struct {
		Identity, Relative, Digest string
		Origin                     struct{ ServerID, Label string }
		State                      struct {
			Checkout, ProjectRoot, Commit, Patch string
			Branch                               json.RawMessage
			OnRemote                             bool
			Untracked                            []json.RawMessage
		}
		Exported json.RawMessage
	}
	if json.Unmarshal(raw, &snap) != nil {
		return ownerProof
	}
	st := snap.State
	if snap.Identity != plan.Identity || snap.Relative != "" || snap.Origin.ServerID != m.Source.Server || snap.Digest != moveDigest(snap.Exported) ||
		!moveCheckoutPath(st.Checkout) || st.Checkout == "/" || st.Checkout != st.ProjectRoot || !st.OnRemote ||
		st.Patch != "" || st.Untracked == nil || len(st.Untracked) != 0 || st.Commit != plan.Commit || !bytes.Equal(st.Branch, plan.Branch) {
		return ownerProof
	}
	at := time.Now().UnixMilli()
	payload, err := ownerPayload(snap.Exported, st.Checkout, m.Directory, m.Session, job.Copy, ownerObject{
		"operation": op, "serverId": m.Source.Server, "label": snap.Origin.Label, "sessionId": m.Session, "directory": st.Checkout, "at": at,
	})
	if err != nil {
		return ownerProof
	}
	if len(payload) > 32<<20 {
		return &movePeerError{Status: 413, Code: "move_transcript_too_large", Message: "The session history exceeds the 32 MiB move limit"}
	}
	job.Phase = "staging"
	if ownerSave(m.dir, op, *job) != nil {
		return errMoveJournal
	}
	send := func(action string, body json.RawMessage, out any) error {
		sealed, err := moveSeal(proof, purpose(action), body)
		if err != nil {
			return ownerProof
		}
		return m.call(m.Target, ownerObject{"action": action, "operation": op, "sessionId": job.Copy, "sealed": sealed}, out)
	}
	var checkout struct{ Directory string }
	if err := send("prepare", moveJSON(ownerObject{"identity": plan.Identity, "checkout": ownerObject{"directory": m.Directory, "branch": st.Branch, "commit": st.Commit, "patch": nil, "untracked": st.Untracked}}), &checkout); err != nil {
		return err
	}
	if checkout.Directory != m.Directory {
		return ownerProof
	}
	var receipt struct{ Operation, SessionID, Digest string }
	if err := send("stage", payload, &receipt); err != nil {
		return err
	}
	if receipt.Operation != op || receipt.SessionID != job.Copy || receipt.Digest != moveDigest(payload) {
		return ownerProof
	}
	var validation struct{ OK bool }
	if err := m.call(m.Source, ownerObject{"action": "validate", "operation": op, "sessionId": m.Session, "digest": snap.Digest}, &validation); err != nil || !validation.OK {
		return ownerProof
	}
	key := "/nodes/" + m.Target.ID + moveURIPath(m.Directory)
	job.Destination = &ownerDestination{&m.Target.ID, m.Target.Name, job.Copy, m.Directory, &key, at}
	if m.Target.ID == "local" {
		job.Destination.Node = nil
		job.Destination.Key = &job.Directory
	}
	job.Phase = "commit"
	job.Durable = true
	if ownerSave(m.dir, op, *job) != nil {
		return errMoveJournal
	}
	return nil
}

func ownerPayload(raw json.RawMessage, from, to, session, copyID string, origin ownerObject) (json.RawMessage, error) {
	var exported struct {
		Info     ownerObject
		Messages []ownerObject
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if d.Decode(&exported) != nil || exported.Info["id"] != session || exported.Info["parentID"] != nil || exported.Messages == nil {
		return nil, ownerProof
	}
	location, _ := exported.Info["location"].(ownerObject)
	rawDir, _ := location["directory"].(string)
	if moveCorePath(rawDir, from) != from {
		return nil, ownerProof
	}
	sourceURI, targetURI := moveURIPath(from), moveURIPath(to)
	var rewrite func(any) any
	rewrite = func(v any) any {
		switch x := v.(type) {
		case ownerObject:
			for k, y := range x {
				x[k] = rewrite(y)
			}
		case []any:
			for i, y := range x {
				x[i] = rewrite(y)
			}
		case string:
			wire := moveCorePath(x, from)
			if wire == from || strings.HasPrefix(wire, from+"/") {
				return to + wire[len(from):]
			}
			if strings.HasPrefix(x, "file://") {
				u, err := url.Parse(x)
				if err == nil && u.Host == "" && (u.Path == sourceURI || strings.HasPrefix(u.Path, sourceURI+"/")) {
					u.Path = targetURI + u.Path[len(sourceURI):]
					return u.String()
				}
			}
		}
		return v
	}
	rewrite(exported.Info)
	exported.Info["id"] = copyID
	meta, _ := exported.Info["metadata"].(ownerObject)
	if meta == nil {
		meta = ownerObject{}
	}
	oc, _ := meta["openchamber"].(ownerObject)
	if oc == nil {
		oc = ownerObject{}
	}
	delete(oc, "movedTo")
	// The import sets the busy time back, so an answered question would count again.
	if sign, _ := oc["turnSigns"].(ownerObject); sign["waits_reader"] == true {
		times, _ := exported.Info["time"].(ownerObject)
		stamp := func(v any) float64 {
			n, _ := v.(json.Number)
			f, _ := n.Float64()
			return f
		}
		if stamp(sign["at"]) < max(stamp(times["idle"]), stamp(times["busy"])) {
			delete(oc, "turnSigns")
		}
	}
	oc["movedFrom"] = origin
	meta["openchamber"] = oc
	exported.Info["metadata"] = meta
	for _, message := range exported.Messages {
		if message == nil {
			return nil, ownerProof
		}
		files, _ := message["files"].([]any)
		for _, entry := range files {
			file, _ := entry.(ownerObject)
			source, _ := file["source"].(ownerObject)
			uri, _ := source["uri"].(string)
			if source["type"] == "uri" && strings.HasPrefix(uri, "file://") {
				u, err := url.Parse(uri)
				if err != nil || u.Host != "" || (moveDrive(from) || moveDrive(to)) && strings.Contains(u.Path, `\`) || !strings.HasPrefix(path.Clean(u.Path), sourceURI+"/") {
					file["source"] = ownerObject{"type": "inline"}
				}
			}
		}
		rewrite(message)
	}
	// The web participant hashes the parsed stage schema in this field order.
	return moveJSON(struct {
		Info     ownerObject   `json:"info"`
		Messages []ownerObject `json:"messages"`
		Location ownerObject   `json:"location"`
	}{exported.Info, exported.Messages, ownerObject{"directory": to}}), nil
}

// One exchange per locked profile descriptor. The worker stops it before
// unlocking, including on a failed grant check or oversized answer. A Go
// coroutine cannot safely span C callbacks from different worker threads.
type ownerTurn struct {
	steps   chan json.RawMessage
	replies chan string
}

var ownerTurns sync.Map

func moveOwner(dir int, in relayFrame) ([]byte, error) {
	if in.Op == "move-owner-stop" {
		if v, ok := ownerTurns.LoadAndDelete(dir); ok {
			turn := v.(*ownerTurn)
			close(turn.replies)
			// Join before the profile descriptor can be closed or reused.
			for range turn.steps {
			}
		}
		return []byte(`{}`), nil
	}
	var turn *ownerTurn
	if in.Op == "move-owner-next" {
		v, ok := ownerTurns.Load(dir)
		if !ok {
			return nil, badPush
		}
		turn = v.(*ownerTurn)
		turn.replies <- in.Content
	} else {
		m := ownerMove{dir: dir, server: in.ServerID, root: in.Path}
		if json.Unmarshal(in.Body, &m.ownerInput) != nil {
			return nil, badPush
		}
		turn = &ownerTurn{steps: make(chan json.RawMessage), replies: make(chan string)}
		if _, ok := ownerTurns.LoadOrStore(dir, turn); ok {
			return nil, badPush
		}
		go func() {
			defer close(turn.steps)
			cancelled := false
			m.exchange = func(peer ownerEndpoint, wire string) string {
				if cancelled {
					return ""
				}
				frame := moveJSON(ownerObject{"peer": peer.ID, "wire": wire})
				// Yield the size before sending a large stage. The Blood worker
				// can allocate exactly once without replaying a journal mutation.
				if len(frame) > 262144 {
					turn.steps <- moveJSON(ownerObject{"bytes": len(frame)})
					if _, ok := <-turn.replies; !ok {
						cancelled = true
						return ""
					}
				}
				turn.steps <- frame
				reply, ok := <-turn.replies
				cancelled = !ok
				return reply
			}
			result, err := m.run(in.Op)
			if prior, ok := result.(ownerDestination); ok {
				// Replaying a completed clean-checkout move has the same UI
				// response contract as the original successful POST.
				result = ownerReceipt{prior, false}
			}
			if cancelled {
				return
			}
			status := 200
			if err != nil {
				var problem *movePeerError
				if !errors.As(err, &problem) {
					problem = &movePeerError{Status: 503, Code: "move_journal_unavailable", Message: "Could not confirm the session move journal"}
				}
				status = problem.Status
				result = ownerObject{"code": problem.Code, "error": problem.Message}
			}
			turn.steps <- moveJSON(ownerObject{"status": status, "body": result})
		}()
	}
	step, ok := <-turn.steps
	if !ok {
		return nil, badPush
	}
	return step, nil
}
