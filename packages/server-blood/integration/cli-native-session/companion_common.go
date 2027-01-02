package main

import "strings"

var localCommands = []string{"start", "serve", "stop", "restart", "status", "logs"}

func localCommand(arg string) bool {
	for _, name := range localCommands {
		if arg == name {
			return true
		}
	}
	return false
}

func positiveNumber(text string, most int) bool {
	if len(text) == 0 || len(text) >= 10 {
		return false
	}
	value := 0
	for i := 0; i < len(text); i++ {
		c := text[i]
		if c < '0' || c > '9' {
			return false
		}
		value = value*10 + int(c-'0')
	}
	return value > 0 && value <= most
}

// The argument forms this program reads without asking the companion.
func plainForm(args []string) bool {
	cmd := ""
	logOption, json, foreground := false, false, false
	for i := 0; i < len(args); i++ {
		arg := args[i]
		next := ""
		hasNext := i+1 < len(args)
		if hasNext {
			next = args[i+1]
		}
		switch {
		case arg == "--json":
			json = true
		case arg == "--foreground" || arg == "--no-daemon":
			foreground = true
		case arg == "--quiet" || arg == "-q" || arg == "--plain" || arg == "--api-only" ||
			arg == "--daemon" || arg == "-d" || arg == "--lan":
			continue
		case arg == "--all" || arg == "--no-follow":
			logOption = true
		case strings.HasPrefix(arg, "--lines=") && positiveNumber(arg[len("--lines="):], 1<<31-1):
			logOption = true
		case arg == "--lines" && hasNext && positiveNumber(next, 1<<31-1):
			logOption = true
			i++
		case (arg == "--port" || arg == "-p") && hasNext && positiveNumber(next, 65535):
			i++
		case strings.HasPrefix(arg, "--port=") && positiveNumber(arg[len("--port="):], 65535):
			continue
		case arg == "--host" && hasNext && next != "" && next[0] != '-':
			i++
		case strings.HasPrefix(arg, "--host=") && len(arg) > len("--host="):
			continue
		case strings.HasPrefix(arg, "--ui-password=") && len(arg) > len("--ui-password="):
			continue
		case cmd == "" && localCommand(arg):
			cmd = arg
		default:
			return false
		}
	}
	return !(logOption && (cmd == "" || cmd != "logs")) && !(json && foreground)
}

// The first word alone decides whether the companion replaces this process.
func companionDirect(args []string) bool {
	local := true
	for i, arg := range args {
		if strings.HasPrefix(arg, "-") {
			continue
		}
		if localCommand(arg) {
			break
		}
		if i == 0 {
			local = false
		}
	}
	return !local
}

func splitZeroList(raw []byte) []string {
	var list []string
	start := 0
	for i, b := range raw {
		if b == 0 {
			list = append(list, string(raw[start:i]))
			start = i + 1
		}
	}
	return list
}

type keptLaunch struct {
	Values        map[string]string
	IncludeValues bool
	PasswordFile  string
	Password      string
	HasPassword   bool
	Directory     string
	ApiOnly       bool
}

// Entries that tell the updater how to start the server again, each ended by a zero byte.
func formatLaunchSettings(keys []string, s keptLaunch) []byte {
	var out []byte
	add := func(entry string) {
		out = append(out, entry...)
		out = append(out, 0)
	}
	if s.IncludeValues {
		for _, name := range keys {
			if value, ok := s.Values[name]; ok {
				add(name + "=" + value)
			} else {
				add("-" + name)
			}
		}
	}
	if s.PasswordFile != "" {
		add("-OPENCHAMBER_UI_PASSWORD")
		add("OPENCHAMBER_UI_PASSWORD_FILE=" + s.PasswordFile)
	} else {
		add("-OPENCHAMBER_UI_PASSWORD_FILE")
		if s.HasPassword {
			add("OPENCHAMBER_UI_PASSWORD=" + s.Password)
		}
	}
	if s.Directory != "" {
		add("OPENCHAMBER_LOCAL_DIRECTORY=" + s.Directory)
	}
	if s.ApiOnly {
		add("api-only")
	}
	return out
}
