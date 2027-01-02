// Stage a direct image from a fresh link and a verified Windows SDK.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"debug/pe"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

func must(err error) {
	if err != nil {
		panic(err)
	}
}
func read[T any](v T, err error) T { must(err); return v }
func require(ok bool, reason string) {
	if !ok {
		panic(reason)
	}
}
func sum(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func entry(z *zip.Reader, name string) []byte {
	f := read(z.Open(name))
	defer f.Close()
	return read(io.ReadAll(f))
}

func imports(path string) map[string][]string {
	text := string(read(exec.Command("llvm-readobj-18", "--coff-imports", path).Output()))
	require(!strings.Contains(text, "DelayImport {"), "expected PE without delayed imports")
	result := map[string][]string{}
	for _, block := range regexp.MustCompile(`(?ms)^Import \{\n(.*?)^\}`).FindAllStringSubmatch(text, -1) {
		dll := strings.ToLower(regexp.MustCompile(`(?m)^  Name: (\S+)$`).FindStringSubmatch(block[1])[1])
		symbols := regexp.MustCompile(`(?m)^  Symbol: (.*?) \((\d+)\)$`).FindAllStringSubmatch(block[1], -1)
		require(len(symbols) > 0 && len(symbols) == strings.Count(block[1], "  Symbol: "), "cannot verify imports: "+dll)
		for _, s := range symbols {
			key := "Name: " + s[1]
			if s[1] == "" {
				key = "Ordinal: " + s[2]
			}
			result[dll] = append(result[dll], key)
		}
	}
	require(len(result) > 0, "no PE imports")
	return result
}

// The parts of the UCRT in every Windows 10, so also in 1803, the oldest one the server runs on.
var ucrt = []string{"conio", "convert", "environment", "filesystem", "heap", "locale", "math", "multibyte",
	"private", "process", "runtime", "stdio", "string", "time", "utility"}

func linked(native *zip.Reader, scratch, path string) []byte {
	image := read(os.ReadFile(path))
	require(bytes.Contains(image, []byte(">UTF-8</activeCodePage>")), "missing UTF-8 manifest")
	ref := scratch + "/reference.exe"
	must(os.WriteFile(ref, entry(native, "server/server.exe"), 0600))
	previous := imports(ref)
	// Both targets share the approved system imports. OpenSSL's library has the architecture in its name.
	if _, err := fs.Stat(native, "server/libcrypto-3-arm64.dll"); err == nil {
		previous["libcrypto-3-arm64.dll"] = previous["libcrypto-3-x64.dll"]
		delete(previous, "libcrypto-3-x64.dll")
	}
	must(os.WriteFile(scratch+"/server.exe", image, 0600))
	imported := imports(scratch + "/server.exe")
	// Windows lists running dev servers with the system IP Helper API.
	if imported["iphlpapi.dll"] != nil && previous["iphlpapi.dll"] == nil {
		previous["iphlpapi.dll"] = []string{}
	}
	for dll, symbols := range imported {
		if part, ok := strings.CutPrefix(dll, "api-ms-win-crt-"); ok && slices.Contains(ucrt, strings.TrimSuffix(part, "-l1-1-0.dll")) {
			continue
		}
		require(previous[dll] != nil && filepath.Base(dll) == dll, "unexpected Windows dependency: "+dll)
		if _, err := fs.Stat(native, "server/"+dll); os.IsNotExist(err) {
			continue
		}
		file := scratch + "/" + dll
		must(os.WriteFile(file, entry(native, "server/"+dll), 0600))
		exports := string(read(exec.Command("llvm-readobj-18", "--coff-exports", file).Output()))
		for _, key := range symbols {
			require(strings.Contains(exports, "\n  "+key+"\n"), dll+" missing "+key)
		}
	}
	return image
}

func pack(arch, kit, ui, bin, out string) {
	machine := map[string]uint16{"x64": pe.IMAGE_FILE_MACHINE_AMD64, "arm64": pe.IMAGE_FILE_MACHINE_ARM64}[arch]
	require(machine != 0, "expected x64 or arm64")
	pin := "OC_WINDOWS_" + strings.ToUpper(arch) + "_KIT_SHA256"
	kitDigest, provided := os.LookupEnv(pin)
	if !provided && arch == "x64" {
		// Local builds with the original sealed x64 SDK have one fixed digest.
		kitDigest = "2e2a70539e48b4a839467021fe526cc88e38c41e7adb3d742586d3dcf33497d6"
	}
	require(len(kitDigest) == 64, "missing or invalid "+pin)
	scratch := read(os.MkdirTemp(filepath.Dir(out), ".windows-"))
	defer os.RemoveAll(scratch)
	data := read(os.ReadFile(kit))
	require(sum(data) == kitDigest, "unexpected Windows link kit SHA256")
	native := read(zip.NewReader(bytes.NewReader(data), int64(len(data))))
	root := scratch + "/direct"
	hashes := map[string]string{}
	seen := map[string]bool{}
	reserved := regexp.MustCompile(`(?i)^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)|[\\:*?"<>|\x00-\x1f]|[ .]$`)
	add := func(name string, body []byte) {
		require(fs.ValidPath(name), "bad entry path")
		for _, part := range strings.Split(name, "/") {
			require(!reserved.MatchString(part), "unsupported Windows path: "+name)
		}
		key := strings.ToUpper(name)
		require(!seen[key], "duplicate Windows path: "+name)
		seen[key] = true
		mode := fs.FileMode(0644)
		if strings.HasSuffix(key, ".EXE") || strings.HasSuffix(key, ".DLL") {
			file := read(pe.NewFile(bytes.NewReader(body)))
			require(file.Machine == machine, "wrong Windows architecture: "+name)
			must(file.Close())
			mode = 0755
		}
		must(os.MkdirAll(filepath.Dir(root+"/"+name), 0755))
		must(os.WriteFile(root+"/"+name, body, mode))
		hashes[name] = sum(body)
	}
	image := linked(native, scratch, bin+"/server.exe")
	vm := read(os.ReadFile(bin + "/oc-workflow-vm.exe"))
	vmPin := sha256.Sum256(vm)
	require(bytes.Contains(image, vmPin[:]), "workflow VM differs from server pin")
	add("libexec/server.exe", image)
	add("libexec/oc-workflow-vm.exe", vm)
	launcher := read(os.ReadFile(bin + "/openchamber-server.exe"))
	add("bin/openchamber-server.exe", launcher)
	add("libexec/opencode-server/launch.exe", launcher)
	names := []string{}
	for _, file := range native.File {
		n := file.Name
		if !file.FileInfo().IsDir() && (strings.HasPrefix(n, "data/espeak-ng-data/") || strings.HasPrefix(n, "server/") && strings.HasSuffix(n, ".dll")) {
			names = append(names, n)
		}
	}
	slices.Sort(names)
	for _, n := range names {
		add(strings.Replace(n, "server/", "libexec/", 1), entry(native, n))
	}
	var actual []string
	must(filepath.WalkDir(filepath.Join(ui, "dist"), func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		require(!reserved.MatchString(d.Name()), "unsupported Windows path: "+path)
		if d.IsDir() {
			return nil
		}
		require(d.Type().IsRegular(), "expected regular file: "+path)
		name := read(filepath.Rel(ui, path))
		add(name, read(os.ReadFile(path)))
		actual = append(actual, hashes[name]+"  "+name)
		return nil
	}))
	for _, n := range []string{"index.html", "mini-chat.html", "mobile.html", "sw.js", "share-document.js"} {
		digest := hashes["dist/"+n]
		require(digest != "" && digest != sum(nil), "missing or empty UI entry: "+n)
	}
	manifest := read(os.ReadFile(ui + "/ui-dist.sha256"))
	expected := strings.Split(strings.TrimSuffix(string(manifest), "\n"), "\n")
	slices.Sort(actual)
	slices.Sort(expected)
	require(slices.Equal(actual, expected), "UI files differ from ui-dist.sha256")
	{
		index := false
		for _, pin := range regexp.MustCompile(`\|([A-Za-z0-9_./-]+):([a-f0-9]{64})`).FindAllSubmatch(image, -1) {
			name := string(pin[1])
			index = index || name == "index.html"
			require(hashes["dist/"+name] == string(pin[2]), "server UI mismatch: "+name)
		}
		require(index, "missing UI pins")
	}
	add("ui-server.sha256", append([]byte(hashes["libexec/server.exe"]+"  libexec/server.exe\n"), manifest...))
	for name, digest := range hashes {
		require(sum(read(os.ReadFile(root+"/"+name))) == digest, "stage verification failed: "+name)
	}
	_, err := os.Lstat(out)
	require(os.IsNotExist(err), "output already exists")
	must(os.Rename(root, out))
}

func main() {
	defer func() {
		if err := recover(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	}()
	require(len(os.Args) == 6, "usage: pack ARCH WINDOWS-CHECKS.zip UI-ROOT LINK-DIR NEW-STAGE")
	pack(os.Args[1], os.Args[2], os.Args[3], os.Args[4], os.Args[5])
}
