package main

import (
	"archive/tar"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type formula struct {
	Name     string
	Revision int
	Versions struct{ Stable string }
	Bottle   struct {
		Stable struct {
			Files map[string]struct{ SHA256 string }
		}
	}
}

func (in inputs) unpack() map[string]string {
	raw := read(in.info)
	var list []formula
	if strings.HasPrefix(strings.TrimSpace(string(raw)), "[") {
		list = decode[[]formula](raw)
	} else {
		list = decode[struct{ Formulae []formula }](raw).Formulae
	}
	held := map[string]string{}
	for _, path := range files(in.bottles) {
		held[sha(read(path))] = path
	}
	used := map[string]string{}
	for _, f := range list {
		version := f.Versions.Stable
		if f.Revision != 0 {
			version += "_" + strconv.Itoa(f.Revision)
		}
		digest := f.Bottle.Stable.Files[in.tag].SHA256
		need(held[digest] != "", "missing bottle for "+f.Name)
		home := f.Name + "/" + version
		prefix := in.brew + "/Cellar/" + home
		links := map[string]string{}
		untar(read(held[digest]), func(h *tar.Header, r io.Reader) {
			need(h.Name == f.Name || h.Name == home || strings.HasPrefix(h.Name, home+"/"), "unexpected bottle path: "+h.Name)
			parts := strings.Split(h.Name, "/")
			if len(parts) < 4 || parts[2] != "lib" && parts[2] != "include" {
				return
			}
			path := in.brew + "/Cellar/" + h.Name
			switch h.Typeflag {
			case tar.TypeReg:
				put(path, get(io.ReadAll(r)), 0600)
			case tar.TypeSymlink:
				if !filepath.IsAbs(h.Linkname) && strings.HasPrefix(filepath.Join(filepath.Dir(path), h.Linkname), prefix+"/") {
					links[path] = h.Linkname
				}
			case tar.TypeDir:
			default:
				panic("unexpected bottle entry: " + path)
			}
		})
		for path, target := range links {
			check(os.MkdirAll(filepath.Dir(path), 0700))
			check(os.Symlink(target, path))
		}
		need(get(os.Stat(prefix+"/lib")).IsDir(), "missing bottle libraries")
		check(os.MkdirAll(in.brew+"/opt", 0700))
		check(os.Symlink(prefix, in.brew+"/opt/"+f.Name))
		used[f.Name+" "+version] = digest
		delete(held, digest)
	}
	need(len(held) == 0, "unmatched bottles")
	return used
}

func (in inputs) resolve(dep, path, real string, im image) string {
	inside := func(name string) string {
		for mark, prefix := range map[string]string{"@@HOMEBREW_CELLAR@@/": in.brew + "/Cellar", "@@HOMEBREW_PREFIX@@/": in.brew, "/opt/homebrew/": in.brew, "/usr/local/": in.brew} {
			if rel, ok := strings.CutPrefix(name, mark); ok {
				return filepath.Join(prefix, rel)
			}
		}
		return name
	}
	if filepath.IsAbs(dep) || strings.HasPrefix(dep, "@@") {
		return inside(dep)
	}
	if rel, ok := strings.CutPrefix(dep, "@loader_path/"); ok {
		return filepath.Join(filepath.Dir(real), rel)
	}
	spots := []string{filepath.Dir(path), filepath.Dir(real)}
	for _, r := range im.paths {
		spots = append(spots, inside(strings.ReplaceAll(r, "@loader_path", filepath.Dir(real))))
	}
	for _, dir := range spots {
		candidate := filepath.Join(dir, filepath.Base(dep))
		if exists(candidate) {
			return candidate
		}
	}
	panic(real + " needs " + dep)
}

func (in inputs) bundle(roots map[string]string, lib string) map[string]string {
	chosen, sources := map[string]string{}, map[string]string{}
	var pending []string
	add := func(path, name string) string {
		real := get(filepath.EvalSymlinks(path))
		if found := chosen[real]; found != "" {
			return found
		}
		need(sources[name] == "", "duplicate library: "+name)
		chosen[real], sources[name] = name, real
		pending = append(pending, path)
		return name
	}
	for _, name := range slices.Sorted(maps.Keys(roots)) {
		add(roots[name], "lib"+name+".dylib")
	}
	for len(pending) > 0 {
		path := pending[0]
		pending = pending[1:]
		real := get(filepath.EvalSymlinks(path))
		name := chosen[real]
		im := inspect(read(real))
		need(im.id != "", "not a dylib: "+real)
		out := lib + "/" + name
		put(out, im.data, 0700)
		edits := []string{"-id", "@rpath/" + name}
		for _, dep := range slices.Sorted(maps.Keys(im.deps)) {
			if system(dep) {
				continue
			}
			target := in.resolve(dep, path, real, im)
			base := filepath.Base(dep)
			if base != "libcrypto.4.dylib" {
				base = regexp.MustCompile(`(\.\d+)+\.dylib$`).ReplaceAllString(base, ".dylib")
			}
			edits = append(edits, "-change", dep, "@rpath/"+add(target, base))
		}
		for i, r := range im.paths {
			if !slices.Contains(im.paths[:i], r) {
				edits = append(edits, "-delete_rpath", r)
			}
		}
		run(in.rename, append(edits, out)...)
		if in.sign != "" {
			run(in.sign, "--force", "--sign", "-", out)
		}
		check(os.Chmod(out, 0600))
		done := inspect(read(out))
		need(done.id == "@rpath/"+name && len(done.paths) == 0, "failed rewrite: "+name)
		for dep := range done.deps {
			need(system(dep) || strings.HasPrefix(dep, "@rpath/"), "unexpected rewritten library: "+dep)
		}
	}
	return sources
}

func (in inputs) native(out string) {
	need(in.voice != "" && (in.bottles == "") == (in.info == ""), "expected --voice, and --bottles together with --bottle-info")
	given := 0
	for _, from := range []string{in.libs, in.brew, in.bottles} {
		if from != "" {
			given++
		}
	}
	need(given == 1, "expected one of --libs, --brew and --bottles")
	bottles := map[string]string{}
	if in.bottles != "" {
		in.brew = out + "/prefix"
		bottles = in.unpack()
		defer os.RemoveAll(in.brew)
	}
	if in.libs != "" {
		in.libs = get(filepath.EvalSymlinks(get(filepath.Abs(in.libs))))
	} else {
		in.brew = get(filepath.EvalSymlinks(get(filepath.Abs(in.brew))))
	}
	native, stage := out+"/native", out+"/stage"
	lib, include := native+"/lib", native+"/include"
	roots, releases := map[string]string{}, map[string]string{}
	for _, pkg := range []struct{ name, formula, headers string }{
		{"crypto", "openssl@3", "openssl"}, {"git2", "libgit2", "git2.h git2"}, {"sodium", "libsodium", "sodium.h sodium"}, {"icuuc", "icu4c", "unicode"}, {"icui18n", "icu4c", ""},
	} {
		root := in.brew + "/opt/" + pkg.formula
		if in.libs != "" {
			root = in.libs
		} else if pkg.formula == "icu4c" {
			newest := 0
			for _, candidate := range get(filepath.Glob(root + "@*")) {
				n, err := strconv.Atoi(strings.TrimPrefix(filepath.Base(candidate), "icu4c@"))
				if err == nil && n > newest && exists(candidate+"/lib") {
					root = candidate
					newest = n
				}
			}
			need(newest > 0, "missing versioned ICU")
		}
		roots[pkg.name] = root + "/lib/lib" + pkg.name + ".dylib"
		releases[pkg.name] = strings.Split(filepath.Base(get(filepath.EvalSymlinks(root))), "_")[0]
		for _, name := range strings.Fields(pkg.headers) {
			for _, path := range files(root + "/include/" + name) {
				put(include+"/"+get(filepath.Rel(root+"/include", path)), read(path), 0600)
			}
		}
	}
	if in.libs != "" {
		clear(releases)
		names := map[string]string{"openssl": "crypto ssl", "libgit2": "git2", "libssh2": "ssh2", "libsodium": "sodium", "icu": "icuuc icui18n icudata", "pcre2": "pcre2-8", "libzlib": "z", "libiconv": "iconv"}
		for row := range strings.Lines(string(read(in.libs + "/versions"))) {
			fields := strings.Fields(row)
			for _, name := range strings.Fields(names[fields[0]]) {
				releases[name] = fields[1]
			}
		}
	}
	data, proof := in.payload(sherpa)
	defer os.RemoveAll(stage)
	for rel, raw := range data {
		if strings.HasSuffix(rel, ".dylib") {
			put(stage+"/"+rel, raw, 0600)
		}
	}
	roots["sherpa-onnx-c-api"] = stage + "/libsherpa-onnx-c-api.dylib"
	releases["sherpa-onnx-c-api"], releases["onnxruntime"] = "2.0.4", "2.0.4"
	sources := in.bundle(roots, lib)
	need(sources["libonnxruntime.dylib"] != "", "Sherpa does not use onnxruntime")
	target := uint32(supported)
	for _, path := range files(lib) {
		target = max(target, inspect(read(path)).target)
	}
	if !in.noVoice {
		buildVoice(in.voice, include, lib, floor(target))
	}
	libs := map[string]library{}
	for _, path := range files(lib) {
		im := inspect(read(path))
		name := filepath.Base(path)
		release := releases[strings.TrimSuffix(strings.TrimPrefix(name, "lib"), ".dylib")]
		if release == "" {
			release = "1"
			if m := regexp.MustCompile(`/Cellar/[^/]+/([^/]+)/`).FindStringSubmatch(sources[name]); m != nil {
				release = strings.Split(m[1], "_")[0]
			}
		}
		libs[name] = library{release, version(im.current), version(im.compat)}
	}
	record := metadata{"macos": floor(target), "libraries": libs, "sources": sources, "sherpa": proof, "bottles": bottles, "sha256": hashes(native)}
	if exists(out + "/bun") {
		record["bun"] = sha(read(out + "/bun"))
	}
	writeReceipt(out+"/native.json", record)
	fmt.Println("Kit needs macOS", floor(target), "or newer")
}
