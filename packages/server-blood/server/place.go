// Docker CLI and profile I/O for the Blood Place. No shell, Docker
// contexts, inherited credentials or HTTP-selected command. Only the
// explicit image action may pull the fixed base digest.
package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"ocplace/plat"
)

const placeCLI = plat.Docker
const placeDaemon = plat.Daemon

var placeBusy sync.Mutex
var placeSeq uint64
var placeLease *placeHandle
var placeHex = regexp.MustCompile(`^[0-9a-f]{64}$`)
var placeRef = regexp.MustCompile(`^[0-9a-f]{16}$`)
var placeDenied = errors.New("place unavailable")

type placeBinding struct {
	Domains                                                      []string      `json:",omitempty"`
	Windows                                                      []placeWindow `json:",omitempty"`
	UserTitle, AgentTitle                                        string        `json:",omitempty"`
	ID, Owner, Tools, Project, Name, Created, Space, Gate, State string
	Start, Workspace, RepoPin                                    string `json:",omitempty"`
}
type placeHandle struct {
	generation    string
	colimaOffered bool
	bridge        bool
	placeBinding
	profile, directory string
	transfer           *placeTransfer
	dir, lock          *os.File
	commands           map[string][]string
	input              map[string]string
}
type placeCall struct {
	Index                       uint64
	Op, Path, ID, Name, Project string
	Mode, Branch, Reply, Pin    string
	Dev, Inode, Serial          uint64
}

func (h *placeHandle) close() {
	if h.transfer != nil {
		h.transfer.cancel()
		<-h.transfer.done
	}
	if h.lock != nil {
		h.lock.Close()
	}
	h.dir.Close()
	placeLease = nil
}
func (h *placeHandle) save(state string) error {
	h.State = state
	data, err := json.Marshal(h.placeBinding)
	if len(data) > placeRecordLimit {
		return placeDenied
	}
	if err != nil {
		return err
	}
	d := int(h.dir.Fd())
	fd, err := plat.Openat(d, ".place-next", syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|plat.Safe, 0600)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), "place")
	defer f.Close()
	defer plat.Unlinkat(d, ".place-next")
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = plat.Renameat(d, ".place-next", d, "place.json"); err != nil {
		return err
	}
	return plat.Sync(int(h.dir.Fd()))
}

func beginPlace(c placeCall) (any, error) {
	if placeLease != nil || !filepath.IsAbs(c.Path) {
		return nil, placeDenied
	}
	d, err := plat.OpenDir(c.Path)
	if err != nil {
		return nil, err
	}
	dir := os.NewFile(uintptr(d), "profile")
	defer func() {
		if placeLease == nil {
			dir.Close()
		}
	}()
	if !plat.CheckDir(d, c.Dev, c.Inode) || !plat.Private(d, true) {
		return nil, placeDenied
	}
	lock, err := plat.Lock(d)
	if err != nil {
		return nil, placeDenied
	}
	defer func() {
		if placeLease == nil {
			lock.Close()
		}
	}()
	h := &placeHandle{dir: dir, lock: lock, bridge: c.Op == "bridge"}
	fd, err := plat.Openat(d, "place.json", syscall.O_RDONLY|plat.Safe, 0)
	if err == nil {
		f := os.NewFile(uintptr(fd), "place")
		defer f.Close()
		if st, e := f.Stat(); e != nil || !plat.Private(fd, false) || st.Size() > 128*1024 {
			return nil, placeDenied
		}
		data, e := io.ReadAll(io.LimitReader(f, placeRecordLimit+1))
		if e != nil || json.Unmarshal(data, &h.placeBinding) != nil {
			return nil, placeDenied
		}
		encoded, _ := json.Marshal(h.placeBinding)
		if len(data) > placeRecordLimit || !h.validPolicy() || !bytes.Equal(encoded, data) || !regexp.MustCompile(`^[a-f0-9]{12}$`).MatchString(h.ID) || !placeRef.MatchString(h.Project) ||
			!placeHex.MatchString(h.Space) || !placeHex.MatchString(h.Gate) || h.Space == h.Gate {
			return nil, placeDenied
		}
	} else if !errors.Is(err, syscall.ENOENT) {
		return nil, err
	}
	owner, key := os.Getenv("OPENCHAMBER_SPACE_OWNER"), os.Getenv("OPENCHAMBER_SPACE_TOOLS")
	project := os.Getenv("OPENCHAMBER_SPACE_PROJECT")
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(project)))[:16]
	if !regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`).MatchString(owner) || !placeRef.MatchString(key) || !filepath.IsAbs(project) ||
		(h.ID != "" && (owner != h.Owner || key != h.Tools || digest != h.Project)) {
		return nil, placeDenied
	}
	if c.Op == "create" {
		if h.ID != "" || c.Project != project || strings.TrimSpace(c.Name) == "" || len(c.Name) > 100 || strings.ContainsAny(c.Name, "\x00\r\n\u0085\u2028\u2029") {
			return nil, placeDenied
		}
		var b [6]byte
		if _, err = rand.Read(b[:]); err != nil {
			return nil, err
		}
		h.placeBinding = placeBinding{ID: hex.EncodeToString(b[:]), Owner: owner, Tools: key, Project: digest, Name: c.Name, Created: time.Now().UTC().Format(time.RFC3339Nano), State: "creating"}
	} else if c.ID != "" && c.ID != h.ID {
		return nil, placeDenied
	}
	h.Owner, h.Tools = owner, key
	var v struct {
		Commands map[string][]string
		Input    map[string]string
	}
	if json.Unmarshal([]byte(placeVectors), &v) != nil {
		return nil, placeDenied
	}
	sub := strings.NewReplacer("a0a0a0a0a0a0", h.ID, "b1b1b1b1b1b1b1b1", h.Tools, "PLACE_OWNER", h.Owner, "PLACE_NAME", h.Name, "c2c2c2c2c2c2c2c2", h.Project, "2026-01-02T03:04:05.000Z", h.Created)
	for _, args := range v.Commands {
		for i, s := range args {
			args[i] = sub.Replace(s)
		}
	}
	h.commands, h.input = v.Commands, v.Input
	h.profile, h.directory = c.Path, project
	if c.Op == "create" {
		h.Workspace = placeWorkspace(h.ID, project)
		h.RepoPin = c.Pin
	}
	if h.ID != "" && (h.Workspace != placeWorkspace(h.ID, project) || h.RepoPin == "" || h.RepoPin != c.Pin) {
		return nil, placeDenied
	}
	placeSeq++
	placeLease = h
	return map[string]any{"serial": placeSeq, "id": h.ID, "owner": h.Owner, "state": h.State, "name": h.Name, "userTitle": h.UserTitle, "agentTitle": h.AgentTitle, "project": project, "workspace": h.Workspace, "start": h.Start, "windowCount": len(h.Windows)}, nil
}

type placeOutput struct{ bytes.Buffer }

func (b *placeOutput) Write(p []byte) (int, error) {
	if len(p)+b.Len() > 512*1024 {
		return 0, placeDenied
	}
	return b.Buffer.Write(p)
}
func (h *placeHandle) run(args []string, input string) (string, string, error) {
	timeout := 30 * time.Second
	if args[0] == "pull" {
		if len(args) != 2 || args[1] != placeImage {
			return "", "", placeDenied
		}
		timeout = 20 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	if args[0] == "create" || args[0] == "run" {
		args = append([]string{args[0], "--pull=never"}, args[1:]...)
	}
	cmd := plat.Command(ctx, placeCLI, append([]string{"--host", placeDaemon}, args...)...)
	plat.DockerEnv(cmd)
	cmd.WaitDelay = time.Second
	cmd.Stdin = strings.NewReader(input)
	var out, stderr placeOutput
	cmd.Stdout, cmd.Stderr = &out, &stderr
	err := cmd.Run()
	return out.String(), strings.TrimSpace(stderr.String()), err
}
func (h *placeHandle) name(role string) string { return "openchamber-space-" + h.ID + "-" + role }
func (h *placeHandle) tools() string           { return "openchamber-tools-" + h.Owner + "-" + h.Tools }
func (h *placeHandle) inspect(kind, name string) (json.RawMessage, error) {
	args := []string{kind, "inspect", name}
	missing := "Error response from daemon: network " + name + " not found"
	if kind == "container" {
		args = []string{"inspect", "--type", "container", name}
		missing = "Error response from daemon: No such container: " + name
	}
	if kind == "volume" {
		missing = "Error response from daemon: get " + name + ": no such volume"
	}
	s, msg, e := h.run(args, "")
	if e != nil {
		var exit *exec.ExitError
		if errors.As(e, &exit) && exit.ExitCode() == 1 && msg == missing && strings.TrimSpace(s) == "[]" {
			return nil, nil
		}
		return nil, e
	}
	var rows []json.RawMessage
	if json.Unmarshal([]byte(s), &rows) != nil || len(rows) != 1 {
		return nil, placeDenied
	}
	return rows[0], nil
}
func (h *placeHandle) owns(raw json.RawMessage, role string) bool {
	var v struct {
		Name, Driver string
		Options      map[string]string
		Labels       map[string]string
	}
	if json.Unmarshal(raw, &v) != nil || v.Name != h.name(role) {
		return false
	}
	if strings.HasPrefix(role, "volume-") {
		if v.Driver != "local" || len(v.Options) != 0 {
			return false
		}
		role = "volume"
	}
	return v.Labels["openchamber.space"] == "true" && v.Labels["openchamber.space.id"] == h.ID && v.Labels["openchamber.space.role"] == role &&
		v.Labels["openchamber.space.owner"] == h.Owner && v.Labels["openchamber.space.project"] == h.Project
}
func (h *placeHandle) checkTools() error {
	raw, err := h.inspect("volume", h.tools())
	var v struct {
		Name, Driver    string
		Options, Labels map[string]string
	}
	if err != nil || json.Unmarshal(raw, &v) != nil || v.Name != h.tools() || v.Driver != "local" || len(v.Options) != 0 ||
		v.Labels["openchamber.space"] != "true" || v.Labels["openchamber.space.owner"] != h.Owner || v.Labels["openchamber.space.role"] != "tools" || v.Labels["openchamber.space.tools.key"] != h.Tools {
		return placeDenied
	}
	s, _, err := h.run(h.commands["marker"], "")
	if err != nil || strings.TrimSpace(s) != h.Tools {
		return placeDenied
	}
	return nil
}
func (h *placeHandle) container(role, id string) (json.RawMessage, error) {
	raw, e := h.inspect("container", id)
	var v struct {
		Id, Name string
		Config   struct {
			Image  string
			Cmd    []string
			Labels map[string]string
		}
	}
	if e != nil || json.Unmarshal(raw, &v) != nil || v.Id != id || v.Name != "/"+h.name(role) || v.Config.Image != placeImage ||
		v.Config.Labels["openchamber.space.project"] != h.Project || v.Config.Labels["openchamber.space.owner"] != h.Owner ||
		v.Config.Labels["openchamber.space.role"] != role || v.Config.Labels["openchamber.space.id"] != h.ID {
		return nil, placeDenied
	}
	args := h.commands["space"]
	if role == "gatekeeper" {
		args = h.commands["gate"]
	}
	for i, arg := range args {
		if arg == placeImage {
			expected, _ := json.Marshal(args[i+1:])
			actual, _ := json.Marshal(v.Config.Cmd)
			if bytes.Equal(expected, actual) {
				return raw, nil
			}
		}
	}
	return nil, placeDenied
}
func (h *placeHandle) inspectPair() (any, error) {
	c, e := h.container("space", h.Space)
	if e != nil {
		return nil, e
	}
	g, e := h.container("gatekeeper", h.Gate)
	if e != nil {
		return nil, e
	}
	data := map[string]any{"container": c, "gate": g, "argv": []string{placeCLI, "--host", placeDaemon, "exec", "--interactive", "--user", "1000:1000", h.Space}}
	for _, role := range []string{"network", "outer-network", "volume-work", "volume-home"} {
		kind := "network"
		if strings.HasPrefix(role, "volume") {
			kind = "volume"
		}
		raw, e := h.inspect(kind, h.name(role))
		if e != nil || !h.owns(raw, role) {
			return nil, placeDenied
		}
		data[role] = raw
	}
	t, e := h.inspect("volume", h.tools())
	if e != nil {
		return nil, e
	}
	data["tools"] = t
	var mounts struct {
		Mounts []struct {
			Name, Destination string
			RW                bool
		}
	}
	if json.Unmarshal(c, &mounts) != nil || len(mounts.Mounts) != 3 {
		return nil, placeDenied
	}
	want := map[string]string{"/home/space": h.name("volume-home"), "/spaces/" + h.ID: h.name("volume-work"), "/opt/openchamber-tools": h.tools()}
	for _, m := range mounts.Mounts {
		name, ok := want[m.Destination]
		if !ok || name != m.Name || m.RW != (m.Name != h.tools()) {
			return nil, placeDenied
		}
		delete(want, m.Destination)
	}
	return data, nil
}

var placeResources = []string{"space", "gatekeeper", "setup", "volume-work", "volume-home", "outer-network", "network"}

func resourceKind(role string) string {
	if strings.HasPrefix(role, "volume") {
		return "volume"
	}
	if strings.HasSuffix(role, "network") {
		return "network"
	}
	return "container"
}
func (h *placeHandle) remove() error {
	for _, role := range placeResources {
		kind, name := resourceKind(role), h.name(role)
		raw, e := h.inspect(kind, name)
		if e != nil {
			return e
		}
		if raw == nil {
			continue
		}
		args := []string{kind, "rm", name}
		if kind == "container" {
			id := h.Space
			if role == "gatekeeper" {
				id = h.Gate
			}
			if role == "setup" || !placeHex.MatchString(id) {
				return placeDenied
			}
			if _, e = h.container(role, id); e != nil {
				return e
			}
			args = []string{"rm", "--force", id}
		} else if !h.owns(raw, role) {
			return placeDenied
		}
		if _, _, e = h.run(args, ""); e != nil {
			return e
		}
	}
	if h.State == "creating" {
		return nil
	}
	if err := setupRemove(h); err != nil {
		return err
	}
	if err := plat.Unlinkat(int(h.dir.Fd()), "place.json"); err != nil {
		return err
	}
	return plat.Sync(int(h.dir.Fd()))
}
func (h *placeHandle) provision() error {
	for _, role := range placeResources {
		raw, e := h.inspect(resourceKind(role), h.name(role))
		if e != nil || raw != nil {
			return placeDenied
		}
	}
	if _, _, e := h.run([]string{"image", "inspect", placeImage}, ""); e != nil {
		return e
	}
	if e := h.checkTools(); e != nil {
		return e
	}
	done := false
	defer func() {
		if !done {
			_ = h.remove()
		}
	}()
	for _, op := range []string{"inner", "outer", "work", "home", "setup", "gate", "space"} {
		if op == "setup" {
			for _, role := range []string{"volume-work", "volume-home"} {
				v, e := h.inspect("volume", h.name(role))
				if e != nil || !h.owns(v, role) {
					return placeDenied
				}
			}
		}
		out, _, e := h.run(h.commands[op], "")
		if e != nil {
			return e
		}
		if op == "gate" {
			h.Gate = strings.TrimSpace(out)
			if !placeHex.MatchString(h.Gate) {
				return placeDenied
			}
			if _, _, e = h.run([]string{"network", "connect", h.name("outer-network"), h.name("gatekeeper")}, ""); e != nil {
				return e
			}
		}
		if op == "space" {
			h.Space = strings.TrimSpace(out)
			if !placeHex.MatchString(h.Space) {
				return placeDenied
			}
		}
	}
	if err := h.save("pending"); err != nil {
		return err
	}
	done = true
	return nil
}
func (h *placeHandle) inside(op string) error {
	target := h.Space
	args := append([]string{}, h.commands[op]...)
	stdin := h.input[op]
	switch op {
	case "program", "gateHealth", "network":
		target = h.Gate
		if op == "program" {
			raw, e := h.container("gatekeeper", target)
			var g struct {
				NetworkSettings struct {
					Networks map[string]struct{ IPAddress string }
				}
			}
			if e != nil || json.Unmarshal(raw, &g) != nil {
				return placeDenied
			}
			ip := g.NetworkSettings.Networks[h.name("network")].IPAddress
			if net.ParseIP(ip).To4() == nil {
				return placeDenied
			}
			args[len(args)-1] = ip
		}
	}
	argv := append([]string{"exec", "--interactive", "--user", "1000:1000", target}, args...)
	deadline := time.Now().Add(120 * time.Second)
	for {
		out, _, e := h.run(argv, stdin)
		if op != "health" && op != "gateHealth" && op != "network" {
			return e
		}
		headers, body, ok := strings.Cut(out, "\r\n\r\n")
		if e == nil && ok && len(headers) <= 65536 && strings.Count(headers, "\r\n") <= 200 && len(body) <= 65536 && strings.HasPrefix(headers, "HTTP/1.1 200 ") {
			if op != "health" {
				return nil
			}
			var ready struct{ IsOpenCodeReady bool }
			if json.Unmarshal([]byte(body), &ready) == nil && ready.IsOpenCodeReady {
				return nil
			}
		}
		if op == "network" || time.Now().After(deadline) {
			return placeDenied
		}
		time.Sleep(500 * time.Millisecond)
	}
}

// The server reads its password once, at exec. Only the stopped space's
// verified home is mounted here. Neither argv nor the binding holds the key.
// The web server persists its own independent session signing key. Retire
// that key before exec as well, or prior cookies survive password rotation.
func (h *placeHandle) rotate() error {
	h.generation = ""
	if h.State != "pending" || !placeHex.MatchString(h.Space) {
		return placeDenied
	}
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return err
	}
	next := base64.RawURLEncoding.EncodeToString(b[:])
	const write = `set -eu
umask 077
d=/home/space/.openchamber-space
test ! -L "$d"
mkdir -p "$d"
chmod 700 "$d"
tmp=$(mktemp "$d/.token.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
cat > "$tmp"
test "$(wc -c < "$tmp")" -eq 43
test ! -L /home/space/.config
test ! -L /home/space/.config/openchamber
rm -f /home/space/.config/openchamber/jwt-secret
mv -fT "$tmp" "$d/token"`
	args := []string{"run", "--rm", "--interactive", "--name", h.name("setup")}
	setup := h.commands["setup"]
	for i := 4; i+1 < len(setup) && setup[i] == "--label"; i += 2 {
		args = append(args, "--label", setup[i+1])
	}
	args = append(args,
		"--user", "1000:1000", "--network", "none", "--cap-drop", "ALL",
		"--security-opt", "no-new-privileges", "--read-only", "--ipc", "private",
		"--cgroupns", "private", "--pids-limit", "32", "--memory", "134217728",
		"--memory-swap", "134217728", "--log-driver", "none",
		"--mount", "type=volume,src="+h.name("volume-home")+",dst=/home/space,volume-nocopy",
		placeImage, "/bin/sh", "-c", write)
	_, _, err := h.run(args, next)
	if err == nil {
		h.generation = next
	}
	return err
}

func (h *placeHandle) authenticate() error {
	expected := h.generation
	h.generation = ""
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	c := spaceCall{ctx: ctx, argv: []string{placeCLI, "--host", placeDaemon, "exec", "--interactive", "--user", "1000:1000", h.Space}}
	if expected == "" || c.token() != expected {
		return placeDenied
	}
	s := spaceSession{lock: make(chan struct{}, 1), token: expected}
	cookie, code := c.login(&s, "")
	if code != "" || s.token != expected || cookie == "" {
		return placeDenied
	}
	req, err := http.NewRequestWithContext(ctx, "GET", "http://"+spaceHost+"/auth/session", nil)
	if err != nil {
		return placeDenied
	}
	req.Header.Set("Cookie", cookie)
	req.Header.Set("Accept-Encoding", "identity")
	res, err := c.roundTrip(req)
	if err != nil {
		return placeDenied
	}
	defer res.Body.Close()
	var status struct{ Authenticated, Disabled bool }
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4097))
	if err != nil || len(raw) > 4096 || res.StatusCode != 200 || json.Unmarshal(raw, &status) != nil ||
		!status.Authenticated || status.Disabled {
		return placeDenied
	}
	return nil
}

func (h *placeHandle) invoke(op string) (any, error) {
	switch op {
	case "resourcesStatus":
		return map[string]any{"job": currentDockerJob()}, nil
	case "dockerDescribe":
		return h.dockerDescribe()
	case "dockerOffer":
		return h.dockerOffer(), nil
	case "resourcesDisk", "resourcesReady", "resourcesClean", "resourcesPull":
		return h.resourceAction(op)
	case "cancel":
		if h.transfer != nil {
			h.transfer.cancel()
			<-h.transfer.done
			h.transfer = nil
		}
	case "available":
		s, _, err := h.run([]string{"version", "--format", "{{.Server.Version}}"}, "")
		if err != nil || !regexp.MustCompile(`^([3-9][0-9]|2[89])\.`).MatchString(strings.TrimSpace(s)) {
			return nil, placeDenied
		}
		if _, _, err = h.run([]string{"image", "inspect", placeImage}, ""); err != nil {
			return nil, err
		}
		h.Owner, h.Tools = os.Getenv("OPENCHAMBER_SPACE_OWNER"), os.Getenv("OPENCHAMBER_SPACE_TOOLS")
		return true, h.checkTools()
	case "close":
		h.close()
	case "inspect":
		return h.inspectPair()
	case "provision":
		return true, h.provision()
	case "marker":
		return true, h.checkTools()
	case "delete":
		return true, h.remove()
	case "pending", "running", "stopped", "deleting":
		return true, h.save(op)
	case "rotate":
		return true, h.rotate()
	case "authenticate":
		return true, h.authenticate()
	case "startGate", "startSpace", "stopGate", "stopSpace":
		if op == "startSpace" && h.generation == "" {
			return nil, placeDenied
		}
		id, cmd := h.Space, "start"
		if strings.HasSuffix(op, "Gate") {
			id = h.Gate
		}
		if strings.HasPrefix(op, "stop") {
			cmd = "stop"
		}
		_, _, e := h.run([]string{cmd, id}, "")
		return true, e
	case "program", "gateHealth", "network", "link", "health":
		return true, h.inside(op)
	default:
		return nil, placeDenied
	}
	return true, nil
}

//export ocspaceio_place
func ocspaceio_place(p *C.char, n C.uint64_t, out *C.char, cap C.uint64_t) C.uint64_t {
	if n > 4194304 {
		return 0
	}
	var c placeCall
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &c) != nil {
		return 0
	}
	if n > 16384 && c.Op != "setupStart" {
		return 0
	}
	var v any
	var e error
	lookup := c.Op == "archives" || c.Op == "archiveGuard"
	if !lookup {
		placeBusy.Lock()
		defer placeBusy.Unlock()
		// The bridge lookup only reads the pair. A person's action waits for
		// it instead of failing as if another action were running.
		for i := 0; c.Serial == 0 && placeLease != nil && placeLease.bridge && i < 1000; i++ {
			placeBusy.Unlock()
			time.Sleep(10 * time.Millisecond)
			placeBusy.Lock()
		}
	}
	if c.Serial == 0 && c.Op == "dockerForget" {
		forgetDockerJob()
		v = true
	} else if lookup {
		v, e = archiveLookup(c)
	} else if c.Serial == 0 && c.Op == "machineOpen" && placeLease != nil {
		v = dockerDescription{"code": "space_busy"}
	} else if c.Serial == 0 {
		v, e = beginPlace(c)
	} else if c.Serial == placeSeq && placeLease != nil {
		if c.Op == "resourcesMachine" || c.Op == "dockerDescribe" && c.Reply != "" {
			v, e = placeLease.describeMachine(c)
		} else if c.Op == "resourcesSetup" {
			v = placeLease.dockerStart(c.Reply)
		} else if c.Op == "saveTitle" || c.Op == "saveAgentTitle" || c.Op == "idleFile" || c.Op == "titleFile" {
			v, e = placeLease.preference(c)
		} else if c.Op == "archive" {
			v, e = placeLease.archive(c)
		} else if strings.HasPrefix(c.Op, "setup") {
			v, e = placeLease.setupAction(c)
		} else if c.Op == "allowDomain" || c.Op == "windowGrant" || c.Op == "readPolicy" || c.Op == "restorePolicy" {
			v, e = placeLease.policyAction(c)
		} else if c.Op == "transfer" || c.Op == "reply" {
			v, e = placeLease.exchange(c)
		} else {
			v, e = placeLease.invoke(c.Op)
		}
	} else {
		return 0
	}
	if e != nil {
		return 0
	}
	data, e := json.Marshal(v)
	if e != nil || len(data) > int(cap) {
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), len(data)), data)
	return C.uint64_t(len(data))
}

// The lease holds the pinned profile lock throughout a change and delivery.
func (h *placeHandle) preference(c placeCall) (bool, error) {
	if h.ID == "" || (h.State != "running" && h.State != "stopped") {
		return false, placeDenied
	}
	if c.Op == "saveTitle" || c.Op == "saveAgentTitle" {
		if len(c.Reply) > 360 {
			return false, placeDenied
		}
		next := h.placeBinding
		if c.Op == "saveTitle" {
			next.UserTitle, next.AgentTitle = c.Reply, ""
		} else if h.UserTitle != "" || c.Reply == "" {
			return false, placeDenied
		} else {
			next.AgentTitle = c.Reply
		}
		data, err := json.Marshal(next)
		if err != nil || len(data) > placeRecordLimit-16 {
			return false, placeDenied
		}
		h.placeBinding = next
		return true, h.save(h.State)
	}
	if h.State != "running" || len(c.Reply) > 1024 || !json.Valid([]byte(c.Reply)) {
		return false, placeDenied
	}
	const dir = "/home/space/.openchamber-space"
	var path string
	switch c.Op {
	case "idleFile":
		path = dir + "/idle-stop.json"
	case "titleFile":
		path = dir + "/user-task-title.json"
	default:
		return false, placeDenied
	}
	script := "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; umask 077; mkdir -p " + dir +
		" && chmod 700 " + dir + " && cat > " + path + ".new && mv " + path + ".new " + path
	_, _, err := h.run([]string{"exec", "--interactive", "--user", "1000:1000", h.Space, "/bin/sh", "-c", script}, c.Reply)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Space kept its previous copy of", c.Op)
	}
	return true, err
}
