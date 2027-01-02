package main

import (
	"debug/macho"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"syscall"
)

var direct = strings.Fields("crypto git2 sodium icuuc icui18n sherpa-onnx-c-api oc_kokoro")
var voiceLibs = strings.Fields("oc_espeak oc_piper onnxruntime")
var link = append([]string{"m", "pthread", "sqlite3"}, direct...)
var headers = strings.Fields(`git2.h git2/sys/repository.h git2/sys/transport.h
 openssl/bn.h openssl/core_names.h openssl/evp.h openssl/param_build.h openssl/params.h openssl/rand.h openssl/sha.h
 sherpa-onnx/c-api/c-api.h unicode/ucal.h unicode/ucasemap.h unicode/uchar.h unicode/ucol.h unicode/uidna.h unicode/unorm2.h unicode/ustring.h`)

func inventory() {
	capture := func(expr, s string) []string {
		var out []string
		for _, m := range regexp.MustCompile(expr).FindAllStringSubmatch(s, -1) {
			out = append(out, m[1])
		}
		return out
	}
	quoted := `"([^"]+)"`
	patterns := capture(quoted, capture(`members:\s*\[([^]]+)]`, string(read("workspace.blood")))[0])
	packages := map[string]string{}
	for _, pattern := range append([]string{".blood/pkgs/*"}, patterns...) {
		for _, path := range get(filepath.Glob(pattern + "/package.blood")) {
			text := regexp.MustCompile(`//.*`).ReplaceAllString(string(read(path)), "")
			text = regexp.MustCompile(`\b(?:windows|linux):\s*Link\s*\{[^}]*}`).ReplaceAllString(text, "")
			name := capture(`\bname:\s*"([^"]+)"`, text)[0]
			need(packages[name] == "" || path == "domains/http/package.blood", "duplicate package: "+name)
			packages[name] = regexp.MustCompile(`(?s)test_deps:\s*\[.*?\](\s*(?:\w+:|}))`).ReplaceAllString(text, "$1")
		}
	}
	seen := map[string]bool{}
	libs := map[string][]string{}
	pending := []string{"server"}
	for len(pending) > 0 {
		name := pending[0]
		pending = pending[1:]
		if seen[name] {
			continue
		}
		seen[name] = true
		text := packages[name]
		need(text != "", "missing package: "+name)
		pending = append(pending, capture(`Dep\s*\{\s*name:\s*"([^"]+)"`, text)...)
		for _, group := range capture(`\blibs:\s*\[([^]]*)]`, text) {
			for _, lib := range capture(quoted, group) {
				libs[lib] = append(libs[lib], name)
			}
		}
	}
	actual := slices.Sorted(maps.Keys(libs))
	// Built with the server and linked statically, so the kit carries no dylib for them.
	expected := append(slices.Clone(link), "anomaly_awslc_crypto", "anomaly_awslc_ssl", "ocgittransport")
	slices.Sort(expected)
	need(slices.Equal(actual, expected), fmt.Sprint("OFF library list changed: ", actual))
	for _, lib := range actual {
		slices.Sort(libs[lib])
		fmt.Fprintln(os.Stderr, lib, strings.Join(libs[lib], " "))
	}
	fmt.Fprintln(os.Stderr, "Voice runtime dependencies:", strings.Join(voiceLibs, " "))
	fmt.Fprintln(os.Stderr, "On demand only: sherpa-onnx-parakeet-uk-v3-int8-8edc8db7, kokoro-v1_0, espeak-ng-data")
}

type library struct {
	Release       string `json:"release"`
	Current       string `json:"current"`
	Compatibility string `json:"compatibility"`
}
type receipt struct {
	MacOS     string             `json:"macos"`
	Libraries map[string]library `json:"libraries"`
	SHA       map[string]string  `json:"sha256"`
}

func regular(path string) {
	info := get(os.Stat(path))
	need(filepath.IsAbs(path) && get(filepath.EvalSymlinks(path)) == path && info.Mode().IsRegular() && info.Size() > 0 && info.Sys().(*syscall.Stat_t).Nlink == 1, "expected private regular file: "+path)
}
func verify(root, lock, expected string) receipt {
	regular(lock)
	raw := read(lock)
	need(sha(raw) == expected, "untrusted receipt")
	r := decode[receipt](raw)
	need(filepath.IsAbs(root) && get(filepath.EvalSymlinks(root)) == root && get(os.Stat(root)).IsDir(), "invalid kit")
	for _, lib := range append(slices.Clone(direct), voiceLibs...) {
		_, ok := r.Libraries["lib"+lib+".dylib"]
		need(ok, "missing required library: "+lib)
	}
	for _, name := range headers {
		need(r.SHA["include/"+name] != "", "missing header: "+name)
	}
	count, libs := 0, 0
	for _, path := range files(root) {
		regular(path)
		rel := get(filepath.Rel(root, path))
		if !strings.HasPrefix(rel, "include/") {
			_, ok := r.Libraries[filepath.Base(rel)]
			need(ok && regexp.MustCompile(`^lib/lib[\w.+-]+\.dylib$`).MatchString(rel), "unexpected kit entry: "+rel)
			libs++
		}
		need(sha(read(path)) == r.SHA[rel], "unlisted or changed input: "+rel)
		count++
	}
	need(count == len(r.SHA) && libs == len(r.Libraries), "incomplete kit")
	return r
}
func checkLibrary(name string, im image, meta library) {
	need(im.kind == macho.TypeDylib && im.id == "@rpath/"+name && version(im.current) == meta.Current && version(im.compat) == meta.Compatibility, "unexpected identity: "+name)
	need(regexp.MustCompile(`^[0-9][a-zA-Z0-9.+_-]*$`).MatchString(meta.Release), "missing release")
	switch name {
	case "libcrypto.dylib":
		need(strings.HasPrefix(meta.Release, "3."), "expected OpenSSL 3")
	case "libcrypto.4.dylib":
		need(strings.HasPrefix(meta.Current, "4."), "expected OpenSSL 4")
	case "libsherpa-onnx-c-api.dylib":
		need(meta.Release == "2.0.4", "expected Sherpa 2.0.4")
	}
}
func accept(root, lock, expected string) {
	r := verify(root, lock, expected)
	target := parseVersion(r.MacOS)
	// The Nix package takes the libraries and the macOS limit of its own channel.
	need(target == supported || os.Getenv("OC_NIX_SDK_VERSION") != "" && target > supported, "the app supports macOS "+floor(supported)+", the libraries need "+r.MacOS)
	need(runtime.GOOS == "darwin" && runtime.GOARCH == "arm64" && os.Getuid() != 0, "requires disposable Apple silicon VM")
	sdk := func(name string) string {
		if version := os.Getenv("OC_NIX_SDK_VERSION"); version != "" {
			if name == "--show-sdk-version" {
				return version
			}
			return os.Getenv("SDKROOT")
		}
		return run("/usr/bin/xcrun", "--sdk", "macosx", name)
	}
	need(parseVersion(sdk("--show-sdk-version")) >= target && parseVersion(run("/usr/bin/sw_vers", "-productVersion")) >= target, "kit requires newer macOS or SDK")
	images := map[string]image{}
	for name, meta := range r.Libraries {
		im := inspect(read(root + "/lib/" + name))
		need(im.target <= target, "invalid macOS target")
		checkLibrary(name, im, meta)
		images[name] = im
	}
	closure(images)
	var src strings.Builder
	for _, name := range append(slices.Clone(headers), "sqlite3.h", "math.h", "pthread.h") {
		fmt.Fprintf(&src, "#include <%s>\n", name)
	}
	src.WriteString(`#if OPENSSL_VERSION_MAJOR != 3
#error OpenSSL 3 required
#endif
void *refs[] = {(void *)EVP_MD_fetch, (void *)git_libgit2_init, (void *)ucal_open, (void *)uidna_openUTS46, (void *)sqlite3_open};
int main(void) { return 0; }
`)
	tmp := get(os.MkdirTemp("", "probe-"))
	defer os.RemoveAll(tmp)
	args := []string{"--sdk", "macosx", "clang", "-target", appleArch + "-apple-macos" + r.MacOS, "-isysroot", sdk("--show-sdk-path"), "-I", root + "/include", "-L", root + "/lib", "-x", "c", "-", "server/params.c", "-o", tmp + "/probe"}
	for _, lib := range link {
		args = append(args, "-l"+lib)
	}
	symbols := strings.Fields("sodium_init crypto_hash_sha256 sodium_memcmp SherpaOnnxGetVersionStr")
	for path, expr := range map[string]string{"server/params.c": `\b(SherpaOnnx\w+)\(`, "server/sherpa_native.blood": `= "(oc_kokoro_\w+)"`} {
		for _, m := range regexp.MustCompile(expr).FindAllStringSubmatch(string(read(path)), -1) {
			symbols = append(symbols, m[1])
		}
	}
	for _, symbol := range symbols {
		args = append(args, "-Wl,-u,_"+symbol)
	}
	if os.Getenv("OC_NIX_SDK_VERSION") != "" {
		command([]byte(src.String()), "clang", args[3:]...)
	} else {
		command([]byte(src.String()), "/usr/bin/xcrun", args...)
	}
	fmt.Println(r.MacOS)
}
