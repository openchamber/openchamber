package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"ocplace/plat"
)

// The Linux Place has a fixed CLI search path. Never look in the project
// directory or accept a program, profile or arguments from the request.
const colimaCLI = "/usr/bin/colima"
const startColima = "start_colima"

type dockerJob struct {
	Action  string         `json:"action"`
	Running bool           `json:"running"`
	Failure *dockerFailure `json:"failure"`
}
type dockerFailure struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Output  string `json:"output"`
}

// One local Docker owner in this process. A switch-off detaches the old
// job; late completion cannot clear the new owner's job.
var dockerJobs struct {
	sync.Mutex
	current *dockerJob
}

func currentDockerJob() *dockerJob {
	dockerJobs.Lock()
	defer dockerJobs.Unlock()
	return dockerJobs.current
}

func forgetDockerJob() {
	dockerJobs.Lock()
	defer dockerJobs.Unlock()
	dockerJobs.current = nil
}

func colimaPresent() bool {
	info, err := os.Lstat(colimaCLI)
	return err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0022 == 0 && plat.Executable(colimaCLI)
}

func dockerCommand(program string, args []string, timeout time.Duration) (string, string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := plat.Command(ctx, program, args...)
	plat.DockerEnv(cmd)
	if program == colimaCLI {
		home, err := os.UserHomeDir()
		if err != nil || !strings.HasPrefix(home, "/") || home == "/" {
			return "", "", placeDenied
		}
		cmd.Env = []string{"PATH=/usr/bin:/bin", "LANG=C", "HOME=" + home, "NONINTERACTIVE=1", "HOMEBREW_NO_ENV_HINTS=1"}
	}
	cmd.WaitDelay = time.Second
	out := &setupWindow{limit: 256 << 10, tail: program == colimaCLI}
	stderr := &setupWindow{limit: 256 << 10, tail: true}
	cmd.Stdout, cmd.Stderr = out, stderr
	err := cmd.Run()
	if ctx.Err() != nil {
		err = ctx.Err()
	}
	return string(out.data), string(stderr.data), err
}

func dockerProbe(command, format string) (string, string, error) {
	return dockerCommand(placeCLI, []string{"--host", placeDaemon, command, "--format", format}, 10*time.Second)
}

type dockerDescription = map[string]any

func dockerMemory() any {
	raw, _, err := dockerProbe("info", "[{{json .MemTotal}},{{json .Name}},{{json .OperatingSystem}}]")
	var fields []any
	if err != nil || json.Unmarshal([]byte(raw), &fields) != nil || len(fields) < 3 {
		return nil
	}
	n, _ := fields[0].(float64)
	if n <= 0 {
		return nil
	}
	name, _ := fields[1].(string)
	engine := "other"
	if regexp.MustCompile(`^colima(-[A-Za-z0-9._-]+)?$`).MatchString(name) {
		engine = "colima"
	} else if fields[2] == "Docker Desktop" {
		engine = "docker_desktop"
	}
	return dockerDescription{"bytes": n, "engine": engine, "low": n < 4.5*1024*1024*1024}
}

func dockerCheck() dockerDescription {
	return checkEngine("")
}

// Validate the argv destination again at the process boundary. Docker uses
// the system ssh client and its host key checks. Never install a key or
// supply ssh options, credentials or a user-controlled PATH here.
var machineSyntax = regexp.MustCompile(`^([A-Za-z0-9][A-Za-z0-9._-]{0,63}@)?[A-Za-z0-9][A-Za-z0-9._-]{0,252}(:[1-9][0-9]{0,4})?$`)

func admittedMachine(machine string) bool {
	return machine == "" || len(machine) <= 320 && machineSyntax.MatchString(machine)
}

func (h *placeHandle) describeMachine(c placeCall) (any, error) {
	if !admittedMachine(c.Reply) {
		return nil, placeDenied
	}
	var remote dockerDescription
	if c.Reply != "" {
		remote = checkEngine(c.Reply)
		delete(remote, "remedy")
		remote["id"], remote["machine"] = "docker-ssh", c.Reply
	}
	if c.Op == "resourcesMachine" {
		return dockerDescription{"place": remote}, nil
	}
	local, err := h.localDescription()
	if err != nil {
		return nil, err
	}
	places := []dockerDescription{local}
	if remote != nil {
		remote["setup"] = nil
		places = append(places, remote)
	}
	return dockerDescription{"places": places}, nil
}

func checkEngine(machine string) dockerDescription {
	probe := dockerProbe
	if machine != "" {
		probe = func(command, format string) (string, string, error) {
			return dockerCommand(placeCLI, []string{"--host", "ssh://" + machine, command, "--format", format}, 10*time.Second)
		}
	}
	refuse := func(code, message string, remedy any) dockerDescription {
		return dockerDescription{"available": false, "code": code, "message": message, "remedy": remedy}
	}
	down := func(message string) dockerDescription {
		remedy := "linux_start"
		if colimaPresent() {
			remedy = startColima
		}
		return refuse("docker_daemon_unreachable", message, remedy)
	}
	version, verMessage, verErr := probe("version", "{{json .}}")
	if errors.Is(verErr, os.ErrNotExist) {
		return refuse("docker_cli_missing", "The docker command was not found. Install Docker Desktop, Colima or Docker Engine, then try again.", "linux_install")
	}
	info, infoMessage, infoErr := probe("info", "{{json .SecurityOptions}}")
	for _, err := range []error{verErr, infoErr} {
		if err == nil {
			continue
		}
		if errors.Is(err, context.DeadlineExceeded) {
			if machine != "" {
				return refuse("place_unreachable", machine+" did not answer. Check that it is on and reachable over SSH.", nil)
			}
			return down("Docker did not answer in time. Restart Docker Desktop or Colima, then try again.")
		}
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() < 0 {
			return refuse("docker_cli_unusable", "The docker command could not be started.", nil)
		}
	}
	var response struct {
		Server *struct{ Version, Os, Arch string }
	}
	var options []string
	if verErr != nil || infoErr != nil || json.Unmarshal([]byte(version), &response) != nil || response.Server == nil || json.Unmarshal([]byte(info), &options) != nil {
		if machine != "" {
			said := strings.ToLower(verMessage + "\n" + infoMessage)
			if strings.Contains(said, "cannot connect to the docker daemon") || strings.Contains(said, "is the docker daemon running") {
				return refuse("docker_daemon_unreachable", "Docker is not running on "+machine+". Start it there, then try again.", nil)
			}
			if strings.Contains(said, "docker: command not found") || strings.Contains(said, "docker: not found") || strings.Contains(said, "no such file or directory") {
				return refuse("docker_cli_missing", "Docker is not installed on "+machine+". Install Docker Engine there, then try again.", nil)
			}
			return refuse("place_unreachable", "Could not reach "+machine+" over SSH. Check the connection, then try again.", nil)
		}
		if strings.Contains(strings.ToLower(verMessage+"\n"+infoMessage), "permission denied while trying to connect to the docker daemon") {
			return refuse("docker_permission_denied", "Docker is running, but this user may not use it. Add the user to the docker group, sign in again, then try again.", "permission")
		}
		return down("Docker is installed but not running. Start Docker Desktop or Colima, then try again.")
	}
	for _, option := range options {
		if option == "name=seccomp,profile=builtin" || option == "name=seccomp,profile=default" {
			server := response.Server
			return dockerDescription{"available": true, "version": server.Version, "os": server.Os, "arch": server.Arch, "hostIsolation": regexp.MustCompile(`^([3-9][0-9]|2[89]|[1-9][0-9]{2,})\.`).MatchString(server.Version), "remedy": nil}
		}
	}
	return refuse("docker_seccomp_missing", "This Docker engine runs containers without its builtin seccomp profile. Turn seccomp back on in the Docker daemon settings, then try again.", nil)
}

func (h *placeHandle) dockerDescribe() (any, error) {
	return h.describeMachine(placeCall{Op: "dockerDescribe"})
}

func (h *placeHandle) localDescription() (dockerDescription, error) {
	checked := dockerCheck()
	setup := dockerDescription{"remedy": checked["remedy"], "memory": nil}
	delete(checked, "remedy")
	if checked["available"] == true {
		// Keep the Place's additional engine, image and tools checks.
		if _, err := h.invoke("available"); err != nil {
			return nil, err
		}
		setup["memory"] = dockerMemory()
	}
	setup["job"] = currentDockerJob()
	checked["id"] = "docker"
	checked["machine"] = nil
	checked["setup"] = setup
	return checked, nil
}

func runColima(args []string, timeout time.Duration) (string, *dockerFailure) {
	if !colimaPresent() {
		return "", &dockerFailure{"docker_setup_failed", "colima was not found", ""}
	}
	stdout, stderr, err := dockerCommand(colimaCLI, args, timeout)
	if err == nil {
		return stdout, nil
	}
	text := utf16.Encode([]rune(stdout + "\n" + stderr))
	output := strings.TrimSpace(string(utf16.Decode(text[max(0, len(text)-4000):])))
	code, message := "docker_setup_failed", "Could not start Colima."
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		message = fmt.Sprintf("colima %s exited with code %d", strings.Join(args, " "), exit.ExitCode())
	} else if errors.Is(err, context.DeadlineExceeded) {
		code, message = "command_timeout", "Colima did not answer in time."
	}
	return "", &dockerFailure{code, message, output}
}

func colimaStart() *dockerFailure {
	list, failure := runColima([]string{"list", "--json"}, 10*time.Second)
	if failure != nil {
		return failure
	}
	profile := ""
	for _, line := range strings.Split(list, "\n") {
		var item map[string]any
		if json.Unmarshal([]byte(line), &item) != nil {
			continue
		}
		name, _ := item["name"].(string)
		if name == "" {
			continue
		}
		if profile == "" || name == "default" {
			profile = name
		}
	}
	args := []string{"start", "--memory", "6"}
	if profile != "" {
		if !regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`).MatchString(profile) {
			return &dockerFailure{"docker_setup_failed", "Invalid Colima profile.", ""}
		}
		args = []string{"start", profile}
	}
	_, failure = runColima(args, 15*time.Minute)
	return failure
}

func (h *placeHandle) dockerOffer() dockerDescription {
	job := currentDockerJob()
	var offered any
	if job == nil || !job.Running {
		offered = dockerCheck()["remedy"]
	}
	h.colimaOffered = offered == startColima
	return dockerDescription{"job": job, "offered": offered}
}

func (h *placeHandle) dockerStart(action string) any {
	// Blood keeps the Place lease from the fresh probe to this call. Recheck
	// the executable and the job under the owner lock before accepting.
	dockerJobs.Lock()
	defer dockerJobs.Unlock()
	if dockerJobs.current != nil && dockerJobs.current.Running {
		return dockerDescription{"code": "docker_setup_running"}
	}
	if action != startColima || !h.colimaOffered || !colimaPresent() {
		return dockerDescription{"code": "docker_setup_not_offered"}
	}
	h.colimaOffered = false
	job := &dockerJob{Action: startColima, Running: true}
	dockerJobs.current = job
	go func() {
		failure := colimaStart()
		dockerJobs.Lock()
		defer dockerJobs.Unlock()
		if dockerJobs.current != job {
			return
		}
		dockerJobs.current = nil
		if failure != nil {
			dockerJobs.current = &dockerJob{Action: startColima, Failure: failure}
		}
	}()
	return job
}
