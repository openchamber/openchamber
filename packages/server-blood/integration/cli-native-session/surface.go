package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// The schedule, models and projects commands from packages/web/bin. They send
// the control actions web sends. The server alone decides who may use them.

const modelsHelp = `OpenChamber Models Commands

USAGE:
  openchamber models [OPTIONS]

OUTPUT OPTIONS:
  -p, --port <port>       OpenChamber server port
  --json                  Output machine-readable JSON
`

const projectsHelp = `OpenChamber Projects Commands

USAGE:
  openchamber projects [OPTIONS]

OUTPUT OPTIONS:
  -p, --port <port>       OpenChamber server port
  --json                  Output machine-readable JSON
`

const scheduleHelp = `OpenChamber Schedule Commands

USAGE:
  openchamber schedule status [OPTIONS]
  openchamber schedule list (--project <projectId> | --dir <path>) [OPTIONS]
  openchamber schedule create (--project <projectId> | --dir <path>) --name <name> --prompt <prompt> [--model <provider/model>] [--target-session <id>] (--daily <HH:mm> | --weekly <0,1,2> --time <HH:mm> | --once <YYYY-MM-DD> --time <HH:mm> | --cron <expr>) [OPTIONS]
  openchamber schedule update (--project <projectId> | --dir <path>) --task <taskId> [--name <name>] [--prompt <prompt>] [--model <provider/model>] [--target-session <id>] [--daily <HH:mm> | --weekly <0,1,2> --time <HH:mm> | --once <YYYY-MM-DD> --time <HH:mm> | --cron <expr>] [OPTIONS]
  openchamber schedule run (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]
  openchamber schedule delete (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]
  openchamber schedule enable (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]
  openchamber schedule disable (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]

OPTIONS:
  --project <projectId>   Project id from openchamber projects
  --dir <path>            Resolve project by directory
  -p, --port <port>       OpenChamber server port
  --model <provider/model>  Model for each run; required on create without --target-session
  --target-session <id>   Run in this existing session instead of a new one. On create,
                          without --model or --agent it keeps the session's own, with them
                          it switches that session on every run. Retargeting with update
                          keeps the task's stored model and agent
  --timezone <zone>       IANA timezone for the schedule
  --agent <id>            Agent to use when running task
  --variant <id>          Model variant to use when running task
  --goal                  Continue the scheduled session toward a goal
  --goal-token-budget <n> Goal token budget (1000-100000000; requires --goal)
  --disabled              Create the task disabled, or disable it on update
  --json                  Output machine-readable JSON
  -q, --quiet             Print concise output

LOCAL OWNER:
  Set OPENCHAMBER_LOCAL_UI_PASSWORD for the local daemon and this command.
  The daemon must be registered in the current local profile.
`

// Option name to control input key. An empty key marks a switch.
var taskFields = map[string]string{
	"name": "name", "prompt": "prompt", "model": "model", "agent": "agent", "variant": "variant",
	"daily": "daily", "weekly": "weekly", "once": "once", "time": "time", "cron": "cron",
	"timezone": "timezone", "target-session": "targetSessionId", "goal-token-budget": "goalTokenBudget",
	"goal": "", "disabled": "",
}

func surfaceName(s string) bool { return s == "schedule" || s == "models" || s == "projects" }

// The dispatcher starts this helper at the first command name.
func surface(args []string) bool {
	group := ""
	for _, s := range args {
		if s == "session" {
			return false
		}
		if surfaceName(s) {
			group = s
			break
		}
	}
	if group == "" {
		return false
	}
	c := &command{input: object{}}
	for _, s := range args {
		c.json = c.json || s == "--json"
		c.quiet = c.quiet || s == "--quiet" || s == "-q"
	}
	set := c.options(group, args)
	switch group {
	case "models":
		c.models()
	case "projects":
		c.projects(set["ui-password"])
	default:
		c.schedule(set)
	}
	return true
}

// options follows the web parser: options and names in any order, --key value
// or --key=value, and a value never starts with a dash.
func (c *command) options(group string, args []string) map[string]string {
	set := map[string]string{}
	var names []string
	help := false
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if !utf8.ValidString(arg) {
			c.fail(2, "Expected UTF-8 arguments.")
		}
		if !strings.HasPrefix(arg, "-") {
			names = append(names, arg)
			continue
		}
		key, inline, hasInline := strings.Cut(arg, "=")
		switch key {
		case "-p":
			key = "--port"
		case "-q":
			key = "--quiet"
		case "-h":
			key = "--help"
		}
		name, long := strings.CutPrefix(key, "--")
		field, known := taskFields[name]
		if name == "project" || name == "dir" || name == "directory" || name == "task" {
			field, known = name, true
		}
		known = long && known && group == "schedule"
		if key == "--port" || (group == "projects" && key == "--ui-password") {
			field, known = name, true
		}
		toggle := key == "--json" || key == "--quiet" || key == "--help"
		if !known && !toggle {
			c.fail(2, "Unknown option: "+key)
		}
		if toggle || field == "" {
			if hasInline {
				c.fail(2, "Unexpected value for "+key+".")
			}
			help = help || key == "--help"
			set[name] = "true"
			continue
		}
		if !hasInline && i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
			i++
			inline = args[i]
		}
		if inline == "" {
			c.fail(2, "Missing value for "+key+".")
		}
		if name == "directory" {
			name = "dir"
		}
		set[name] = inline
	}
	if value, ok := set["port"]; ok {
		n, err := strconv.ParseUint(strings.TrimSpace(value), 10, 53)
		if err != nil || n < 1 || n > 65535 {
			c.fail(2, "Invalid port value: "+value)
		}
		c.port = int(n)
	}
	if len(names) > 2 {
		c.fail(2, "Unexpected argument: "+names[2])
	}
	c.action = map[string]string{"schedule": "help", "models": "show", "projects": "list"}[group]
	if len(names) == 2 {
		if group != "schedule" && names[1] != "help" && names[1] != c.action {
			c.fail(2, "Unknown "+group+" command '"+names[1]+"'.")
		}
		c.action = names[1]
	}
	if help || c.action == "help" {
		fmt.Print(map[string]string{"schedule": scheduleHelp, "models": modelsHelp, "projects": projectsHelp}[group])
		os.Exit(0)
	}
	return set
}

// A lost response leaves a write uncertain. Never repeat it here.
func uncertain(action string) string {
	switch action {
	case "projects.list", "models.list", "schedule.list", "schedule.status":
		return "Local request failed."
	}
	if strings.HasPrefix(action, "schedule.") {
		return "Local request failed. Check the scheduled tasks before retrying."
	}
	return "Local request failed. Check the session before retrying."
}

func modelRef(m object) string {
	provider := first(text(m, "providerID"), text(m, "providerId"))
	id := first(text(m, "modelID"), text(m, "modelId"), text(m, "id"))
	if provider == "" || id == "" {
		return ""
	}
	return provider + "/" + id
}

func (c *command) models() {
	c.connect()
	r := c.request(context.Background(), "models.list", object{})
	if c.json {
		c.print(r)
		return
	}
	variant := first(text(r, "defaultVariant"))
	if variant != "" {
		variant = " (" + variant + ")"
	}
	fmt.Printf("Default: `%s%s` / `%s`\n", first(text(r, "defaultModel"), "none"), variant, first(text(r, "defaultAgent"), "none"))
	for _, list := range []struct{ title, key string }{{"Favorites", "favoriteModels"}, {"Recent", "recentModels"}} {
		fmt.Printf("\n%s:\n", list.title)
		empty := true
		// Web skips entries it cannot name and treats a missing list as empty.
		items, _ := r[list.key].([]any)
		for _, item := range items {
			entry, _ := item.(object)
			if ref := modelRef(entry); ref != "" {
				fmt.Printf("- `%s`\n", ref)
				empty = false
			}
		}
		if empty {
			fmt.Println("- none")
		}
	}
}

func (c *command) projects(explicit string) {
	c.connectProjects(explicit)
	r := c.request(context.Background(), "projects.list", object{})
	rows := c.rows(r, "projects")
	if c.json {
		c.print(object{"projects": r["projects"]})
		return
	}
	if len(rows) == 0 {
		fmt.Println("No projects found.")
	}
	for _, p := range rows {
		fmt.Printf("- `%s` — `%s` — `%s`\n", text(p, "label"), text(p, "id"), text(p, "path"))
	}
}

func scalar(v any) string {
	switch v := v.(type) {
	case string:
		return v
	case json.Number:
		return v.String()
	}
	return ""
}

func joined(o object, key string) string {
	items, _ := o[key].([]any)
	parts := make([]string, 0, len(items))
	for _, item := range items {
		parts = append(parts, scalar(item))
	}
	return strings.Join(parts, ",")
}

func scheduleText(task object) string {
	s := child(task, "schedule")
	switch kind := text(s, "kind"); kind {
	case "daily":
		return strings.TrimSpace("daily " + joined(s, "times"))
	case "weekly":
		return "weekly days:" + joined(s, "weekdays") + " time:" + joined(s, "times")
	case "once":
		return strings.TrimSpace("once " + text(s, "date") + " " + text(s, "time"))
	case "cron":
		return strings.TrimSpace("cron " + text(s, "cron"))
	case "":
		return "unknown"
	default:
		return kind
	}
}

func goalText(task object) string {
	execution := child(task, "execution")
	if execution["goalEnabled"] != true {
		return "goal:no"
	}
	if budget, ok := execution["goalTokenBudget"].(json.Number); ok {
		return "goal:yes budget:" + budget.String()
	}
	return "goal:yes"
}

func lastStatus(task object) string {
	if s := text(child(task, "state"), "lastStatus"); s != "" {
		return s
	}
	return "idle"
}

func taskName(task object) string {
	if s := text(task, "name"); s != "" {
		return s
	}
	return text(task, "id")
}

func yesNo(v bool) string {
	if v {
		return "yes"
	}
	return "no"
}

func count(o object, key string) string {
	if n, ok := o[key].(json.Number); ok {
		return n.String()
	}
	return "0"
}

func (c *command) show(quiet, title, end string, body func(frame)) {
	if c.quiet {
		fmt.Println(quiet)
		return
	}
	f := newFrame()
	fmt.Println(f.start + "  " + title)
	body(f)
	f.close(end)
}

var digits = regexp.MustCompile(`^[0-9]+$`)

func (c *command) taskInput(set map[string]string) {
	for name, key := range taskFields {
		value, ok := set[name]
		if !ok || key == "" || name == "goal-token-budget" {
			continue
		}
		if name == "target-session" {
			if value = strings.TrimSpace(value); value == "" {
				c.fail(2, "Missing value for --target-session.")
			}
		}
		if name == "dir" || name == "directory" {
			value = localDirectory(strings.TrimSpace(value))
		}
		c.input[key] = value
	}
	_, goal := set["goal"]
	_, disabled := set["disabled"]
	if raw, ok := set["goal-token-budget"]; ok {
		if !goal {
			c.fail(2, "--goal-token-budget requires --goal.")
		}
		raw = strings.TrimSpace(raw)
		budget, err := strconv.Atoi(raw)
		if !digits.MatchString(raw) || err != nil || budget < 1000 || budget > 100000000 {
			c.fail(2, "--goal-token-budget must be an integer from 1000 to 100000000.")
		}
		c.input["goalTokenBudget"] = budget
	}
	// Create always states both switches. Update sends only what changes.
	if goal || c.action == "create" {
		c.input["goal"] = goal
	}
	if disabled || c.action == "create" {
		c.input["disabled"] = disabled
	}
}

// scheduled sends one write and accepts only a receipt for the requested task.
func (c *command) scheduled(action, id string) (object, object) {
	r := c.request(context.Background(), "schedule."+action, c.input)
	task := child(r, "task")
	if text(task, "id") == "" || (id != "" && text(task, "id") != id) {
		c.fail(1, "Invalid schedule receipt. Check the scheduled tasks before retrying.")
	}
	return r, task
}

func (c *command) schedule(set map[string]string) {
	write := c.action == "create" || c.action == "update"
	byTask := false
	switch c.action {
	case "status", "list", "create":
	case "update", "run", "delete", "enable", "disable":
		byTask = true
	default:
		c.fail(2, "Unknown schedule command '"+c.action+"'.")
	}
	// Web ignores options that the subcommand does not use. A dropped --task or
	// --disabled reads as success, so name it instead.
	for name := range set {
		_, field := taskFields[name]
		target := name == "project" || name == "dir"
		if (field && !write) || (target && c.action == "status") || (name == "task" && !byTask) {
			c.fail(2, "Unknown option for schedule "+c.action+": --"+name)
		}
	}
	for name, key := range map[string]string{"project": "projectId", "dir": "directory"} {
		value := strings.TrimSpace(set[name])
		if name == "dir" {
			value = localDirectory(value)
		}
		if value != "" {
			c.input[key] = value
		}
	}
	id := strings.TrimSpace(set["task"])
	if byTask {
		if id == "" {
			c.fail(2, "Missing required --task.")
		}
		c.input["taskId"] = id
	}
	if write {
		c.taskInput(set)
	}
	c.connectSchedule()
	switch c.action {
	case "status":
		r := c.request(context.Background(), "schedule.status", object{})
		if c.json {
			c.print(r)
			return
		}
		enabled, running := count(r, "enabledScheduledTasksCount"), count(r, "runningScheduledTasksCount")
		c.show("enabled:"+enabled+" running:"+running, "Scheduled Task Status", "status loaded", func(f frame) {
			marker := func(on any) string {
				if on == true {
					return f.success
				}
				return f.info
			}
			f.log(marker(r["hasEnabledScheduledTasks"]), "enabled: "+enabled)
			f.log(marker(r["hasRunningScheduledTasks"]), "running: "+running)
		})
	case "list":
		r := c.request(context.Background(), "schedule.list", c.input)
		c.tasks(r, c.rows(r, "tasks"))
	case "create", "update":
		r, task := c.scheduled(c.action, id)
		done := c.action + "d"
		if c.json {
			c.print(object{"task": task, done: r[done] == true})
			return
		}
		title := "Scheduled Task Created"
		if c.action == "update" {
			title = "Scheduled Task Updated"
		}
		c.show(text(task, "id"), title, done, func(f frame) {
			f.log(f.success, taskName(task)+"\nid: "+text(task, "id")+"; "+goalText(task)+"; "+scheduleText(task))
		})
	case "run":
		r, task := c.scheduled("run", id)
		session, skipped := text(r, "sessionId"), first(text(r, "skipped"))
		if session == "" && skipped == "" {
			c.fail(1, "Invalid schedule receipt. Check the scheduled tasks before retrying.")
		}
		if skipped != "" {
			if c.json {
				c.print(object{"task": task, "skipped": skipped})
				return
			}
			c.show("skipped "+lineBreaks.ReplaceAllString(skipped, " "), "Scheduled Task Run", "skipped", func(f frame) {
				f.log(f.info, taskName(task)+"\n"+skipped)
			})
			return
		}
		if c.json {
			c.print(object{"task": task, "sessionId": session})
			return
		}
		c.show(session, "Scheduled Task Run", "started", func(f frame) {
			f.log(f.success, taskName(task)+"\nsession: "+session)
		})
	case "delete":
		r := c.request(context.Background(), "schedule.delete", c.input)
		rows := c.rows(r, "tasks")
		for _, task := range rows {
			if text(task, "id") == id {
				r["deleted"] = false
			}
		}
		if r["deleted"] != true {
			c.fail(1, "Invalid schedule receipt. Check the scheduled tasks before retrying.")
		}
		if c.json {
			c.print(object{"deleted": true, "tasks": r["tasks"]})
			return
		}
		c.show("deleted "+id, "Scheduled Task Deleted", "deleted", func(f frame) {
			f.log(f.success, "deleted "+id)
		})
	case "enable", "disable":
		requested := c.action == "enable"
		c.input["disabled"] = !requested
		r, task := c.scheduled("toggle", id)
		enabled := r["enabled"] == true
		state, title := "disabled", "Scheduled Task Disabled"
		if enabled {
			state, title = "enabled", "Scheduled Task Enabled"
		}
		if enabled != requested {
			c.fail(1, taskName(task)+" is still "+state+".")
		}
		if c.json {
			c.print(object{"task": task, "enabled": enabled})
			return
		}
		c.show(id+" enabled:"+yesNo(enabled), title, state, func(f frame) {
			f.log(f.success, taskName(task)+"\nenabled: "+yesNo(enabled))
		})
	}
}

var lineBreaks = regexp.MustCompile(`\s*\n\s*`)

func (c *command) tasks(r object, rows []object) {
	if c.json {
		c.print(object{"tasks": r["tasks"]})
		return
	}
	if c.quiet {
		for _, task := range rows {
			fmt.Printf("%s enabled:%s %s status:%s %s %s\n", text(task, "id"), yesNo(task["enabled"] != false),
				goalText(task), lastStatus(task), scheduleText(task), text(task, "name"))
		}
		return
	}
	end := strconv.Itoa(len(rows)) + " task(s)"
	if len(rows) == 0 {
		end = "0 tasks"
	}
	c.show("", "Scheduled Tasks", end, func(f frame) {
		if len(rows) == 0 {
			f.log(f.info, "No scheduled tasks found")
		}
		for _, task := range rows {
			marker := f.success
			if task["enabled"] == false {
				marker = f.warning
			}
			f.log(marker, taskName(task)+"\nid: "+text(task, "id")+"; "+goalText(task)+
				"; status: "+lastStatus(task)+"; "+scheduleText(task))
		}
	})
}
