package main

/*
#include <stdlib.h>
#include <string.h>
#if defined(__linux__) || defined(_WIN32)
typedef struct git_repository git_repository;
typedef struct git_reference git_reference;
typedef struct git_oid git_oid;
typedef struct git_branch_iterator git_branch_iterator;
#ifdef _WIN32
#define MOVE_API
#else
#define MOVE_API __attribute__((weak))
#endif
extern int git_repository_head(git_reference **,git_repository *) MOVE_API;
extern int git_reference_is_branch(const git_reference *) MOVE_API;
extern const char *git_reference_shorthand(const git_reference *) MOVE_API;
extern const git_oid *git_reference_target(const git_reference *) MOVE_API;
extern void git_reference_free(git_reference *) MOVE_API;
extern char *git_oid_tostr(char *,size_t,const git_oid *) MOVE_API;
extern int git_oid_equal(const git_oid *,const git_oid *) MOVE_API;
extern int git_branch_iterator_new(git_branch_iterator **,git_repository *,int) MOVE_API;
extern int git_branch_next(git_reference **,int *,git_branch_iterator *) MOVE_API;
extern void git_branch_iterator_free(git_branch_iterator *) MOVE_API;
extern int git_graph_descendant_of(git_repository *,const git_oid *,const git_oid *) MOVE_API;
extern int git_status_foreach(git_repository *,int (*)(const char *,unsigned,void *),void *) MOVE_API;
static int move_dirty(const char *path,unsigned status,void *payload) {
    return (status & ~16384u) != 0; // Ignore GIT_STATUS_IGNORED.
}
#endif
// Only report an unchanged checkout. No fetch, checkout or push.
static int move_head(void *ptr,char *commit,char **branch) {
#if defined(__linux__) || defined(_WIN32)
    git_repository *repo=ptr;
    git_reference *head=NULL,*ref=NULL;
    git_branch_iterator *it=NULL;
    int kind,rc,result=-1;
    if (!git_repository_head || !git_reference_is_branch || !git_reference_shorthand ||
        !git_reference_target || !git_reference_free || !git_oid_tostr || !git_oid_equal ||
        !git_branch_iterator_new || !git_branch_next || !git_branch_iterator_free ||
        !git_graph_descendant_of || !git_status_foreach || git_repository_head(&head,repo)) return -1;
    const git_oid *id=git_reference_target(head);
    if (!id || !git_oid_tostr(commit,41,id) || git_status_foreach(repo,move_dirty,NULL) ||
        git_branch_iterator_new(&it,repo,2)) goto done;
    if (git_reference_is_branch(head)) {
        const char *name=git_reference_shorthand(head);
        if (!name || !(*branch=strdup(name))) goto done;
    }
    while ((rc=git_branch_next(&ref,&kind,it))==0) {
        const git_oid *tip=git_reference_target(ref);
        int match=tip ? (git_oid_equal(tip,id) ? 1 : git_graph_descendant_of(repo,tip,id)) : 0;
        git_reference_free(ref);
        if (match) { result=match; goto done; }
    }
    if (rc==-31) result=0; // GIT_ITEROVER
done:
    if (it) git_branch_iterator_free(it);
    git_reference_free(head);
    return result;
#else
    return -1;
#endif
}
*/
import "C"

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/json/jsontext"
	"errors"
	"ocplace/plat"
	"os"
	"regexp"
	"sync"
	"unicode/utf8"
	"unsafe"
)

// Keep object order for signed-envelope.ts. Normalise JSON string escapes
// without turning HTML characters into a different signed statement.
func moveJSON(v any) json.RawMessage {
	raw, err := json.Marshal(v)
	text := jsontext.Value(raw)
	if err != nil || text.Format(jsontext.PreserveRawStrings(false)) != nil {
		return nil
	}
	return json.RawMessage(text)
}

func moveDigest(body json.RawMessage) string {
	sum := sha256.Sum256(moveJSON(body))
	return hex.EncodeToString(sum[:])
}

func moveStatement(from, to, context string, body json.RawMessage) string {
	return string(moveJSON([]string{"openchamber-session-move-v2", from, to, context, moveDigest(body)}))
}

func moveSign(dir int, from, to, context string, body json.RawMessage) (json.RawMessage, error) {
	signer, err := relaySigningKey(dir, relayFrame{Op: "sign"})
	if err != nil || relayIdentity(signer) != from || to == "" || context == "" || !jsontext.Value(body).IsValid() {
		return nil, badPush
	}
	sig, err := relaySignature(signer, moveStatement(from, to, context, body))
	var fields map[string]string
	if err != nil || json.Unmarshal(sig, &fields) != nil {
		return nil, badPush
	}
	return moveJSON(map[string]any{"key": pushJWK(signer), "body": body, "signature": fields["sig"]}), nil
}

func moveVerify(from, to, context string, wire json.RawMessage) (json.RawMessage, error) {
	var frame map[string]json.RawMessage
	var key map[string]string
	var sig string
	if !jsontext.Value(wire).IsValid() || json.Unmarshal(wire, &frame) != nil || len(frame) != 3 ||
		json.Unmarshal(frame["key"], &key) != nil || json.Unmarshal(frame["signature"], &sig) != nil ||
		to == "" || context == "" || frame["body"] == nil ||
		!projectSigned(from, key, moveStatement(from, to, context, frame["body"]), sig) {
		return nil, badPush
	}
	return frame["body"], nil
}

func moveSeal(proof projectProof, purpose string, body json.RawMessage) (string, error) {
	recipient, err := proof.verify(proof.ID)
	if err != nil || !jsontext.Value(body).IsValid() {
		return "", badPush
	}
	return projectSeal(recipient, body, moveJSON([]string{proof.ID, purpose}))
}

func moveOpen(dir int, server, purpose, sealed string) (json.RawMessage, error) {
	_, key, err := projectKeys(dir, server)
	if err != nil {
		return nil, err
	}
	plain, err := projectOpen(key, sealed, moveJSON([]string{server, purpose}))
	if err != nil || !jsontext.Value(plain).IsValid() {
		clear(plain)
		return nil, badPush
	}
	return plain, nil
}

type moveState struct {
	Version      int                        `json:"version"`
	Redirects    map[string]json.RawMessage `json:"redirects"`
	HubRedirects map[string]json.RawMessage `json:"hubRedirects"`
	Jobs         map[string]json.RawMessage `json:"jobs"`
	Participants map[string]json.RawMessage `json:"participants"`
}

var errMoveJournal = errors.New("move_journal_unavailable")
var moveUUID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
var moveSessionID = regexp.MustCompile(`^ses_[A-Za-z0-9]{8,64}$`)
var moveFailedProfiles sync.Map

func (s moveState) valid() bool {
	if s.Version != 1 || s.Redirects == nil || s.HubRedirects == nil || s.Jobs == nil || s.Participants == nil {
		return false
	}
	for op, record := range s.Participants {
		var entry moveEntry
		if !moveUUID.MatchString(op) || json.Unmarshal(record, &entry) != nil || !moveSessionID.MatchString(entry.Session) || entry.Owner == "" {
			return false
		}
		switch entry.Phase {
		case "source", "deleting", "preparing", "checkout-ready", "importing", "prepared", "discarding", "discarded", "released", "deleted":
		default:
			return false
		}
	}
	for op, record := range s.Jobs {
		var job ownerJob
		if !moveUUID.MatchString(op) || json.Unmarshal(record, &job) != nil || !moveSessionID.MatchString(job.Session) || !moveSessionID.MatchString(job.Copy) ||
			(job.Phase != "locking" && job.Phase != "staging" && job.Phase != "commit") ||
			job.Phase == "commit" && (job.Destination == nil || job.Destination.Session != job.Copy) {
			return false
		}
	}
	for _, list := range []map[string]json.RawMessage{s.Redirects, s.HubRedirects} {
		for session, record := range list {
			var dest ownerDestination
			if !moveSessionID.MatchString(session) || json.Unmarshal(record, &dest) != nil || !moveSessionID.MatchString(dest.Session) || dest.Directory == "" {
				return false
			}
		}
	}
	return true
}

// All callers hold the private profile's push lock. Reload on every step,
// including retries following a lost acknowledgement or a process restart.
func moveJournal(dir int, edit func(*moveState) error) error {
	defer moveFenceDone(dir)
	const name = "session-moves.json"
	const folder = "machine-work"
	dev, ino, err := plat.ID(dir)
	if err != nil {
		return errMoveJournal
	}
	key := [2]uint64{dev, ino}
	if _, failed := moveFailedProfiles.Load(key); failed {
		return errMoveJournal
	}
	// A failed sync after rename leaves an ambiguous commit. Never use that
	// decision to delete or roll back until the profile has been restarted.
	stop := func() error { moveFailedProfiles.Store(key, true); return errMoveJournal }
	profile, err := plat.Root(dir)
	if err != nil {
		return errMoveJournal
	}
	defer profile.Close()
	state := moveState{1, map[string]json.RawMessage{}, map[string]json.RawMessage{}, map[string]json.RawMessage{}, map[string]json.RawMessage{}}
	var before map[string]json.RawMessage
	info, err := profile.Lstat(folder)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return errMoveJournal
	}
	var root *os.Root
	var handle *os.File
	open := func() bool {
		if !info.IsDir() {
			return false
		}
		root, err = profile.OpenRoot(folder)
		if err != nil {
			return false
		}
		handle, err = root.Open(".")
		if err != nil {
			root.Close()
			return false
		}
		now, err := handle.Stat()
		if err != nil || !os.SameFile(info, now) || !plat.PushPrivate(int(handle.Fd()), true) || plat.Sync(int(handle.Fd())) != nil {
			handle.Close()
			root.Close()
			return false
		}
		return true
	}
	if info != nil {
		if !open() {
			return errMoveJournal
		}
		defer root.Close()
		defer handle.Close()
		if file, err := root.Lstat(name); err == nil {
			if !file.Mode().IsRegular() {
				return errMoveJournal
			}
			before, err = relayRead(root, name)
			if err != nil || before["jobs"] == nil || before["participants"] == nil || before["redirects"] == nil ||
				before["version"] == nil || len(before) != 4 && (len(before) != 5 || before["hubRedirects"] == nil) {
				return errMoveJournal
			}
			if json.Unmarshal(moveJSON(before), &state) != nil || !state.valid() {
				return errMoveJournal
			}
		} else if !errors.Is(err, os.ErrNotExist) {
			return errMoveJournal
		}
	}
	prior := moveJSON(state)
	if err := edit(&state); err != nil {
		return err
	}
	next := moveJSON(state)
	if next == nil || !state.valid() {
		return errMoveJournal
	}
	if bytes.Equal(prior, next) {
		return nil
	}
	if root == nil {
		if plat.Mkdirat(dir, folder, 0700) != nil || plat.Sync(dir) != nil {
			return stop()
		}
		info, err = profile.Lstat(folder)
		if err != nil || !open() {
			return errMoveJournal
		}
		defer root.Close()
		defer handle.Close()
	}
	var after map[string]json.RawMessage
	if json.Unmarshal(next, &after) != nil || relayWrite(root, int(handle.Fd()), name, before, after) != nil {
		return stop()
	}
	return nil
}

type moveContext struct {
	Core                                                  moveCore
	Owner, Server, Directory, Identity, Origin, SessionID string
	Dev, Inode                                            uint64
}

type movePeerError struct {
	Status        int
	Code, Message string
}

func (e *movePeerError) Error() string { return e.Code }

func movePlan(ctx moveContext, repo projectRepo) (json.RawMessage, error) {
	var commit [41]C.char
	var branch *C.char
	onRemote := C.move_head(unsafe.Pointer(repo.git.repo), &commit[0], &branch)
	defer C.free(unsafe.Pointer(branch))
	if onRemote < 0 || !utf8.ValidString(C.GoString(branch)) {
		return nil, &movePeerError{409, "checkout_unavailable", "Choose a clean checkout with a commit"}
	}
	var name any
	if branch != nil {
		name = C.GoString(branch)
	}
	return moveJSON(map[string]any{"identity": ctx.Identity, "branch": name, "commit": C.GoString(&commit[0]),
		"onRemote": onRemote == 1, "uncommitted": false, "newFiles": []string{}}), nil
}

type moveEntry struct {
	Validated bool            `json:"validated,omitempty"`
	Checkout  string          `json:"checkoutDigest,omitempty"`
	Session   string          `json:"sessionId"`
	Owner     string          `json:"owner"`
	Phase     string          `json:"phase"`
	Digest    string          `json:"digest,omitempty"`
	Directory string          `json:"directory,omitempty"`
	Rollback  json.RawMessage `json:"checkoutRollback,omitempty"`
}

var moveConflict = &movePeerError{409, "session_moving", "This session is already part of a move"}
var moveInvalid = &movePeerError{400, "invalid_request", "The session move step is invalid"}
var moveUnavailable = &movePeerError{409, "insecure_route", "This computer cannot confirm a durable session import"}
var moveWrongProject = &movePeerError{404, "not_a_project", "Choose a registered checkout of this repository"}

func moveRepo(ctx moveContext) (projectRepo, error) {
	repo, err := openProject(ctx.Directory, ctx.Dev, ctx.Inode)
	if err != nil {
		return projectRepo{}, moveWrongProject
	}
	if ctx.Identity == "" || repo.url != ctx.Origin {
		repo.close()
		return projectRepo{}, moveWrongProject
	}
	return repo, nil
}

func moveParticipant(dir int, ctx moveContext, body json.RawMessage) (json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if ctx.Owner == "" || !jsontext.Value(body).IsValid() || json.Unmarshal(body, &fields) != nil {
		return nil, moveInvalid
	}
	value := func(name string) string {
		var s string
		_ = json.Unmarshal(fields[name], &s)
		return s
	}
	action, session, operation := value("action"), value("sessionId"), value("operation")
	if action == "projects" {
		if value("identity") == "" {
			return nil, moveInvalid
		}
		if value("identity") != ctx.Identity {
			return json.RawMessage("[]"), nil
		}
		repo, err := moveRepo(ctx)
		if err != nil {
			return nil, err
		}
		defer repo.close()
		return moveJSON([]map[string]string{{"identity": ctx.Identity, "name": ctx.Directory, "directory": ctx.Directory}}), nil
	}
	if !moveSessionID.MatchString(session) || action != "plan" && !moveUUID.MatchString(operation) {
		return nil, moveInvalid
	}
	if ctx.Core.managed() && action != "prepare" && action != "plan" {
		return moveLive(dir, ctx, action, session, operation, fields)
	}
	var result json.RawMessage
	err := moveJournal(dir, func(state *moveState) error {
		var entry moveEntry
		for op, record := range state.Participants {
			var other moveEntry
			if json.Unmarshal(record, &other) != nil {
				return errMoveJournal
			}
			if action != "plan" && op == operation {
				if other.Session != session || other.Owner != ctx.Owner {
					return moveConflict
				}
				entry = other
			} else if other.Phase != "released" && other.Phase != "deleted" &&
				(other.Session == session || action == "prepare" && other.Directory == ctx.Directory) {
				return moveConflict
			}
		}
		switch action {
		case "release-source", "discard-target":
			// A cancellation can arrive before its prepare. Persist it so a
			// delayed step cannot resurrect an already settled operation.
			phase := "released"
			if action == "discard-target" {
				phase = "discarded"
			}
			if entry.Phase != "" && entry.Phase != phase &&
				!(action == "discard-target" && entry.Phase == "checkout-ready" && entry.Rollback == nil) {
				return moveConflict
			}
			state.Participants[operation] = moveJSON(moveEntry{Session: session, Owner: ctx.Owner, Phase: phase})
			result = moveJSON(map[string]bool{"ok": true})
			return nil
		case "plan", "prepare":
			if state.Redirects[session] != nil {
				return moveConflict
			}
		case "capture", "stage", "validate", "publish-target", "delete-source":
			return moveUnavailable
		default:
			return moveInvalid
		}
		if action == "plan" && ctx.SessionID != session {
			return &movePeerError{409, "move_needs_managed_opencode", "Session moves need an idle session managed by OpenChamber"}
		}
		repo, err := moveRepo(ctx)
		if err != nil {
			return err
		}
		defer repo.close()
		if action == "plan" {
			result, err = movePlan(ctx, repo)
			return err
		}
		plain, err := moveOpen(dir, ctx.Server, "session-move-v2:prepare:"+operation, value("sealed"))
		if err != nil {
			return moveInvalid
		}
		defer clear(plain)
		var data struct {
			Identity string `json:"identity"`
			Checkout struct {
				Directory string            `json:"directory"`
				Commit    string            `json:"commit"`
				Branch    *string           `json:"branch"`
				Patch     *string           `json:"patch"`
				Untracked []json.RawMessage `json:"untracked"`
			} `json:"checkout"`
		}
		if json.Unmarshal(plain, &data) != nil || data.Identity != ctx.Identity || data.Checkout.Directory != ctx.Directory {
			return moveWrongProject
		}
		digest := moveDigest(plain)
		if entry.Phase != "" && (entry.Phase != "checkout-ready" || entry.Rollback != nil ||
			entry.Digest != digest || entry.Directory != ctx.Directory) {
			return moveConflict
		}
		// An existing exact match needs no checkout mutation or undo.
		plan, err := movePlan(ctx, repo)
		var head map[string]json.RawMessage
		if err != nil || json.Unmarshal(plan, &head) != nil || data.Checkout.Patch != nil ||
			data.Checkout.Untracked == nil || len(data.Checkout.Untracked) != 0 ||
			!bytes.Equal(head["commit"], moveJSON(data.Checkout.Commit)) || !bytes.Equal(head["branch"], moveJSON(data.Checkout.Branch)) {
			return moveWrongProject
		}
		if ctx.Core.managed() && entry.Phase == "" {
			if moveFence(dir, session) != nil {
				return moveConflict
			}
			_, status, err := ctx.coreCall("GET", "/api/session/"+session, nil)
			if err != nil || status != 404 {
				return moveConflict
			}
		}
		state.Participants[operation] = moveJSON(moveEntry{Session: session, Owner: ctx.Owner, Phase: "checkout-ready", Digest: digest, Directory: ctx.Directory, Checkout: moveCheckoutDigest(ctx, plan)})
		result = moveJSON(map[string]string{"directory": ctx.Directory})
		return nil
	})
	return result, err
}

func movePeer(dir int, in relayFrame) ([]byte, error) {
	var frame struct {
		moveContext
		Wire string
	}
	if !jsontext.Value(in.Body).IsValid() || json.Unmarshal(in.Body, &frame) != nil {
		return nil, badPush
	}
	ctx := frame.moveContext
	ctx.Server, ctx.Directory = in.ServerID, in.Path
	body, err := moveVerify(ctx.Owner, ctx.Server, "request", json.RawMessage(frame.Wire))
	if err != nil || ctx.Owner == ctx.Server {
		return nil, badPush
	}
	if in.Op == "move-peer-check" {
		var fields map[string]json.RawMessage
		if json.Unmarshal(body, &fields) != nil {
			return nil, badPush
		}
		return moveJSON(map[string]json.RawMessage{"action": fields["action"], "sessionId": fields["sessionId"]}), nil
	}
	if in.Op != "move-peer-answer" {
		return nil, badPush
	}
	if _, _, err := projectKeys(dir, ctx.Server); err != nil {
		return nil, badPush
	}
	reply, err := moveParticipant(dir, ctx, body)
	if err != nil {
		var problem *movePeerError
		if !errors.As(err, &problem) {
			problem = &movePeerError{503, "move_journal_unavailable", "Could not confirm the session move journal"}
		}
		return moveJSON(map[string]any{"status": problem.Status, "body": map[string]string{"code": problem.Code, "error": problem.Message}}), nil
	}
	signed, err := moveSign(dir, ctx.Server, ctx.Owner, moveDigest(body), reply)
	if err != nil {
		return nil, err
	}
	return moveJSON(map[string]any{"status": 200, "body": signed}), nil
}
