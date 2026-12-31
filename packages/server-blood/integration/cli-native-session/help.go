package main

import "strings"

// Same text as sessionCommand in packages/web/bin/lib/commands-session.ts.
const sessionHelp = `OpenChamber Session Commands

USAGE:
  openchamber session list [--dir <path>] [--limit <count>] [--with-status] [OPTIONS]
  openchamber session create --dir <path> [--title <title>] [--wait] [OPTIONS]
  openchamber session create --project <projectId> [--title <title>] [--wait] [OPTIONS]
  openchamber session send --session <id> --dir <path> --prompt <text> [--wait] [OPTIONS]
  openchamber session fork --session <id> --dir <path> --prompt <text> [--message <id>] [--wait] [OPTIONS]
  openchamber session status --session <id> --dir <path> [OPTIONS]
  openchamber session messages --session <id> --dir <path> [--wait] [OPTIONS]

LIST OPTIONS:
  --dir <path>            Filter sessions by directory
  --limit <count>         Maximum sessions to show (default: 10)
  --all                   Include archived sessions
  --with-status           Include idle/busy/waiting status

ACTION OPTIONS:
  --session <id>          Source or target session id
  --dir <path>            Authoritative session directory
  --prompt <text>         Prompt to send to the session
  --message <id>          Fork from this message (fork only; default: latest)
  --model <provider/model>  Model for the prompt (defaults to configured selection)
  --agent <id>            Agent for the prompt (defaults to configured selection)
  --variant <id>          Model variant for the prompt
  --goal                  Run the prompt as a new goal
  --goal-token-budget <n> Goal token budget (1000-100000000; requires --goal)
  --wait                  Wait for the session to become idle; exits non-zero if it waits for the user
  --last-assistant        Include the last assistant text after waiting
  --timeout <seconds>     Wait timeout in seconds (default: 600, max: 86400)

CREATE OPTIONS:
  --worktree <name>       Create a git worktree before creating the session
  --branch <name>         Branch name for --worktree
  --start-ref, --base <ref>  Start ref for --worktree
  --upstream              Set upstream for the worktree branch
  --no-upstream           Do not set upstream for the worktree branch
  --name <title>          Alias for --title

STATUS/MESSAGES OPTIONS:
  --last                  Return only the latest text-bearing message
  --last-assistant        Shorthand for --last --role assistant
  --limit <count>         Maximum text messages to return (default: 10)
  --all                   Return all text-bearing messages
  --role <role>           Filter messages: all, user, assistant

OUTPUT OPTIONS:
  -p, --port <port>       OpenChamber server port
  --json                  Output machine-readable JSON
  -q, --quiet             Print compact output
`

// sessionAction returns the index of the first name after "session". As in web,
// options may come before it. Help anywhere, or no name at all, returns
// len(args).
func sessionAction(args []string, from int) int {
	at := len(args)
	for i := from; i < len(args); i++ {
		arg := args[i]
		switch arg {
		case "--help", "-h":
			return len(args)
		case "--json", "--quiet", "-q", "--all", "--with-status", "--wait", "--last", "--last-assistant",
			"--goal", "--upstream", "--no-upstream":
			continue
		}
		if !strings.HasPrefix(arg, "-") {
			if at == len(args) {
				at = i
			}
			continue
		}
		// The next argument is this option's value, even when it is "-h".
		if !strings.Contains(arg, "=") && i+1 < len(args) && !strings.HasPrefix(args[i+1], "--") {
			i++
		}
	}
	return at
}
