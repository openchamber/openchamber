// Native client for the loopback owner control route.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type object = map[string]any

type command struct {
	client                       *http.Client
	action, directory, id, token string
	password                     string
	port, timeout                int
	json, quiet, wait, assistant bool
	input                        object
}

func (c *command) fail(code int, message string) {
	if c.json {
		json.NewEncoder(os.Stdout).Encode(object{"status": "error", "error": object{"message": message}})
	} else {
		printFailure(message)
	}
	os.Exit(code)
}

// flag.Int accepts octal and hexadecimal ports. A local token must only go
// to the exact decimal port chosen by the operator.
func decimal(f *flag.FlagSet, key string, dst *int) {
	f.Func(key, "", func(value string) error {
		n, err := strconv.ParseUint(strings.TrimSpace(value), 10, 53)
		if err == nil {
			*dst = int(n)
		}
		return err
	})
}

// Match Number(value) for session waits only. Go also accepts separators
// and hexadecimal floats, neither of which is a JavaScript numeric string.
func waitSeconds(value string) int {
	s := strings.TrimFunc(value, func(r rune) bool {
		return r == '\uFEFF' || (r != '\u0085' && unicode.IsSpace(r))
	})
	if strings.Contains(s, "_") {
		return 0
	}
	if len(s) > 2 && s[0] == '0' && strings.ContainsAny(s[1:2], "xXoObB") {
		n, err := strconv.ParseUint(s, 0, 32)
		if err == nil && n <= 86400 {
			return int(n)
		}
		return 0
	}
	if strings.ContainsAny(s, "xX") {
		return 0
	}
	n, err := strconv.ParseFloat(s, 64)
	if err == nil && n >= 1 && n <= 86400 && float64(int(n)) == n {
		return int(n)
	}
	return 0
}

// The server keeps Windows paths with forward slashes and the stored spelling.
func localDirectory(path string) string {
	if runtime.GOOS != "windows" || path == "" {
		return path
	}
	plain := strings.ReplaceAll(path, "\\", "/")
	if abs, err := filepath.Abs(filepath.FromSlash(plain)); err == nil {
		if real, err := filepath.EvalSymlinks(abs); err == nil {
			abs = real
		}
		plain = strings.ReplaceAll(abs, "\\", "/")
	}
	if len(plain) >= 2 && plain[1] == ':' {
		plain = strings.ToUpper(plain[:1]) + plain[1:]
	}
	return plain
}

func sameLocalDirectory(a, b string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(localDirectory(a), localDirectory(b))
	}
	return a == b
}

func parse() *command {
	c := &command{timeout: 600, input: object{}}
	args := os.Args[1:]
	for _, s := range args {
		if s == "--json" {
			c.json = true
		}
		if s == "--quiet" || s == "-q" {
			c.quiet = true
		}
		if !utf8.ValidString(s) {
			c.fail(2, "Expected UTF-8 arguments.")
		}
	}
	// The native entry point also accepts global options before the command.
	i := 0
	for i < len(args) && args[i] != "session" {
		i++
	}
	at := sessionAction(args, i+1)
	if at >= len(args) || args[at] == "help" {
		fmt.Print(sessionHelp)
		os.Exit(0)
	}
	c.action = args[at]
	args = append(append(args[:i:i], args[i+1:at]...), args[at+1:]...)
	f := flag.NewFlagSet("session", flag.ContinueOnError)
	f.SetOutput(io.Discard)
	f.BoolVar(&c.json, "json", c.json, "")
	for _, name := range []string{"q", "quiet"} {
		f.BoolVar(&c.quiet, name, c.quiet, "")
	}
	for _, name := range []string{"port", "p"} {
		decimal(f, name, &c.port)
	}
	for _, name := range []string{"dir", "directory"} {
		f.StringVar(&c.directory, name, "", "")
	}
	var title, name, project, prompt, role, messageID string
	var model, agent, variant, tree, branch, ref string
	var goal, upstream, noUpstream bool
	var budget int
	var last, all, status bool
	limit := 10
	if c.action != "list" && c.action != "create" {
		f.StringVar(&c.id, "session", "", "")
	}
	if c.action == "messages" || c.action == "list" {
		decimal(f, "limit", &limit)
		f.BoolVar(&all, "all", false, "")
	}
	switch c.action {
	case "list":
		f.BoolVar(&status, "with-status", false, "")
	case "status":
	case "messages", "send", "create", "fork":
		f.BoolVar(&c.wait, "wait", false, "")
		f.BoolVar(&c.assistant, "last-assistant", false, "")
		f.Func("timeout", "", func(value string) error {
			if c.timeout != 0 {
				c.timeout = waitSeconds(value)
			}
			return nil
		})
		if c.action == "messages" {
			f.StringVar(&role, "role", "", "")
			f.BoolVar(&last, "last", false, "")
		} else {
			f.StringVar(&prompt, "prompt", "", "")
			if c.action == "fork" || c.action == "send" {
				f.StringVar(&messageID, "message", "", "")
			}
			f.StringVar(&model, "model", "", "")
			f.StringVar(&agent, "agent", "", "")
			f.StringVar(&variant, "variant", "", "")
			f.BoolVar(&goal, "goal", false, "")
			decimal(f, "goal-token-budget", &budget)
			if c.action == "create" {
				f.StringVar(&tree, "worktree", "", "")
				f.StringVar(&branch, "branch", "", "")
				f.StringVar(&ref, "start-ref", "", "")
				f.StringVar(&ref, "base", "", "")
				f.BoolVar(&upstream, "upstream", false, "")
				f.BoolVar(&noUpstream, "no-upstream", false, "")
				f.StringVar(&project, "project", "", "")
				f.StringVar(&title, "title", "", "")
				f.StringVar(&name, "name", "", "")
			}
		}
	default:
		c.fail(2, "Expected session list, status, messages, create, send or fork.")
	}
	for i, arg := range args {
		switch arg {
		case "--dir", "--directory", "--title", "--project", "--name", "--role", "--prompt", "--session", "--message",
			"--model", "--agent", "--variant", "--worktree", "--branch", "--base", "--start-ref":
			if i+1 == len(args) || strings.HasPrefix(args[i+1], "--") || args[i+1] == "-p" || args[i+1] == "-q" {
				c.fail(2, "Missing value for "+arg+".")
			}
		}
	}
	if err := f.Parse(args); err != nil || f.NArg() != 0 {
		c.fail(2, "Invalid or unsupported session option.")
	}
	set := map[string]bool{}
	f.Visit(func(v *flag.Flag) { set[v.Name] = true })
	for _, s := range []*string{&c.directory, &c.id, &title, &name, &project, &prompt, &role} {
		*s = strings.TrimSpace(*s)
	}
	c.directory = localDirectory(c.directory)
	if (set["port"] || set["p"]) && (c.port < 1 || c.port > 65535) {
		c.fail(2, "Provide a local --port from 1 to 65535.")
	}
	if limit < 1 {
		c.fail(2, "Invalid limit value. Provide a positive integer.")
	}
	if set["timeout"] && !c.wait {
		c.fail(2, "--timeout requires --wait.")
	}
	if c.timeout == 0 {
		c.fail(2, "Expected --timeout from 1 to 86400 seconds.")
	}
	if c.directory != "" {
		c.input["directory"] = c.directory
	}
	if c.action != "list" && c.action != "create" {
		if c.id == "" {
			c.fail(2, "Missing required --session.")
		}
		if c.directory == "" {
			c.fail(2, "Missing required --dir.")
		}
		c.input["sessionId"] = c.id
	}
	switch c.action {
	case "list":
		c.input["limit"], c.input["all"], c.input["withStatus"] = limit, all, status
	case "messages":
		if c.assistant {
			if role != "" && role != "assistant" {
				c.fail(2, "--last-assistant cannot be combined with a non-assistant --role.")
			}
			role, last = "assistant", true
		}
		if role == "" {
			role = "all"
		}
		if role != "assistant" && role != "user" && role != "all" {
			c.fail(2, "--role must be one of: all, user, assistant.")
		}
		if all && (last || set["limit"]) {
			c.fail(2, "--all cannot be combined with --last or --limit.")
		}
		if last && set["limit"] {
			c.fail(2, "--last cannot be combined with --limit.")
		}
		c.input["role"], c.input["last"], c.input["all"], c.input["lastAssistant"] = role, last, all, c.assistant
		if !all && !last {
			c.input["limit"] = limit
		}
	case "create", "send", "fork":
		if set["message"] {
			if c.action != "fork" {
				c.fail(2, "--message is only valid for session fork.")
			}
			if strings.TrimSpace(messageID) == "" {
				c.fail(2, "Missing value for --message.")
			}
			c.input["messageId"] = strings.TrimSpace(messageID)
		}
		if goal && prompt == "" {
			c.fail(2, "--goal requires --prompt.")
		}
		if set["goal-token-budget"] {
			if !goal {
				c.fail(2, "--goal-token-budget requires --goal.")
			}
			if budget < 1000 || budget > 100000000 {
				c.fail(2, "--goal-token-budget must be an integer from 1000 to 100000000.")
			}
			c.input["goalTokenBudget"] = budget
		}
		if goal {
			c.input["goal"] = true
		}
		if set["model"] {
			provider, id, _ := strings.Cut(strings.TrimSpace(model), "/")
			if provider == "" || id == "" {
				c.fail(2, "--model must be in provider/model format.")
			}
		}
		if set["upstream"] && set["no-upstream"] {
			c.fail(2, "Choose either --upstream or --no-upstream.")
		}
		if set["upstream"] {
			c.input["setUpstream"] = upstream
		} else if set["no-upstream"] {
			c.input["setUpstream"] = !noUpstream
		}
		set["startRef"] = set["start-ref"] || set["base"]
		if (set["branch"] || set["startRef"] || set["upstream"] || set["no-upstream"]) && !set["worktree"] {
			c.fail(2, "Worktree options require --worktree.")
		}
		for key, value := range map[string]string{
			"model": model, "agent": agent, "variant": variant,
			"worktree": tree, "branch": branch, "startRef": ref,
		} {
			if set[key] {
				if strings.TrimSpace(value) == "" {
					c.fail(2, "Expected a non-empty session option.")
				}
				c.input[key] = strings.TrimSpace(value)
			}
		}
		if c.assistant && !c.wait {
			c.fail(2, "--last-assistant requires --wait for session "+c.action+".")
		}
		if c.action == "create" {
			if c.directory == "" && project == "" {
				c.fail(2, "Missing required --dir or --project.")
			}
			if project != "" {
				if c.directory != "" {
					c.fail(2, "Provide only one of --dir or --project.")
				}
				c.input["projectId"] = project
			}
			if title == "" {
				title = name
			}
			if title != "" {
				c.input["title"] = title
			}
		} else if prompt == "" {
			c.fail(2, "Missing required --prompt.")
		}
		if prompt != "" {
			c.input["prompt"] = prompt
		}
	}
	c.connect()
	return c
}

func (c *command) connect() {
	c.token = os.Getenv("OPENCHAMBER_LOCAL_TOKEN")
	if c.token != "" {
		if len(c.token) < 32 || strings.ContainsAny(c.token, "\r\n") {
			c.fail(1, "Local authorization required.")
		}
		c.client = local
		if c.port == 0 {
			target := c.managedTarget()
			c.port = target.Port
			c.client = target.client()
		}
		return
	}
	c.connectAuto()
}

var local = &http.Client{
	Transport:     &http.Transport{DisableKeepAlives: true, DisableCompression: true},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

var forkID = regexp.MustCompile(`^ses_[A-Za-z0-9_-]{1,252}$`)

func (c *command) forkChild(r object) bool {
	id := text(r, "sessionId")
	return forkID.MatchString(id) && id != c.id && sameLocalDirectory(text(r, "directory"), c.directory)
}

func (c *command) request(ctx context.Context, action string, input object) object {
	body, err := json.Marshal(object{"action": action, "input": input})
	if err != nil {
		c.fail(1, "Invalid control request.")
	}
	timeout := 30 * time.Second
	switch action {
	case "session.create":
		timeout = 6 * time.Minute
	case "session.messages":
		// The server reads a long history for up to two minutes.
		timeout = 130 * time.Second
	}
	wait := ctx
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	url := fmt.Sprintf("http://127.0.0.1:%d/api/openchamber/control", c.port)
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		c.fail(1, "Invalid local endpoint.")
	}
	var session *http.Cookie
	if c.password != "" {
		session = c.signIn()
		ownerHeaders(req, session)
	} else if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	req.Header.Set("Content-Type", "application/json")
	if c.directory != "" {
		req.Header.Set("X-Opencode-Directory", c.directory)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		if session != nil {
			c.signOut(session)
		}
		if wait.Err() != nil {
			c.fail(1, c.expired())
		}
		c.fail(1, uncertain(action))
	}
	const max = 32 << 20
	raw, err := io.ReadAll(io.LimitReader(resp.Body, max+1))
	resp.Body.Close()
	if session != nil {
		c.signOut(session)
		if bytes.Contains(raw, []byte(session.Value)) || bytes.Contains(raw, []byte(c.password)) {
			c.fail(1, uncertain(action))
		}
	}
	if err != nil && wait.Err() != nil {
		c.fail(1, c.expired())
	}
	if err != nil || len(raw) > max || !utf8.Valid(raw) {
		c.fail(1, "Cannot read local control response.")
	}
	var result object
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&result) != nil || result == nil || dec.Decode(new(any)) != io.EOF {
		c.fail(1, "Invalid control response.")
	}
	if resp.StatusCode != 200 {
		code := 1
		if resp.StatusCode == 400 || resp.StatusCode == 404 {
			code = 2
		}
		message := text(result, "error")
		if message == "" {
			message = "Failed to execute " + action
		}
		if action == "session.fork" && result["partial"] == true && text(result, "partialAction") == "fork-created" && c.forkChild(result) {
			message += " Forked session " + text(result, "sessionId") + " remains available in " + c.directory + "."
		}
		if c.token != "" && strings.Contains(message, c.token) {
			message = "Failed to execute " + action
		}
		c.fail(code, message)
	}
	return result
}

func (c *command) read(ctx context.Context, action string, input object) object {
	r := c.request(ctx, "session."+action, input)
	if text(r, "sessionId") != c.id || !sameLocalDirectory(text(r, "directory"), c.directory) {
		c.fail(1, "Mismatched session response.")
	}
	switch text(child(r, "sessionStatus"), "type") {
	case "busy", "idle", "waiting":
	default:
		c.fail(1, "Unknown session status.")
	}
	if action == "messages" {
		c.rows(r, "messages")
	}
	return r
}

func (c *command) latest(ctx context.Context) object {
	r := c.read(ctx, "messages", object{"sessionId": c.id, "directory": c.directory, "role": "assistant", "last": true, "lastAssistant": true})
	rows := c.rows(r, "messages")
	if len(rows) == 0 {
		return nil
	}
	if len(rows) != 1 || text(rows[0], "role") != "assistant" || text(rows[0], "id") == "" {
		c.fail(1, "Invalid last assistant response.")
	}
	return rows[0]
}

func (c *command) run() object {
	ctx := context.Background()
	switch c.action {
	case "list":
		result := c.request(ctx, "session.list", c.input)
		c.rows(result, "sessions")
		return result
	case "status", "messages":
		if c.wait {
			status, _ := c.await("")
			r := c.read(ctx, c.action, c.input)
			r["sessionStatus"] = status
			return r
		}
		return c.read(ctx, c.action, c.input)
	}
	if project := text(c.input, "projectId"); project != "" {
		for _, p := range c.rows(c.request(ctx, "projects.list", object{}), "projects") {
			if text(p, "id") == project {
				c.directory = text(p, "path")
			}
		}
		if c.directory == "" {
			c.fail(2, "Project not found: "+project)
		}
	}
	r := c.request(ctx, "session."+c.action, c.input)
	id := text(r, "sessionId")
	targetOK := id != "" && (c.id == "" || c.id == id) && sameLocalDirectory(text(r, "directory"), c.directory)
	if c.action == "fork" {
		targetOK = c.forkChild(r) && text(r, "action") == "fork" && text(r, "sourceSessionId") == c.id && r["partial"] != true
	}
	if !targetOK ||
		r["promptDispatched"] != (text(c.input, "prompt") != "") {
		c.fail(1, "Invalid dispatch receipt. Check the session before retrying.")
	}
	c.id = id
	if c.wait {
		prompt := ""
		if r["promptDispatched"] == true {
			prompt = text(r, "assignmentId")
			if !promptID.MatchString(prompt) {
				c.fail(1, "The server did not identify the sent prompt. Check the session before retrying.")
			}
		}
		status, reply := c.await(prompt)
		r["sessionStatus"] = status
		if c.assistant {
			if prompt == "" {
				reply = c.latest(ctx)
			}
			r["lastAssistantMessage"] = reply
		}
	}
	return r
}

func main() {
	if runLifecycle(os.Args[1:]) {
		return
	}
	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
	go func() { <-interrupt; os.Exit(130) }()
	if surface(os.Args[1:]) {
		return
	}
	c := parse()
	r := c.run()
	c.print(r)
	if c.wait && text(child(r, "sessionStatus"), "type") == "waiting" {
		if !c.json {
			fmt.Fprintln(os.Stderr, "Session is waiting for the user and has not finished.")
		}
		os.Exit(1)
	}
}
