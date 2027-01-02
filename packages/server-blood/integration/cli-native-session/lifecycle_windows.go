package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/sys/windows"
)

const usage = `
 OpenChamber - Run coding agents on your own machine

USAGE:
  openchamber [COMMAND] [OPTIONS]

COMMANDS:
  serve          Start the web server (daemon default)
  stop           Stop running instance(s)
  restart        Stop and start the server
  status         Show server status
  schedule       Manage scheduled tasks
  session        Create, inspect, and read OpenChamber sessions
  models         Show default and favorite models
  projects       Show configured projects and IDs
  control        Show OpenChamber control-plane commands
  tunnel         Tunnel lifecycle commands
  startup        Manage launch at system startup
  logs           Tail OpenChamber logs
  connect-url    Generate URL/QR for connecting another client
  update         Check for and install updates

OPTIONS:
  -p, --port              Web server port (default: 3000)
  --host                  Bind address (default: 127.0.0.1)
  --hostname              Alias for --host outside tunnel commands
  --lan                   Bind to 0.0.0.0 for LAN access
  --server <url>          Public/server URL for connect-url links
  --relay                 connect-url: also include the end-to-end-encrypted relay transport
  --ui-password [password] Protect browser UI with a password (generates one when omitted)
  --api-only              Start API routes only, without serving browser UI assets
  --foreground            Run server in foreground (use with systemd/process managers)
  --no-daemon             Alias for --foreground
  -h, --help              Show help
  -v, --version           Show version

ENVIRONMENT:
  OPENCHAMBER_HOST             Bind address (e.g. 0.0.0.0 for all interfaces)
  OPENCHAMBER_LAN_URL          LAN address pairing links offer (e.g. http://192.168.1.20:3000 in Docker)
  OPENCHAMBER_UI_PASSWORD      Alternative to --ui-password flag
  OPENCHAMBER_UI_SESSION_TTL_HOURS        Browser sign-in lifetime in hours (default: 12)
  OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS Sign-in lifetime on a trusted device in days (default: 7)
  OPENCHAMBER_API_ONLY         Set to true/1 to start API routes only
  OPENCHAMBER_DATA_DIR         Override OpenChamber data directory
  OPENCODE_HOST               External OpenCode server base URL, e.g. http://hostname:4096
  OPENCODE_PORT               Port of external OpenCode server to connect to
  OPENCODE_SKIP_START          Skip starting OpenCode, use external server
  OPENCHAMBER_OPENCODE_HOSTNAME  Bind hostname for managed OpenCode server (default: 127.0.0.1)

EXAMPLES:
  openchamber                    # Start in daemon mode on default port 3000 (or free port)
  openchamber --port 8080        # Start on port 8080 (daemon)
  openchamber --lan --port 3002  # Start on LAN at 0.0.0.0:3002
  openchamber serve --foreground # Start in foreground (for systemd Type=simple)
  openchamber connect-url --port 3000 --qr
  openchamber connect-url --server https://openchamber.example.com
  openchamber control           # Show control-plane commands for agents/scripts
  openchamber startup enable     # Start OpenChamber at user login
  openchamber tunnel help        # Show tunnel lifecycle help
  openchamber logs               # Follow logs for latest running instance
`

type options struct {
	command                  string
	action                   string
	port, lines              int
	explicitPort, foreground bool
	json, quiet, plain       bool
	follow, all, supplied    bool
	apiOnly                  bool
	help, version            bool
	password, generated      string
	hostFlag, hostnameFlag   string
	lan                      bool
	removed                  []string
}

type cliMessage struct {
	Level   string `json:"level"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

type serveOutput struct {
	Status     string       `json:"status"`
	Port       int          `json:"port"`
	PID        int          `json:"pid"`
	URL        string       `json:"url"`
	Logs       string       `json:"logs"`
	LaunchMode string       `json:"launchMode"`
	Messages   []cliMessage `json:"messages"`
	Password   string       `json:"password,omitempty"`
}

type statusInstance struct {
	Runtime           string `json:"runtime"`
	Port              int    `json:"port"`
	PID               int    `json:"pid"`
	LaunchMode        string `json:"launchMode"`
	PasswordProtected bool   `json:"passwordProtected"`
	BindHost          string `json:"bindHost"`
}

type statusOutput struct {
	Status       string           `json:"status"`
	State        string           `json:"state"`
	RunningCount int              `json:"runningCount"`
	Instances    []statusInstance `json:"instances"`
}

type stopResult struct {
	Port    int    `json:"port"`
	PID     int    `json:"pid,omitempty"`
	Stopped bool   `json:"stopped"`
	Reason  string `json:"reason,omitempty"`
}

type stopOutput struct {
	Status       string       `json:"status"`
	StoppedCount int          `json:"stoppedCount"`
	Results      []stopResult `json:"results"`
}

type restartResult struct {
	FromPort   int    `json:"fromPort"`
	ToPort     int    `json:"toPort"`
	LaunchMode string `json:"launchMode"`
	OK         bool   `json:"ok"`
}

type restartOutput struct {
	Status         string          `json:"status"`
	RestartedCount int             `json:"restartedCount"`
	Results        []restartResult `json:"results"`
	Password       string          `json:"password,omitempty"`
}

type logsEntry struct {
	Port    int      `json:"port"`
	LogPath string   `json:"logPath"`
	Lines   []string `json:"lines"`
}

type logsOutput struct {
	Status  string      `json:"status"`
	Entries []logsEntry `json:"entries"`
}

type errorBody struct {
	Message string   `json:"message"`
	Details []string `json:"details,omitempty"`
}

type errorOutput struct {
	Status  string       `json:"status"`
	Error   errorBody    `json:"error"`
	Message []cliMessage `json:"messages,omitempty"`
}

type cliExitError struct {
	code    int
	message string
}

func (e *cliExitError) Error() string { return e.message }

func runLifecycle(args []string) bool {
	for _, arg := range args {
		if arg == "session" || surfaceName(arg) {
			return false
		}
	}
	o := &options{lines: 200, follow: true}
	o.json = slices.Contains(args, "--json")
	o.quiet = slices.Contains(args, "--quiet") || slices.Contains(args, "-q")
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "" || arg == "--" {
			continue
		}
		if !strings.HasPrefix(arg, "-") {
			if arg == "help" {
				o.help = true
				continue
			}
			if o.command == "" {
				o.command = arg
			}
			continue
		}
		key, inline, hasInline := arg, "", false
		if strings.HasPrefix(arg, "--") {
			if at := strings.IndexByte(arg, '='); at >= 0 {
				key, inline, hasInline = arg[:at], arg[at+1:], true
			}
		}
		take := func(name string, optional bool) (string, bool) {
			if hasInline && inline != "" {
				return inline, true
			}
			if i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				i++
				return args[i], true
			}
			if optional {
				return "", true
			}
			o.fail(2, "Missing value for "+name+".")
			return "", false
		}
		switch key {
		case "--json":
			o.json = true
		case "--quiet", "-q":
			o.quiet = true
		case "--plain":
			o.plain = true
		case "--foreground", "--no-daemon":
			o.foreground = true
		case "--daemon", "-d":
		case "--api-only":
			o.apiOnly = true
		case "--all":
			o.all = true
		case "--no-follow":
			o.follow = false
		case "--help", "-h":
			o.help = true
		case "--version", "-v":
			o.version = true
		case "--port", "-p":
			var raw string
			var ok bool
			if hasInline && inline != "" {
				raw, ok = inline, true
			} else if i+1 < len(args) {
				next := args[i+1]
				allDigits := len(next) > 1 && next[0] == '-' && strings.Trim(next[1:], "0123456789") == ""
				if !strings.HasPrefix(next, "-") || allDigits {
					i++
					raw, ok = next, true
				}
			}
			if !ok || strings.TrimSpace(raw) == "" {
				o.fail(2, "Missing value for --port.")
			}
			trimmed := strings.TrimSpace(raw)
			if trimmed == "" || strings.TrimLeft(trimmed, "-0123456789") != "" || trimmed == "-" {
				o.fail(2, "Invalid port value: "+raw)
			}
			n, err := strconv.Atoi(trimmed)
			if err != nil || n < 1 || n > 65535 {
				if err == nil {
					o.fail(2, fmt.Sprintf("Invalid port value: %d", n))
				}
				o.fail(2, "Invalid port value: "+raw)
			}
			o.port = n
			o.explicitPort = true
		case "--host":
			value, _ := take("--host", false)
			if strings.TrimSpace(value) == "" {
				o.fail(2, "Missing value for --host.")
			}
			o.hostFlag = strings.TrimSpace(value)
		case "--hostname":
			value, _ := take("--hostname", false)
			if strings.TrimSpace(value) == "" {
				o.fail(2, "Missing value for --hostname.")
			}
			o.hostnameFlag = strings.TrimSpace(value)
		case "--ui-password":
			o.supplied = true
			if hasInline {
				o.password = inline
			} else if i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				i++
				o.password = args[i]
			} else {
				o.password = ""
			}
		case "--lines":
			value, ok := "", false
			if hasInline && inline != "" {
				value, ok = inline, true
			} else if i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				i++
				value, ok = args[i], true
			}
			if ok {
				if n, err := strconv.Atoi(strings.TrimSpace(value)); err == nil && n > 0 {
					o.lines = n
				}
			}
		case "--lan":
			o.lan = true
		case "--relay":
		default:
			if strings.HasPrefix(arg, "--") {
				o.removed = append(o.removed, "Unknown option: "+key)
			} else {
				o.removed = append(o.removed, "Unknown option: -"+strings.TrimPrefix(arg, "-"))
			}
		}
	}
	if o.version {
		o.showVersion()
		return true
	}
	if len(o.removed) > 0 {
		if o.json {
			o.showJSON(errorOutput{Status: "error", Error: errorBody{Message: o.removed[0], Details: o.removed}})
		} else {
			for _, item := range o.removed {
				fmt.Fprintln(os.Stderr, "Error:", item)
			}
		}
		os.Exit(1)
	}
	if o.help {
		fmt.Print(usage)
		return true
	}
	if o.command == "" {
		o.command = "serve"
	}
	if o.command == "start" {
		o.action = "serve"
		o.command = "serve"
	} else {
		switch o.command {
		case "serve", "restart", "stop", "status", "logs":
			o.action = o.command
		default:
			o.unknownCommand(o.command)
		}
	}
	if o.foreground && (o.action != "serve" || o.command != "serve") {
		o.fail(2, "Use --foreground with serve and without --daemon.")
	}
	if o.foreground && o.json {
		o.fail(2, "--json is not supported with --foreground. Use --json with background (daemon) mode instead.")
	}
	if err := o.execute(); err != nil {
		if exit, ok := err.(*cliExitError); ok {
			o.fail(exit.code, exit.message)
		}
		o.fail(1, err.Error())
	}
	return true
}

func (o *options) showJSON(value any) {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	enc.Encode(value)
}

func (o *options) showVersion() {
	var version string
	exe, err := realExecutable()
	if err != nil {
		o.fail(1, "Cannot locate native CLI.")
	}
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(filepath.Dir(exe)), "libexec", "version"))
	if err != nil {
		o.fail(1, "Cannot read installed version.")
	}
	version = strings.TrimSpace(string(raw))
	if o.json {
		o.showJSON(versionResponse(version))
	} else {
		fmt.Println(version)
	}
}

func (o *options) unknownCommand(name string) {
	message := fmt.Sprintf("Unknown command '%s'.", name)
	if suggestion := closestCommand(name); suggestion != "" {
		message = fmt.Sprintf("Unknown command '%s'. Did you mean '%s'?", name, suggestion)
	}
	if o.json {
		o.showJSON(errorOutput{Status: "error", Error: errorBody{Message: message},
			Message: []cliMessage{{Level: "info", Code: "USAGE_HELP", Message: "Use --help to see available commands"}}})
	} else {
		fmt.Fprintln(os.Stderr, "Error:", message)
		fmt.Fprintln(os.Stderr, "Use --help to see available commands")
	}
	os.Exit(2)
}

func (o *options) fail(code int, message string) {
	if o.json {
		o.showJSON(errorOutput{Status: "error", Error: errorBody{Message: message}})
	} else {
		printFailure(message)
	}
	os.Exit(code)
}

type lifecycleFrame struct{ start, guide, end, success, info, warning, failure string }

func newLifecycleFrame() lifecycleFrame {
	f := newFrame()
	return lifecycleFrame{f.start, f.guide, f.end, f.success, f.info, f.warning, f.failure}
}

func humanIntro(title string) {
	f := newLifecycleFrame()
	fmt.Println(f.start + "  " + title)
}

func humanLog(marker, message string) {
	f := newLifecycleFrame()
	frame{guide: f.guide, end: f.end}.log(marker, message)
}

func humanOutro(text string) {
	f := newLifecycleFrame()
	fmt.Printf("%s\n%s  %s\n\n", f.guide, f.end, text)
}

func resolveHost(o *options) string {
	return resolveHostValue(o.hostFlag, o.hostnameFlag, o.lan, os.Getenv("OPENCHAMBER_HOST"))
}

func (o *options) protect(s *launch) error {
	if s.File == "" {
		if file, ok := os.LookupEnv("OPENCHAMBER_UI_PASSWORD_FILE"); ok {
			if strings.TrimSpace(file) == "" {
				return errors.New("Invalid OPENCHAMBER_UI_PASSWORD_FILE.")
			}
			path, err := filepath.Abs(file)
			if err != nil {
				return errors.New("Invalid OPENCHAMBER_UI_PASSWORD_FILE.")
			}
			s.File = path
		}
	}
	switch {
	case s.File != "":
		st, err := os.Stat(s.File)
		if err != nil || !st.Mode().IsRegular() || st.Size() > 65536 {
			return errors.New("Expected a readable UI password file.")
		}
		raw, err := os.ReadFile(s.File)
		if err != nil || !utf8.Valid(raw) || len(raw) > 65536 {
			return errors.New("Invalid UI password file.")
		}
		s.Password = strings.Trim(string(raw), "\ufeff \r\n\t\v\f")
	case o.supplied:
		if strings.TrimSpace(o.password) == "" {
			if o.generated == "" {
				o.generated = rand.Text()[:16]
			}
			s.Password = o.generated
		} else {
			s.Password = o.password
		}
	case s.Password != "":
	default:
		if value, ok := os.LookupEnv("OPENCHAMBER_UI_PASSWORD"); ok && strings.TrimSpace(value) != "" {
			s.Password = value
		} else if value, ok := os.LookupEnv("OPENCHAMBER_LOCAL_UI_PASSWORD"); ok && strings.TrimSpace(value) != "" {
			s.Password = value
		}
	}
	if s.File != "" || o.supplied || s.Password != "" {
		if strings.TrimSpace(s.Password) == "" || strings.ContainsRune(s.Password, 0) || len(s.Password) > 30000 {
			return errors.New("Invalid or blank UI password.")
		}
	}
	return nil
}

var localSettings = []string{"OPENCHAMBER_CHATS_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_SERVER_DIR",
	"OPENCODE_BINARY", "OPENCODE_SKIP_START", "OPENCHAMBER_SKIP_OPENCODE_START", "OPENCODE_HOST", "OPENCODE_HOSTNAME",
	"OPENCODE_PORT", "NODE_BINARY", "OPENCHAMBER_NODE_BINARY",
	"OPENCHAMBER_BUN_BINARY", "OPENCHAMBER_GIT_BINARY", "OPENCHAMBER_WSL_BINARY", "OPENCHAMBER_ACCOUNT_API_URL", "OPENCHAMBER_ACCOUNT_RELAY_URL"}

// Web saves only the relay origin. "invalid" keeps a restart from falling
// back to the default relay.
func savedRelay(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
		return "invalid"
	}
	return "https://" + strings.TrimSuffix(strings.ToLower(u.Host), ":443")
}

func savedOpenCodeHost(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Hostname() == "" {
		return ""
	}
	port := u.Port()
	if port == "" {
		if strings.EqualFold(u.Scheme, "https") {
			port = "443"
		} else {
			port = "80"
		}
	}
	host := u.Hostname()
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	return u.Scheme + "://" + host + ":" + port
}

func (s launch) environment(i installation) []string {
	host := s.Host
	if host == "" {
		host = "127.0.0.1"
	}
	values := map[string]string{
		"OPENCHAMBER_DATA_DIR": s.Profile, "OPENCHAMBER_LOCAL_DIRECTORY": s.Directory,
		"OPENCHAMBER_LOCAL_PERSISTENT": "1", "OPENCHAMBER_LOCAL_CLI_UI": "1", "OPENCHAMBER_LOCAL_DICTATION": "native",
		"OPENCHAMBER_LOCAL_TOKEN": s.Token, "OPENCHAMBER_LOCAL_DIST": filepath.Join(i.root, "dist"),
		"OPENCHAMBER_FOREGROUND_BIND": host, "OPENCHAMBER_HOST": host,
	}
	if s.ApiOnly {
		values["OPENCHAMBER_API_ONLY"] = "true"
	}
	if s.Password != "" {
		values["OPENCHAMBER_LOCAL_UI_PASSWORD"] = s.Password
	}
	if s.Foreground {
		values["OPENCHAMBER_CLI_FOREGROUND"] = "1"
	}
	for _, name := range localSettings {
		if v, ok := s.Settings[name]; ok {
			values[name] = v
		}
	}
	var env []string
	for _, entry := range os.Environ() {
		key, _, _ := strings.Cut(entry, "=")
		key = strings.ToUpper(key)
		if _, ok := values[key]; ok || slices.Contains(localSettings, key) || key == "OPENCHAMBER_UI_PASSWORD" ||
			key == "OPENCHAMBER_UI_PASSWORD_FILE" || key == "OPENCHAMBER_LOCAL_UI_PASSWORD" || key == "OPENCHAMBER_VERSION" ||
			key == "OPENCHAMBER_API_ONLY" || key == "OPENCHAMBER_CLI_FOREGROUND" {
			continue
		}
		env = append(env, entry)
	}
	for k, v := range values {
		env = append(env, k+"="+v)
	}
	return env
}

func (i installation) command(s launch) *exec.Cmd {
	cmd := exec.Command(i.launcher(), "--port", strconv.Itoa(s.Port))
	cmd.Dir = s.Directory
	cmd.Env = s.environment(i)
	return cmd
}

func rotateLog(path string) {
	st, err := os.Stat(path)
	if err != nil || st.Size() < 10*1024*1024 {
		return
	}
	for i := 4; i >= 1; i-- {
		src, dst := fmt.Sprintf("%s.%d", path, i), fmt.Sprintf("%s.%d", path, i+1)
		if _, err := os.Stat(src); err == nil {
			os.Rename(src, dst)
		}
	}
	os.Rename(path, path+".1")
}

func (i installation) prepareLog(port int) (*os.File, error) {
	dir := filepath.Join(i.profile, "logs")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := i.log(port)
	rotateLog(path)
	return os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
}

func (i installation) startDaemon(s launch) (locator, error) {
	host := s.Host
	if host == "" {
		host = "127.0.0.1"
	}
	l := locator{Port: s.Port, Host: host, Protected: s.Password != "" || s.File != "", LaunchMode: "daemon", Created: time.Now().UnixMilli()}
	log, err := i.prepareLog(s.Port)
	if err != nil {
		return l, err
	}
	defer log.Close()
	cmd := i.command(s)
	cmd.Stdout, cmd.Stderr = log, log
	l.Section, err = s.section()
	if err != nil {
		return l, err
	}
	defer windows.CloseHandle(l.Section)
	l.Identity = s.Identity
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW | windows.CREATE_BREAKAWAY_FROM_JOB,
		AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(l.Section)}}
	if err = cmd.Start(); err != nil {
		if !errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return l, err
		}
		cmd = i.command(s)
		cmd.Stdout, cmd.Stderr = log, log
		cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW,
			AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(l.Section)}}
		if err = cmd.Start(); err != nil {
			return l, err
		}
	}
	ok := false
	defer func() {
		if ok {
			cmd.Process.Release()
		} else {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	l.Parent = cmd.Process.Pid
	h, err := windows.OpenProcess(query|windows.PROCESS_DUP_HANDLE, false, uint32(l.Parent))
	if err != nil {
		return l, err
	}
	defer windows.CloseHandle(h)
	l.Started, err = processStart(h)
	if err != nil {
		return l, err
	}
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		if status, _ := windows.WaitForSingleObject(h, 100); status != uint32(windows.WAIT_TIMEOUT) {
			break
		}
		l.PID = tcpOwner(s.Port, 0)
		if l.PID == 0 {
			continue
		}
		l.ChildStarted, err = i.child(l)
		if err != nil {
			return l, err
		}
		if _, err = l.recover(h, s.Profile); err != nil {
			return l, err
		}
		ok = true
		return l, nil
	}
	return l, fmt.Errorf("Local server failed to start. Check %s.", i.log(s.Port))
}

func createKillJob() (windows.Handle, error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return 0, err
	}
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	_, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits)))
	if err != nil {
		windows.CloseHandle(job)
		return 0, err
	}
	return job, nil
}

func (i installation) beginForeground(s launch, logFile *os.File) (*exec.Cmd, locator, error) {
	host := s.Host
	if host == "" {
		host = "127.0.0.1"
	}
	l := locator{Port: s.Port, Host: host, Protected: s.Password != "" || s.File != "", LaunchMode: "foreground", Created: time.Now().UnixMilli()}
	job, _ := createKillJob()
	assigned := false
	if job != 0 {
		if err := windows.AssignProcessToJobObject(job, windows.CurrentProcess()); err == nil {
			assigned = true
		}
	}
	closeJob := func() {
		if job != 0 && !assigned {
			windows.CloseHandle(job)
		}
	}
	cmd := i.command(s)
	if logFile != nil {
		cmd.Stdout, cmd.Stderr = logFile, logFile
	} else {
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	}
	var err error
	l.Section, err = s.section()
	if err != nil {
		closeJob()
		return nil, l, err
	}
	defer windows.CloseHandle(l.Section)
	l.Identity = s.Identity
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_PROCESS_GROUP,
		AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(l.Section)}}
	if err = cmd.Start(); err != nil {
		closeJob()
		return nil, l, err
	}
	failed := true
	defer func() {
		if failed {
			cmd.Process.Kill()
			cmd.Wait()
			closeJob()
		}
	}()
	if job != 0 && !assigned {
		if child, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid)); err == nil {
			windows.AssignProcessToJobObject(job, child)
			windows.CloseHandle(child)
		}
	}
	l.Parent = cmd.Process.Pid
	h, err := windows.OpenProcess(query|windows.PROCESS_DUP_HANDLE, false, uint32(l.Parent))
	if err != nil {
		return nil, l, err
	}
	defer windows.CloseHandle(h)
	l.Started, err = processStart(h)
	if err != nil {
		return nil, l, err
	}
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		if status, _ := windows.WaitForSingleObject(h, 100); status != uint32(windows.WAIT_TIMEOUT) {
			break
		}
		l.PID = tcpOwner(s.Port, 0)
		if l.PID == 0 {
			continue
		}
		l.ChildStarted, err = i.child(l)
		if err != nil {
			return nil, l, err
		}
		if _, err = l.recover(h, s.Profile); err != nil {
			return nil, l, err
		}
		failed = false
		return cmd, l, nil
	}
	return nil, l, fmt.Errorf("Local server failed to start. Check %s.", i.log(s.Port))
}

func (i installation) removeLocator(l locator) {
	lock, err := i.lock()
	if err != nil {
		return
	}
	defer lock.Close()
	i.removeWebRecord(l)
	live, err := i.loadLive(false)
	if err != nil {
		return
	}
	var entries []locator
	for _, entry := range live {
		if entry.Port == l.Port && entry.Identity == l.Identity {
			entry.Close()
			continue
		}
		entries = append(entries, entry.locator)
		entry.Close()
	}
	i.writeState(entries)
}

func (i installation) waitForeground(cmd *exec.Cmd, l locator) error {
	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
	defer signal.Stop(interrupt)
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case <-interrupt:
		cmd.Process.Kill()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
		}
		if child, err := windows.OpenProcess(query, false, uint32(l.PID)); err == nil {
			windows.WaitForSingleObject(child, 5000)
			windows.CloseHandle(child)
		}
		i.removeLocator(l)
		os.Exit(130)
	case err := <-done:
		i.removeLocator(l)
		if err != nil {
			code := 1
			if exited, ok := err.(*exec.ExitError); ok {
				if c := exited.ExitCode(); c != 0 {
					code = c
				}
			}
			os.Exit(code)
		}
		return nil
	}
	return nil
}

func shutDownServer(target liveLocator, s launch) bool {
	dialHost := legacyDialHost(target.Host)
	port := target.Port
	transport := &http.Transport{
		Proxy:              nil,
		DisableKeepAlives:  true,
		DisableCompression: true,
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{Timeout: 1500 * time.Millisecond}).DialContext(ctx, "tcp",
				net.JoinHostPort(dialHost, strconv.Itoa(port)))
		},
	}
	client := &http.Client{
		Timeout:       1500 * time.Millisecond,
		Transport:     transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	base := "http://" + net.JoinHostPort(dialHost, strconv.Itoa(port))
	post := func(cookie *http.Cookie) *http.Response {
		req, err := http.NewRequest(http.MethodPost, base+"/api/system/shutdown", nil)
		if err != nil {
			return nil
		}
		if cookie != nil {
			req.Header.Set("Origin", base)
			req.Header.Set("Sec-Fetch-Site", "same-origin")
			req.AddCookie(cookie)
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		return resp
	}
	resp := post(nil)
	if resp != nil && resp.StatusCode == http.StatusOK {
		return true
	}
	if resp == nil || resp.StatusCode != http.StatusUnauthorized {
		return false
	}
	password := s.Password
	if password == "" && s.File != "" {
		if raw, err := readPasswordFile(s.File); err == nil {
			password = raw
		}
	}
	if password == "" {
		return false
	}
	body, _ := json.Marshal(object{"password": password})
	req, err := http.NewRequest(http.MethodPost, base+"/auth/session", bytes.NewReader(body))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", base)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	login, err := client.Do(req)
	if err != nil {
		return false
	}
	io.Copy(io.Discard, login.Body)
	login.Body.Close()
	var cookie *http.Cookie
	if login.StatusCode == http.StatusOK {
		for _, item := range login.Cookies() {
			if item.Name == "oc_ui_session_"+strconv.Itoa(port) && item.Value != "" {
				cookie = item
			}
		}
	}
	if cookie == nil {
		return false
	}
	resp = post(cookie)
	return resp != nil && resp.StatusCode == http.StatusOK
}

func (i installation) stopEntry(target liveLocator, s launch) error {
	requested := shutDownServer(target, s)
	if requested && i.waitExit(target.locator, target.handle, 30*time.Second) {
		return nil
	}
	if !requested && i.waitExit(target.locator, target.handle, 0) {
		return nil
	}
	return i.terminate(target.locator, target.handle)
}

func (i installation) probeRuntime(port int) string {
	client := &http.Client{Timeout: 700 * time.Millisecond}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/api/system/info", port))
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var info struct {
		Runtime string `json:"runtime"`
	}
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&info) != nil {
		return ""
	}
	return info.Runtime
}

func (o *options) choosePort(i installation, live []liveLocator) (int, string, error) {
	desired := 3000
	if o.explicitPort {
		desired = o.port
	}
	if o.explicitPort {
		if unsafeBrowserPort(desired) {
			return 0, "", &cliExitError{2, fmt.Sprintf("OpenChamber serve cannot use port %d. Port %d is browser-unsafe (ERR_UNSAFE_PORT) and is not supported for OpenChamber UI at http://127.0.0.1:%d/. Use a safe port such as 3000, 5173, 8080, or a high ephemeral port.", desired, desired, desired)}
		}
		for _, entry := range live {
			if entry.Port == desired {
				return 0, "", fmt.Errorf("OpenChamber is already running on port %d (PID: %d)", desired, entry.PID)
			}
		}
		listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", desired))
		if err != nil {
			if runtime := i.probeRuntime(desired); runtime != "" {
				return 0, "", fmt.Errorf("OpenChamber is already running on port %d. Use `openchamber status` or `openchamber stop --port %d`.", desired, desired)
			}
			return 0, "", fmt.Errorf("Port %d is already in use by another process.", desired)
		}
		listener.Close()
		return desired, "", nil
	}
	if !unsafeBrowserPort(desired) {
		if listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", desired)); err == nil {
			listener.Close()
			return desired, "", nil
		}
	}
	notice := ""
	existing := false
	for _, entry := range live {
		if entry.Port == desired {
			existing = true
		}
	}
	if existing {
		notice = fmt.Sprintf("Port %d is used by an existing OpenChamber instance; using a free port", desired)
	} else if runtime := i.probeRuntime(desired); runtime == "desktop" {
		notice = fmt.Sprintf("Port %d is used by OpenChamber Desktop; using a free port", desired)
	} else if runtime != "" {
		notice = fmt.Sprintf("Port %d is used by an existing OpenChamber instance; using a free port", desired)
	} else {
		notice = fmt.Sprintf("Port %d in use; using a free port", desired)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0, "", errors.New("No local port available")
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	return port, notice, nil
}

func (o *options) readTail(path string, count int) []string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return []string{}
	}
	text := strings.ReplaceAll(string(raw), "\r\n", "\n")
	lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
	if len(text) == 0 {
		return []string{}
	}
	if len(lines) > count {
		lines = lines[len(lines)-count:]
	}
	return lines
}

func (o *options) followLogs(targets []liveLocator, i installation, prefix bool, initial map[int]int64) {
	offsets := map[int]int64{}
	remainders := map[int]string{}
	for _, target := range targets {
		offsets[target.Port] = initial[target.Port]
	}
	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
	defer signal.Stop(interrupt)
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-interrupt:
			if !o.json && !o.quiet {
				f := newLifecycleFrame()
				fmt.Printf("%s  %s\n\n", f.end, f.failure+"Operation cancelled.")
			}
			os.Exit(130)
		case <-ticker.C:
			for _, target := range targets {
				path := i.log(target.Port)
				st, err := os.Stat(path)
				if err != nil {
					continue
				}
				offset := offsets[target.Port]
				if st.Size() < offset {
					offset = 0
					offsets[target.Port] = 0
					remainders[target.Port] = ""
				}
				if st.Size() == offset {
					continue
				}
				file, err := os.Open(path)
				if err != nil {
					continue
				}
				if _, err := file.Seek(offset, io.SeekStart); err != nil {
					file.Close()
					continue
				}
				chunk := make([]byte, st.Size()-offset)
				n, _ := io.ReadFull(file, chunk)
				file.Close()
				offsets[target.Port] = offset + int64(n)
				data := remainders[target.Port] + string(chunk[:n])
				parts := strings.Split(data, "\n")
				remainders[target.Port] = parts[len(parts)-1]
				for _, line := range parts[:len(parts)-1] {
					line = strings.TrimSuffix(line, "\r")
					if prefix {
						fmt.Printf("[%d] %s\n", target.Port, line)
					} else {
						fmt.Println(line)
					}
				}
			}
		}
	}
}

func cleanWindows(path string) string {
	return strings.TrimRight(strings.ToLower(filepath.Clean(path)), `\`)
}

func sameWindows(path, folder string) bool {
	return path != "" && folder != "" && cleanWindows(path) == cleanWindows(folder)
}

func withinWindows(path, folder string) bool {
	if path == "" || folder == "" {
		return false
	}
	return cleanWindows(path) == cleanWindows(folder) ||
		strings.HasPrefix(cleanWindows(path), cleanWindows(folder)+string(os.PathSeparator))
}

func startDirectory(profile string) (string, error) {
	dir := os.Getenv("OPENCHAMBER_LOCAL_DIRECTORY")
	if dir == "" {
		var err error
		dir, err = os.Getwd()
		if err != nil {
			return "", err
		}
		home := os.Getenv("USERPROFILE")
		root := filepath.VolumeName(dir) + string(os.PathSeparator)
		// A login shell starts in home or a drive root, and a service can start
		// around the private profile. Do not grant either as the workspace.
		if sameWindows(dir, home) || sameWindows(dir, root) ||
			withinWindows(dir, profile) || withinWindows(profile, dir) {
			base := home
			if base == "" {
				base = dir
			}
			dir = filepath.Join(base, ".local", "share", "openchamber", "chats")
			if err = os.MkdirAll(dir, 0700); err != nil {
				return "", err
			}
		}
	}
	return dir, nil
}

func serverHealthy(host string, port int) bool {
	client := &http.Client{Timeout: 800 * time.Millisecond}
	resp, err := client.Get("http://" + net.JoinHostPort(legacyDialHost(host), strconv.Itoa(port)) + "/health")
	if err != nil {
		return false
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func waitRestarting(host string, port int, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if serverHealthy(host, port) {
			return true
		}
		time.Sleep(200 * time.Millisecond)
	}
	return serverHealthy(host, port)
}

func (o *options) execute() error {
	i, err := locate()
	if err != nil {
		return err
	}
	lock, err := i.lock()
	if err != nil {
		return err
	}
	closeLock := func() {
		if lock != nil {
			lock.Close()
			lock = nil
		}
	}
	holdLock := func() error {
		if lock != nil {
			return nil
		}
		next, err := i.lock()
		if err != nil {
			return err
		}
		lock = next
		return nil
	}
	defer closeLock()
	live, err := i.loadLive(true)
	if err != nil {
		return err
	}
	defer func() {
		for _, entry := range live {
			entry.Close()
		}
	}()
	nativePorts := map[int]bool{}
	for _, entry := range live {
		nativePorts[entry.Port] = true
	}
	legacy := loadLegacy(i, nativePorts)
	targets := make([]liveLocator, 0, len(live)+len(legacy))
	targets = append(targets, live...)
	targets = append(targets, legacy...)
	entries := locatorsOf(live)
	writeEntries := func() error { return i.writeState(entries) }
	removeFromEntries := func(port int, identity string) {
		next := entries[:0]
		for _, entry := range entries {
			if entry.Port == port && entry.Identity == identity {
				i.removeWebRecord(entry)
				continue
			}
			next = append(next, entry)
		}
		entries = next
	}
	filtered := make([]liveLocator, 0, len(targets))
	if o.port != 0 {
		for _, entry := range targets {
			if entry.Port == o.port {
				filtered = append(filtered, entry)
			}
		}
	} else {
		filtered = append(filtered, targets...)
	}
	slices.SortFunc(filtered, func(a, b liveLocator) int { return a.Port - b.Port })

	switch o.action {
	case "status":
		items := make([]statusInstance, 0, len(filtered))
		for _, entry := range filtered {
			mode := entry.LaunchMode
			if mode == "" {
				mode = "daemon"
			}
			host := entry.Host
			if host == "" {
				host = "127.0.0.1"
			}
			items = append(items, statusInstance{Runtime: "cli", Port: entry.Port, PID: entry.PID,
				LaunchMode: mode, PasswordProtected: entry.Protected, BindHost: host})
		}
		if o.json {
			state := "stopped"
			if len(items) > 0 {
				state = "running"
			}
			o.showJSON(statusOutput{Status: "ok", State: state, RunningCount: len(items), Instances: items})
			return nil
		}
		if o.quiet {
			if len(items) == 0 {
				fmt.Println("stopped")
			}
			for _, item := range items {
				fmt.Printf("port %d mode:%s pass:%s\n", item.Port, item.LaunchMode, yesNo(item.PasswordProtected))
			}
			return nil
		}
		f := newLifecycleFrame()
		humanIntro("OpenChamber Status")
		if len(items) == 0 {
			humanLog(f.warning, "stopped")
			humanOutro("no running instances")
		} else {
			for _, item := range items {
				humanLog(f.success, fmt.Sprintf("port %d (PID: %d)\nmode: %s; password: %s", item.Port, item.PID, item.LaunchMode, yesNo(item.PasswordProtected)))
			}
			humanOutro(fmt.Sprintf("%d running runtime(s)", len(items)))
		}
		return nil

	case "logs":
		all := make([]liveLocator, len(targets))
		copy(all, targets)
		slices.SortFunc(all, func(a, b liveLocator) int { return a.Port - b.Port })
		var targets []liveLocator
		if o.all {
			targets = all
			if len(targets) == 0 {
				return errors.New("No running OpenChamber instance found.")
			}
		} else if o.explicitPort {
			for _, entry := range all {
				if entry.Port == o.port {
					targets = []liveLocator{entry}
					break
				}
			}
			if len(targets) == 0 {
				return fmt.Errorf("No running OpenChamber instance found on port %d.", o.port)
			}
		} else {
			if len(all) == 0 {
				return errors.New("No running OpenChamber instance found.")
			}
			best := all[0]
			for _, entry := range all[1:] {
				if entry.Created > best.Created || (entry.Created == best.Created && entry.Port > best.Port) {
					best = entry
				}
			}
			targets = []liveLocator{best}
			if !o.json && !o.quiet {
				humanLog(newLifecycleFrame().info, fmt.Sprintf("no port specified; using latest started instance on port %d", best.Port))
			}
		}
		if o.json && o.follow {
			return errors.New("`openchamber logs --json` requires `--no-follow` for deterministic JSON output.")
		}
		prefix := o.all || o.quiet
		if o.json {
			output := logsOutput{Status: "ok", Entries: make([]logsEntry, 0, len(targets))}
			for _, target := range targets {
				path := i.log(target.Port)
				output.Entries = append(output.Entries, logsEntry{Port: target.Port, LogPath: path, Lines: o.readTail(path, o.lines)})
			}
			o.showJSON(output)
			return nil
		}
		human := !o.quiet && !o.json
		offsets := map[int]int64{}
		if human {
			humanIntro("OpenChamber Logs")
		}
		for _, target := range targets {
			path := i.log(target.Port)
			if human {
				humanLog(newLifecycleFrame().info, fmt.Sprintf("port %d\n%s", target.Port, path))
			}
			lines := o.readTail(path, o.lines)
			for _, line := range lines {
				if prefix {
					fmt.Printf("[%d] %s\n", target.Port, line)
				} else {
					fmt.Println(line)
				}
			}
			if st, err := os.Stat(path); err == nil {
				offsets[target.Port] = st.Size()
			}
		}
		if human {
			outro := "tail complete"
			if o.follow {
				outro = "following (Ctrl+C to stop)"
			}
			humanOutro(outro)
		}
		if !o.follow {
			return nil
		}
		closeLock()
		o.followLogs(targets, i, prefix, offsets)
		return nil

	case "stop":
		if o.explicitPort && len(filtered) == 0 {
			results := []stopResult{{Port: o.port, Stopped: false, Reason: "not-found"}}
			if o.json {
				o.showJSON(stopOutput{Status: "ok", StoppedCount: 0, Results: results})
			} else if o.quiet {
				fmt.Fprintf(os.Stderr, "failed %d not-found\n", o.port)
			} else {
				f := newLifecycleFrame()
				humanIntro("OpenChamber Stop")
				humanLog(f.info, fmt.Sprintf("no OpenChamber instance found on port %d", o.port))
				humanOutro("nothing to stop")
			}
			return nil
		}
		if len(filtered) == 0 {
			if o.json {
				o.showJSON(stopOutput{Status: "ok", StoppedCount: 0, Results: []stopResult{}})
			} else if o.quiet {
				fmt.Println("none")
			} else {
				f := newLifecycleFrame()
				humanIntro("OpenChamber Stop")
				humanLog(f.info, "No running OpenChamber instances found")
				humanOutro("nothing to stop")
			}
			return nil
		}
		human := !o.json && !o.quiet
		f := newLifecycleFrame()
		if human {
			humanIntro("OpenChamber Stop")
		}
		results := make([]stopResult, 0, len(filtered))
		stoppedCount := 0
		changed := false
		for _, target := range filtered {
			if human {
				humanLog(f.info, fmt.Sprintf("stopping port %d (PID: %d)", target.Port, target.PID))
			}
			var stopErr error
			if target.legacy != nil {
				stopErr = stopLegacy(*target.legacy)
			} else {
				s, recoverErr := target.locator.recover(target.handle, i.profile)
				if recoverErr != nil {
					stopErr = recoverErr
				} else {
					stopErr = i.stopEntry(target, s)
				}
			}
			if stopErr == nil {
				stoppedCount++
				results = append(results, stopResult{Port: target.Port, PID: target.PID, Stopped: true})
				removeFromEntries(target.Port, target.Identity)
				changed = true
				if o.quiet && !o.json {
					fmt.Printf("stopped %d\n", target.Port)
				} else if human {
					humanLog(f.success, fmt.Sprintf("stopped port %d", target.Port))
				}
			} else {
				results = append(results, stopResult{Port: target.Port, PID: target.PID, Stopped: false, Reason: stopErr.Error()})
				if o.quiet && !o.json {
					fmt.Fprintf(os.Stderr, "failed %d %s\n", target.Port, stopErr.Error())
				} else if human {
					humanLog(f.failure, fmt.Sprintf("error stopping port %d\n%s", target.Port, stopErr.Error()))
				}
			}
		}
		if changed {
			if err := writeEntries(); err != nil {
				return err
			}
		}
		if o.json {
			status := "ok"
			if stoppedCount != len(results) {
				status = "warning"
			}
			o.showJSON(stopOutput{Status: status, StoppedCount: stoppedCount, Results: results})
		} else if human {
			humanOutro(fmt.Sprintf("%d instance(s)", len(filtered)))
		}
		return nil

	case "restart":
		if len(filtered) == 0 {
			if o.json {
				o.showJSON(restartOutput{Status: "ok", RestartedCount: 0, Results: []restartResult{}})
			} else if o.quiet {
				fmt.Println("restarted 0")
			} else {
				f := newLifecycleFrame()
				humanIntro("OpenChamber Restart")
				humanLog(f.info, "No running OpenChamber instances to restart")
				humanOutro("nothing to restart")
			}
			return nil
		}
		type plan struct {
			target liveLocator
			s      launch
		}
		plans := make([]plan, 0, len(filtered))
		for _, target := range filtered {
			var s launch
			var err error
			if target.legacy != nil {
				if target.LaunchMode != "foreground" {
					s, err = o.launchFromLegacy(i, *target.legacy)
					if err != nil {
						return err
					}
				}
			} else {
				s, err = target.locator.recover(target.handle, i.profile)
				if err != nil {
					return err
				}
			}
			if target.LaunchMode != "foreground" {
				if err := o.protect(&s); err != nil {
					return err
				}
				if s.Host == "" {
					s.Host = "127.0.0.1"
				}
				if !isLoopbackHost(s.Host) && s.Password == "" {
					if value, ok := os.LookupEnv("OPENCHAMBER_UI_PASSWORD"); ok && strings.TrimSpace(value) == "" && !o.supplied && s.File == "" {
						return &cliExitError{4, "OPENCHAMBER_UI_PASSWORD is blank. Set a password or unset the variable."}
					}
					if os.Getenv("OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN") != "true" {
						return &cliExitError{4, unauthLanError(s.Host)}
					}
				}
				for _, key := range []string{"OPENCHAMBER_HANDOFF", "OPENCHAMBER_UPDATE_OWNER", "OPENCHAMBER_LOCAL_BROWSER_SESSION"} {
					if _, ok := os.LookupEnv(key); ok {
						return errors.New("Unexpected local session override.")
					}
				}
				if st, err := os.Stat(s.Directory); err != nil || !st.IsDir() || !filepath.IsAbs(s.Directory) {
					return errors.New("Invalid project directory.")
				}
				s.Token = os.Getenv("OPENCHAMBER_LOCAL_TOKEN")
				if s.Token == "" {
					s.Token = rand.Text() + rand.Text()
				}
				if len(s.Token) < 32 {
					return errors.New("Invalid local token.")
				}
				if o.apiOnly || headlessEnv() {
					s.ApiOnly = true
				}
			}
			plans = append(plans, plan{target: target, s: s})
		}
		human := !o.json && !o.quiet
		f := newLifecycleFrame()
		if human {
			humanIntro("OpenChamber Restart")
		}
		results := make([]restartResult, 0, len(plans))
		var foregroundFailure error
		for _, item := range plans {
			mode := item.target.LaunchMode
			if mode == "" {
				mode = "daemon"
			}
			if human {
				humanLog(f.info, fmt.Sprintf("restarting port %d\nmode: %s", item.target.Port, mode))
			}
			var stopErr error
			if item.target.legacy != nil {
				stopErr = stopLegacy(*item.target.legacy)
			} else {
				stopErr = i.stopEntry(item.target, item.s)
			}
			if stopErr != nil {
				return stopErr
			}
			removeFromEntries(item.target.Port, item.target.Identity)
			if err := writeEntries(); err != nil {
				return err
			}
			if mode == "foreground" {
				// A foreground server is restarted by its process manager, not by
				// this command. Release the state lock so the old foreground command
				// can exit and its replacement can register, then report success
				// only if the server answers again.
				closeLock()
				restarted := waitRestarting(item.target.Host, item.target.Port, 5*time.Second)
				if err := holdLock(); err != nil {
					return err
				}
				if fresh, err := i.readState(); err == nil {
					entries = fresh
				}
				if !restarted {
					foregroundFailure = fmt.Errorf("Foreground instance on port %d was stopped and did not restart", item.target.Port)
					if human {
						humanLog(f.failure, foregroundFailure.Error())
					}
					continue
				}
				results = append(results, restartResult{FromPort: item.target.Port, ToPort: item.target.Port, LaunchMode: mode, OK: true})
				if human {
					humanLog(f.success, fmt.Sprintf("Stopped foreground instance on port %d\nprocess manager will restart", item.target.Port))
				}
				continue
			}
			time.Sleep(500 * time.Millisecond)
			next, err := i.startDaemon(item.s)
			if err != nil {
				return err
			}
			entries = append(entries, next)
			if err := writeEntries(); err != nil {
				return err
			}
			i.writeWebRecord(next, item.s)
			results = append(results, restartResult{FromPort: item.target.Port, ToPort: next.Port, LaunchMode: mode, OK: true})
			if human {
				humanLog(f.success, fmt.Sprintf("port %d restarted\nmode: %s", next.Port, mode))
			}
		}
		if foregroundFailure != nil {
			return foregroundFailure
		}
		if o.json {
			out := restartOutput{Status: "ok", RestartedCount: len(results), Results: results}
			if o.generated != "" {
				out.Password = o.generated
			}
			o.showJSON(out)
		} else if o.quiet {
			line := fmt.Sprintf("restarted %d", len(results))
			if o.generated != "" {
				line += " pass:" + o.generated
			}
			fmt.Println(line)
		} else {
			if o.generated != "" {
				humanLog(f.success, "UI password\n"+o.generated)
			}
			humanOutro(fmt.Sprintf("%d instance(s) restarted", len(plans)))
		}
		return nil
	}

	// start / serve
	for _, entry := range legacy {
		if o.explicitPort && entry.Port == o.port {
			return fmt.Errorf("OpenChamber is already running on port %d (PID: %d)", entry.Port, entry.PID)
		}
		return fmt.Errorf("An OpenChamber server from an earlier version is running on port %d. Stop it with `openchamber stop --port %d` before starting another.", entry.Port, entry.Port)
	}
	effectiveHost := resolveHost(o)
	port, notice, err := o.choosePort(i, targets)
	if err != nil {
		return err
	}
	dir, err := startDirectory(i.profile)
	if err != nil {
		return err
	}
	s := launch{Profile: i.profile, Directory: dir, Port: port, Host: effectiveHost, Settings: map[string]string{}, ApiOnly: o.apiOnly || headlessEnv()}
	for _, key := range localSettings {
		if value, ok := os.LookupEnv(key); ok {
			switch key {
			case "OPENCHAMBER_ACCOUNT_RELAY_URL":
				value = savedRelay(value)
			case "OPENCODE_HOST":
				value = savedOpenCodeHost(value)
				if value == "" {
					continue
				}
			}
			s.Settings[key] = value
		}
	}
	if err := o.protect(&s); err != nil {
		return err
	}
	networkExposed := !isLoopbackHost(s.Host)
	if networkExposed && s.Password == "" {
		if value, ok := os.LookupEnv("OPENCHAMBER_UI_PASSWORD"); ok && strings.TrimSpace(value) == "" && !o.supplied && s.File == "" {
			return &cliExitError{4, "OPENCHAMBER_UI_PASSWORD is blank. Set a password or unset the variable."}
		}
		if os.Getenv("OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN") != "true" {
			return &cliExitError{4, unauthLanError(s.Host)}
		}
	}
	for _, key := range []string{"OPENCHAMBER_HANDOFF", "OPENCHAMBER_UPDATE_OWNER", "OPENCHAMBER_LOCAL_BROWSER_SESSION"} {
		if _, ok := os.LookupEnv(key); ok {
			return errors.New("Unexpected local session override.")
		}
	}
	if st, err := os.Stat(s.Directory); err != nil || !st.IsDir() || !filepath.IsAbs(s.Directory) {
		return errors.New("Invalid project directory.")
	}
	s.Token = os.Getenv("OPENCHAMBER_LOCAL_TOKEN")
	if s.Token == "" {
		s.Token = rand.Text() + rand.Text()
	}
	if len(s.Token) < 32 {
		return errors.New("Invalid local token.")
	}
	messages := make([]cliMessage, 0, 2)
	if notice != "" {
		messages = append(messages, cliMessage{Level: "warning", Code: "PORT_REASSIGNED", Message: notice})
	}
	networkWarning := ""
	if s.Password == "" {
		if networkExposed {
			networkWarning = fmt.Sprintf("OPENCHAMBER_UI_PASSWORD is not set; server is bound to %s and reachable on your network with no UI auth. Set --ui-password or OPENCHAMBER_UI_PASSWORD before exposing it over LAN.", s.Host)
		} else {
			messages = append(messages, cliMessage{Level: "warning", Code: "UI_PASSWORD_MISSING",
				Message: "OPENCHAMBER_UI_PASSWORD is not set; browser UI is unsecured. Use --ui-password or OPENCHAMBER_UI_PASSWORD."})
		}
	}
	f := newLifecycleFrame()
	humanWarning := func(text string) {
		if strings.HasPrefix(text, "OPENCHAMBER_UI_PASSWORD is not set; ") {
			humanLog(f.warning, "OPENCHAMBER_UI_PASSWORD is not set\n"+strings.TrimPrefix(text, "OPENCHAMBER_UI_PASSWORD is not set; "))
		} else {
			humanLog(f.warning, text)
		}
	}
	if !o.json && !o.quiet {
		for _, item := range messages {
			humanWarning(item.Message)
		}
	}
	if o.foreground {
		if !o.quiet {
			fmt.Printf("Starting OpenChamber on port %d (foreground)\n", s.Port)
		}
		logFile, err := i.prepareLog(s.Port)
		if err != nil {
			return err
		}
		if !o.quiet {
			logFile.Close()
			logFile = nil
		} else {
			defer logFile.Close()
		}
		// The server entry of the npm package runs this for the old command's update. No process
		// manager starts that server again, so restart has to.
		background := os.Getenv("OPENCHAMBER_SERVER_ENTRY") != ""
		os.Unsetenv("OPENCHAMBER_SERVER_ENTRY")
		s.Foreground = !background
		cmd, l, err := i.beginForeground(s, logFile)
		if err != nil {
			return err
		}
		if background {
			l.LaunchMode = "daemon"
		}
		if networkWarning != "" && !o.quiet {
			humanWarning(networkWarning)
		}
		entries = append(entries, l)
		if err := writeEntries(); err != nil {
			cmd.Process.Kill()
			cmd.Wait()
			return err
		}
		i.writeWebRecord(l, s)
		closeLock()
		if o.quiet {
			line := strconv.Itoa(l.Port)
			if o.generated != "" {
				line += " pass:" + o.generated
			}
			fmt.Println(line)
		} else if o.generated != "" {
			fmt.Printf("Generated UI password: %s\nSave this password — it is not shown again.\n", o.generated)
		}
		return i.waitForeground(cmd, l)
	}
	next, err := i.startDaemon(s)
	if err != nil {
		return err
	}
	entries = append(entries, next)
	if err := writeEntries(); err != nil {
		return err
	}
	i.writeWebRecord(next, s)
	if networkWarning != "" {
		messages = append(messages, cliMessage{Level: "warning", Code: "UI_PASSWORD_MISSING", Message: networkWarning})
		if !o.json && !o.quiet {
			humanWarning(networkWarning)
		}
	}
	urlText := fmt.Sprintf("http://%s:%d/", apiHost(next.Host), next.Port)
	if o.json {
		status := "ok"
		if len(messages) > 0 {
			status = "warning"
		}
		out := serveOutput{Status: status, Port: next.Port, PID: next.PID, URL: urlText,
			Logs: fmt.Sprintf("openchamber logs -p %d", next.Port), LaunchMode: "daemon", Messages: messages}
		if o.generated != "" {
			out.Password = o.generated
		}
		o.showJSON(out)
	} else if o.quiet {
		line := strconv.Itoa(next.Port)
		if o.generated != "" {
			line += " pass:" + o.generated
		}
		fmt.Println(line)
	} else {
		humanIntro("OpenChamber Started")
		humanLog(f.success, fmt.Sprintf("port %d (PID: %d)", next.Port, next.PID))
		if o.generated != "" {
			humanLog(f.success, "UI password\n"+o.generated)
			humanLog(f.warning, "save this password\nit is not shown again")
		}
		humanLog(f.info, "visit: "+urlText)
		humanLog(f.info, fmt.Sprintf("logs: openchamber logs -p %d", next.Port))
		humanOutro("daemon running")
	}
	return nil
}
