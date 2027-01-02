package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func dropInjected() {
	if list := os.Getenv("OPENCHAMBER_INJECTED_ENV"); list != "" {
		for _, name := range strings.Split(list, ",") {
			if name != "" && !strings.ContainsRune(name, '=') {
				os.Unsetenv(name)
			}
		}
	}
	os.Unsetenv("OPENCHAMBER_INJECTED_ENV")
	os.Unsetenv("OPENCHAMBER_CLI_PROGRAM")
}

func parseHiddenPort(raw string) int {
	trimmed := strings.TrimSpace(raw)
	fail := func(message string) int {
		printFailure(message)
		os.Exit(2)
		return 0
	}
	if trimmed == "" || (trimmed[0] == '-' && (len(trimmed) == 1 || strings.Trim(trimmed[1:], "0123456789") != "")) {
		return fail("Missing value for --port.")
	}
	start := 0
	if trimmed[0] == '-' {
		start = 1
	}
	if start == len(trimmed) || strings.Trim(trimmed[start:], "0123456789") != "" {
		return fail("Invalid port value: " + raw)
	}
	n, err := strconv.Atoi(trimmed)
	if err != nil {
		return fail("Invalid port value: " + raw)
	}
	if n < 1 || n > 65535 {
		return fail(fmt.Sprintf("Invalid port value: %d", n))
	}
	return n
}

func stdoutIsPipe() bool {
	kind, err := windows.GetFileType(windows.Handle(os.Stdout.Fd()))
	return err == nil && kind == windows.FILE_TYPE_PIPE
}

type ownerRow struct {
	Port       int    `json:"port"`
	PID        int    `json:"pid"`
	Address    string `json:"address"`
	Identity   string `json:"identity"`
	Protected  bool   `json:"protected,omitempty"`
	Host       string `json:"host,omitempty"`
	LaunchMode string `json:"launchMode,omitempty"`
}

func sessionOwners(port int) int {
	live, err := owners(context.Background(), port)
	if err != nil {
		printFailure(err.Error())
		return 1
	}
	sort.Slice(live, func(a, b int) bool { return live[a].Port < live[b].Port })
	rows := make([]ownerRow, 0, len(live))
	for _, entry := range live {
		rows = append(rows, ownerRow{Port: entry.Port, PID: entry.PID, Address: entry.address(),
			Identity: entry.Identity, Protected: entry.Protected, Host: entry.Host, LaunchMode: entry.LaunchMode})
	}
	raw, err := json.Marshal(rows)
	if err != nil {
		printFailure("Cannot encode local instances.")
		return 1
	}
	os.Stdout.Write(append(raw, '\n'))
	return 0
}

func launchPasswordCommand(port int) int {
	password, _, found := discoveredPassword(port)
	if !found || password == "" {
		return 1
	}
	os.Stdout.WriteString(password)
	return 0
}

func launchSettingsCommand(port int) int {
	i, err := locate()
	if err != nil {
		printFailure(err.Error())
		return 1
	}
	live, err := i.loadLive(false)
	if err != nil {
		printFailure(err.Error())
		return 1
	}
	defer func() {
		for _, entry := range live {
			entry.Close()
		}
	}()
	nativePorts := map[int]bool{}
	for _, entry := range live {
		nativePorts[entry.Port] = true
		if entry.Port != port {
			continue
		}
		s, err := entry.locator.recover(entry.handle, i.profile)
		if err != nil {
			if entry.Protected {
				return 3
			}
			printFailure("Cannot read local launch settings.")
			return 1
		}
		password := s.Password
		if password == "" && s.File != "" {
			if raw, err := readPasswordFile(s.File); err == nil {
				password = raw
			}
		}
		if entry.Protected && s.File == "" && password == "" {
			return 3
		}
		os.Stdout.Write(formatLaunchSettings(localSettings, keptLaunch{
			Values:        s.Settings,
			IncludeValues: true,
			PasswordFile:  s.File,
			Password:      password,
			HasPassword:   password != "",
			Directory:     s.Directory,
			ApiOnly:       s.ApiOnly,
		}))
		return 0
	}
	for _, entry := range loadLegacy(i, nativePorts) {
		if entry.Port != port || entry.legacy == nil {
			continue
		}
		rec := entry.legacy
		includeValues := rec.LaunchEnv != nil
		passwordFile := ""
		directory := ""
		if includeValues {
			if file, ok := rec.LaunchEnv["OPENCHAMBER_UI_PASSWORD_FILE"]; ok && strings.TrimSpace(file) != "" {
				passwordFile = file
			}
			directory = rec.LaunchEnv["OPENCHAMBER_LOCAL_DIRECTORY"]
		}
		password := rec.UiPassword
		if entry.Protected && passwordFile == "" && password == "" {
			return 3
		}
		os.Stdout.Write(formatLaunchSettings(localSettings, keptLaunch{
			Values:        rec.LaunchEnv,
			IncludeValues: includeValues,
			PasswordFile:  passwordFile,
			Password:      password,
			HasPassword:   password != "",
			Directory:     directory,
			ApiOnly:       rec.ApiOnly,
		}))
		return 0
	}
	return 1
}

func companionProgram() (path, program string, err error) {
	raw, err := os.Executable()
	if err != nil {
		return "", "", err
	}
	program = filepath.ToSlash(raw)
	resolved, err := realExecutable()
	if err != nil {
		return "", "", err
	}
	root := filepath.Dir(filepath.Dir(resolved))
	return filepath.Join(root, "libexec", "oc-cli-commands.exe"), program, nil
}

func companionEnvironment(pairs ...[2]string) []string {
	env := make([]string, 0, len(os.Environ())+len(pairs))
outer:
	for _, entry := range os.Environ() {
		name, _, _ := strings.Cut(entry, "=")
		if strings.EqualFold(name, "OPENCHAMBER_CLI_PROGRAM") || strings.EqualFold(name, "OPENCHAMBER_CLI_ARGUMENTS_FD") {
			continue
		}
		for _, pair := range pairs {
			if strings.EqualFold(name, pair[0]) {
				continue outer
			}
		}
		env = append(env, entry)
	}
	for _, pair := range pairs {
		env = append(env, pair[0]+"="+pair[1])
	}
	return env
}

func ignoreInterrupt() func() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt)
	done := make(chan struct{})
	go func() {
		for {
			select {
			case <-ch:
			case <-done:
				return
			}
		}
	}()
	return func() {
		signal.Stop(ch)
		close(done)
	}
}

func companionExitCode(err error) int {
	if err == nil {
		return 0
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return exitErr.ExitCode()
	}
	printFailure("Cannot start the command program: " + err.Error())
	return 1
}

func runCompanionDirect(args []string) int {
	path, program, err := companionProgram()
	if err != nil {
		printFailure("Cannot locate native CLI")
		return 1
	}
	cmd := exec.Command(path, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	cmd.Env = companionEnvironment([2]string{"OPENCHAMBER_CLI_PROGRAM", program})
	stop := ignoreInterrupt()
	err = cmd.Run()
	stop()
	return companionExitCode(err)
}

func runCompanionGate(args []string) ([]byte, int) {
	path, program, err := companionProgram()
	if err != nil {
		printFailure("Cannot locate native CLI")
		return nil, 1
	}
	var read, write windows.Handle
	sa := windows.SecurityAttributes{
		Length:        uint32(unsafe.Sizeof(windows.SecurityAttributes{})),
		InheritHandle: 1,
	}
	if err := windows.CreatePipe(&read, &write, &sa, 0); err != nil {
		printFailure("Cannot prepare the command program")
		return nil, 1
	}
	readFile := os.NewFile(uintptr(read), "arguments")
	if err := windows.SetHandleInformation(read, windows.HANDLE_FLAG_INHERIT, 0); err != nil {
		windows.CloseHandle(write)
		readFile.Close()
		printFailure("Cannot prepare the command program")
		return nil, 1
	}
	cmd := exec.Command(path, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	cmd.Env = companionEnvironment(
		[2]string{"OPENCHAMBER_CLI_PROGRAM", program},
		[2]string{"OPENCHAMBER_CLI_ARGUMENTS_FD", strconv.FormatUint(uint64(write), 10)},
	)
	cmd.SysProcAttr = &syscall.SysProcAttr{AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(write)}}
	stop := ignoreInterrupt()
	err = cmd.Start()
	if err != nil {
		windows.CloseHandle(write)
		readFile.Close()
		stop()
		printFailure("Cannot start the command program: " + err.Error())
		return nil, 1
	}
	windows.CloseHandle(write)
	raw, _ := io.ReadAll(readFile)
	readFile.Close()
	waitErr := cmd.Wait()
	stop()
	code := companionExitCode(waitErr)
	return raw, code
}

func companion() {
	dropInjected()
	args := os.Args[1:]
	if (len(os.Args) == 2 || len(os.Args) == 3) && len(args) > 0 && args[0] == "--session-owners" {
		port := 0
		if len(args) == 2 {
			port = parseHiddenPort(args[1])
		}
		os.Exit(sessionOwners(port))
	}
	settings := len(os.Args) == 3 && len(args) == 2 && args[0] == "--launch-settings"
	password := len(os.Args) == 3 && len(args) == 2 && args[0] == "--launch-password"
	if settings || password {
		port := parseHiddenPort(args[1])
		if !stdoutIsPipe() {
			printFailure("This is not a command")
			os.Exit(1)
		}
		if settings {
			os.Exit(launchSettingsCommand(port))
		}
		os.Exit(launchPasswordCommand(port))
	}
	if plainForm(args) {
		return
	}
	if companionDirect(args) {
		os.Exit(runCompanionDirect(args))
	}
	raw, code := runCompanionGate(args)
	if len(raw) == 0 || code != 0 {
		os.Exit(code)
	}
	os.Args = append([]string{os.Args[0]}, splitZeroList(raw)...)
}
