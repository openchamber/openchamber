package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"golang.org/x/sys/windows"
)

const usage = `Usage: openchamber [command] [options]

Commands: start, serve, status, restart, stop, logs, session, schedule, models, projects

  -p, --port <port>       Local port (default: 3000)
  --foreground           Run serve under a process supervisor
  --ui-password [value]  Protect browser access. Omit the value to generate a password.
  --json                 Print JSON
  -q, --quiet            Print only the result
  -v, --version          Show version
  -h, --help             Show help

OPENCHAMBER_UI_PASSWORD sets the browser password. OPENCHAMBER_UI_PASSWORD_FILE takes precedence.`

type options struct {
	command
	foreground, daemon, follow, supplied bool
	logOptions                           bool
	lines                                int
	generated                            string
}

func runLifecycle(args []string) bool {
	o := options{lines: 200, follow: true}
	o.json = slices.Contains(args, "--json")
	o.quiet = slices.Contains(args, "--quiet") || slices.Contains(args, "-q")
	for len(args) > 0 {
		arg := args[0]
		args = args[1:]
		if o.action == "" && (arg == "session" || surfaceName(arg)) {
			return false
		}
		name, value, has := strings.Cut(arg, "=")
		if has && name != "--port" && name != "--lines" && name != "--ui-password" && name != "--host" {
			o.fail(2, "Unsupported local option.")
		}
		take := func() string {
			if has {
				return value
			}
			if len(args) == 0 || strings.HasPrefix(args[0], "-") {
				o.fail(2, "Missing value for "+name+".")
			}
			v := args[0]
			args = args[1:]
			return v
		}
		switch name {
		case "--json", "--quiet", "-q", "--plain":
		case "--foreground":
			o.foreground = true
		case "--daemon":
			o.daemon = true
		case "--no-follow":
			o.logOptions = true
			o.follow = false
		case "--all": // A persistent Windows profile has one writer.
			o.logOptions = true
		case "--lines":
			o.logOptions = true
			n, err := strconv.Atoi(take())
			if err != nil || n < 1 {
				o.fail(2, "Expected a positive line count.")
			}
			o.lines = n
		case "--host":
			if take() != "127.0.0.1" {
				o.fail(2, "Expected local loopback configuration.")
			}
		case "--port", "-p":
			port, err := strconv.ParseUint(take(), 10, 16)
			if err != nil || port == 0 {
				o.fail(2, "Provide a local --port from 1 to 65535.")
			}
			o.port = int(port)
		case "--ui-password":
			o.supplied = true
			if has || len(args) > 0 && !strings.HasPrefix(args[0], "-") {
				o.password = take()
			}
		case "--help", "-h", "help":
			o.show(object{"help": usage}, usage)
			return true
		case "--version", "-v":
			exe, err := os.Executable()
			if err == nil {
				exe, err = filepath.EvalSymlinks(exe)
			}
			if err != nil {
				o.fail(1, "Cannot locate native CLI.")
			}
			raw, err := os.ReadFile(filepath.Join(filepath.Dir(filepath.Dir(exe)), "libexec", "version"))
			if err != nil {
				o.fail(1, "Cannot read installed version.")
			}
			version := strings.TrimSpace(string(raw))
			o.show(object{"version": version}, version)
			return true
		case "start", "serve", "restart", "stop", "status", "logs":
			if o.action != "" {
				o.fail(2, "Expected one command.")
			}
			o.action = name
		default:
			o.fail(2, "Unknown command or option. Use --help to see available commands.")
		}
	}
	if o.action == "" {
		o.action = "start"
	}
	if o.foreground && (o.daemon || o.action != "serve") {
		o.fail(2, "Use --foreground with serve and without --daemon.")
	}
	if o.logOptions && o.action != "logs" {
		o.fail(2, "Expected logs command.")
	}
	if err := o.execute(); err != nil {
		o.fail(1, err.Error())
	}
	return true
}

func (o *options) show(result object, text string) {
	if o.json {
		json.NewEncoder(os.Stdout).Encode(result)
	} else {
		fmt.Println(text)
	}
}

func (o *options) protect(s *launch) error {
	if s.File == "" {
		if file, ok := os.LookupEnv("OPENCHAMBER_UI_PASSWORD_FILE"); ok {
			path, err := filepath.Abs(file)
			if err != nil || file == "" {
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
		s.Password = o.password
		if strings.TrimSpace(s.Password) == "" {
			o.generated = rand.Text()[:16]
			s.Password = o.generated
		}
	case s.Password != "":
	default:
		var ok bool
		s.Password, ok = os.LookupEnv("OPENCHAMBER_UI_PASSWORD")
		if !ok {
			s.Password, ok = os.LookupEnv("OPENCHAMBER_LOCAL_UI_PASSWORD")
		}
		if !ok {
			return nil
		}
	}
	if strings.TrimSpace(s.Password) == "" || strings.ContainsRune(s.Password, 0) || len(s.Password) > 30000 {
		return errors.New("Invalid or blank UI password.")
	}
	if o.foreground && o.generated != "" {
		return errors.New("Set an explicit UI password for foreground mode.")
	}
	return nil
}

var localSettings = []string{"OPENCHAMBER_CHATS_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_SERVER_DIR",
	"OPENCODE_BINARY", "OPENCODE_SKIP_START", "OPENCHAMBER_SKIP_OPENCODE_START", "NODE_BINARY", "OPENCHAMBER_NODE_BINARY",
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

func (s launch) environment(i installation) []string {
	values := map[string]string{
		"OPENCHAMBER_DATA_DIR": s.Profile, "OPENCHAMBER_LOCAL_DIRECTORY": s.Directory,
		"OPENCHAMBER_LOCAL_PERSISTENT": "1", "OPENCHAMBER_LOCAL_CLI_UI": "1", "OPENCHAMBER_LOCAL_DICTATION": "native",
		"OPENCHAMBER_LOCAL_TOKEN": s.Token, "OPENCHAMBER_LOCAL_DIST": filepath.Join(i.root, "dist"),
	}
	if s.Password != "" {
		values["OPENCHAMBER_LOCAL_UI_PASSWORD"] = s.Password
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
			key == "OPENCHAMBER_UI_PASSWORD_FILE" || key == "OPENCHAMBER_LOCAL_UI_PASSWORD" || key == "OPENCHAMBER_VERSION" {
			continue
		}
		env = append(env, entry)
	}
	for k, v := range values {
		env = append(env, k+"="+v)
	}
	return env
}

func (i installation) log(port int) string { return fmt.Sprintf("%s-%d.log", i.state, port) }

func (i installation) start(s launch, foreground bool) (locator, error) {
	l := locator{Port: s.Port, Protected: s.Password != ""}
	cmd := exec.Command(i.launcher(), "--port", strconv.Itoa(s.Port))
	cmd.Dir = s.Directory
	cmd.Env = s.environment(i)
	if foreground {
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		return l, cmd.Run()
	}
	log, err := os.OpenFile(i.log(s.Port), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return l, err
	}
	defer log.Close()
	cmd.Stdout, cmd.Stderr = log, log
	l.Section, err = s.section()
	if err != nil {
		return l, err
	}
	defer windows.CloseHandle(l.Section)
	l.Identity = s.Identity
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW,
		AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(l.Section)}}
	if err = cmd.Start(); err != nil {
		return l, err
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
	// recover duplicates the inherited settings section from the launcher.
	h, err := windows.OpenProcess(query|windows.PROCESS_DUP_HANDLE, false, uint32(l.Parent))
	if err != nil {
		return l, err
	}
	defer windows.CloseHandle(h)
	l.Started, err = image(h, i.launcher())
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
		raw, err := json.Marshal(l)
		if err != nil {
			return l, err
		}
		if err = os.WriteFile(i.state+".new", raw, 0600); err != nil {
			return l, err
		}
		if err = os.Rename(i.state+".new", i.state); err != nil {
			return l, err
		}
		ok = true
		return l, nil
	}
	return l, fmt.Errorf("Local server failed to start. Check %s.", i.log(s.Port))
}

func (o *options) logs(path string, port int) error {
	if o.json && o.follow {
		return errors.New("Use --no-follow with --json.")
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	raw, err := io.ReadAll(file)
	if err != nil {
		return err
	}
	lines := strings.Split(strings.TrimSuffix(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n"), "\n")
	if len(raw) == 0 {
		lines = []string{}
	}
	if len(lines) > o.lines {
		lines = lines[len(lines)-o.lines:]
	}
	if o.json {
		o.show(object{"status": "ok", "entries": []object{{"port": port, "lines": lines, "logPath": path}}}, "")
		return nil
	}
	for _, line := range lines {
		fmt.Println(line)
	}
	for o.follow {
		time.Sleep(400 * time.Millisecond)
		if _, err := io.Copy(os.Stdout, file); err != nil {
			return err
		}
	}
	return nil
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
	defer lock.Close()
	l, h, err := i.live()
	if err != nil {
		return err
	}
	if h != 0 {
		defer windows.CloseHandle(h)
	}
	found := h != 0 && (o.port == 0 || l.Port == o.port)
	switch o.action {
	case "status":
		items := []object{}
		state, line := "stopped", "stopped"
		if found {
			items = append(items, object{"runtime": "cli", "port": l.Port, "pid": l.PID, "launchMode": "daemon", "passwordProtected": l.Protected, "bindHost": "127.0.0.1"})
			state = "running"
			line = fmt.Sprintf("port %d (PID: %d)", l.Port, l.PID)
			if o.quiet {
				line = fmt.Sprintf("port %d mode:daemon pass:%s", l.Port, yesNo(l.Protected))
			}
		}
		o.show(object{"status": "ok", "state": state, "runningCount": len(items), "instances": items}, line)
		return nil
	case "logs":
		if !found {
			return errors.New("No running OpenChamber instance found.")
		}
		lock.Close()
		return o.logs(i.log(l.Port), l.Port)
	case "stop", "restart":
		if !found {
			if o.port != 0 {
				return errors.New("No running OpenChamber instance on this port.")
			}
			key := "stoppedCount"
			if o.action == "restart" {
				key = "restartedCount"
			}
			o.show(object{"status": "ok", key: 0, "results": []object{}}, "none")
			return nil
		}
	default:
		if h != 0 {
			return errors.New("This profile is already running.")
		}
	}
	var s launch
	if found {
		s, err = l.recover(h, i.profile)
		if err != nil {
			return err
		}
	} else {
		// Match the browser's restricted port list used by the Unix entry point.
		switch o.port {
		case 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104,
			109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515,
			526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
			2049, 3659, 4045, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080:
			o.fail(2, fmt.Sprintf("Browsers block port %d. Use a safe port such as 3000 or 8080.", o.port))
		}
		dir := os.Getenv("OPENCHAMBER_LOCAL_DIRECTORY")
		if dir == "" {
			dir, err = os.Getwd()
			if err != nil {
				return err
			}
			if strings.EqualFold(dir, os.Getenv("USERPROFILE")) {
				dir = filepath.Join(dir, ".local", "share", "openchamber", "chats")
				if err = os.MkdirAll(dir, 0700); err != nil {
					return err
				}
			}
		}
		s = launch{Profile: i.profile, Directory: dir, Port: o.port, Settings: map[string]string{}}
		for _, key := range localSettings {
			if value, ok := os.LookupEnv(key); ok {
				if key == "OPENCHAMBER_ACCOUNT_RELAY_URL" {
					value = savedRelay(value)
				}
				s.Settings[key] = value
			}
		}
		if s.Port == 0 {
			s.Port = 3000
		}
		listener, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(s.Port))
		if err != nil && o.port == 0 {
			listener, err = net.Listen("tcp4", "127.0.0.1:0")
		}
		if err != nil {
			return err
		}
		s.Port = listener.Addr().(*net.TCPAddr).Port
		listener.Close()
	}
	if o.action != "stop" {
		if err = o.protect(&s); err != nil {
			return err
		}
		if host := os.Getenv("OPENCHAMBER_HOST"); host != "" && host != "127.0.0.1" {
			return errors.New("Expected local loopback configuration.")
		}
		for _, key := range []string{"OPENCHAMBER_HANDOFF", "OPENCHAMBER_UPDATE_OWNER", "OPENCHAMBER_LOCAL_BROWSER_SESSION", "OPENCODE_JWT_SECRET"} {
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
	}
	if found {
		if err = i.terminate(l, h); err != nil {
			return err
		}
		if err = os.Remove(i.state); err != nil {
			return err
		}
		if o.action == "stop" {
			o.show(object{"status": "ok", "stoppedCount": 1, "results": []object{{"port": l.Port, "pid": l.PID, "stopped": true}}}, fmt.Sprintf("stopped %d", l.Port))
			return nil
		}
	}
	if o.foreground {
		lock.Close()
	}
	next, err := i.start(s, o.foreground)
	if err != nil || o.foreground {
		return err
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/", next.Port)
	line := url
	if o.quiet {
		line = strconv.Itoa(next.Port)
	}
	out := object{"status": "ok", "port": next.Port, "pid": next.PID, "launchMode": "daemon", "url": url, "logs": fmt.Sprintf("openchamber logs -p %d", next.Port), "messages": []object{}}
	if !next.Protected {
		out["status"] = "warning"
		out["messages"] = []object{{"level": "warning", "code": "UI_PASSWORD_MISSING", "message": "No UI password is set."}}
		if !o.quiet && !o.json {
			fmt.Fprintln(os.Stderr, "No UI password is set.")
		}
	}
	if found {
		out = object{"status": "ok", "restartedCount": 1, "results": []object{{"fromPort": l.Port, "toPort": next.Port, "restarted": true}}}
		line = "restarted 1"
	}
	if o.generated != "" {
		out["password"] = o.generated
		line += " pass:" + o.generated
	}
	o.show(out, line)
	return nil
}
