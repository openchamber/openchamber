package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

//go:embed deps.lock
var lock string

var npmArch = map[string]string{"arm64": "arm64", "x86_64": "x64"}[appleArch]
var sherpa = "sherpa-onnx-darwin-" + npmArch

const coreVersion = "2.7.0"
const pty = "@opencode/core/node_modules/bun-pty/rust-pty/target/release/librust_pty_arm64.dylib"

var core = []string{"@opencode/pty-darwin-arm64", "@parcel/watcher-darwin-arm64"}

type pin struct{ version, main, digest string }

func pinned(name string) pin {
	for row := range strings.Lines(lock) {
		fields := strings.Fields(row)
		if fields[0] == name {
			return pin{fields[1], fields[2], fields[3]}
		}
	}
	panic("missing pin: " + name)
}

func manifest(name string, raw []byte) {
	m := decode[struct {
		Name, Version string
		OS, CPU       []string
		Scripts       map[string]any
	}](raw)
	need(m.Name == name && m.Version == pinned(name).version && slices.Equal(m.OS, []string{"darwin"}) && slices.Equal(m.CPU, []string{npmArch}), "unexpected package: "+name)
	for _, key := range []string{"preinstall", "install", "postinstall"} {
		_, ok := m.Scripts[key]
		need(!ok, "install hook: "+name)
	}
}
func untar(data []byte, visit func(*tar.Header, io.Reader)) {
	gz := get(gzip.NewReader(bytes.NewReader(data)))
	defer gz.Close()
	reader := tar.NewReader(gz)
	for {
		h, err := reader.Next()
		if err == io.EOF {
			break
		}
		check(err)
		h.Name = strings.TrimSuffix(strings.TrimPrefix(h.Name, "./"), "/")
		need(fs.ValidPath(h.Name), "unexpected archive path: "+h.Name)
		visit(h, reader)
	}
}

type inputs struct {
	archives, npm, bun, checkout, app, brew, libs, voice, bottles, info, tag, rename, sign string
	coreOnly, noVoice                                                                      bool
}
type metadata map[string]any

func (in inputs) payload(name string) (map[string][]byte, metadata) {
	pin := pinned(name)
	sri := get(base64.StdEncoding.DecodeString(pin.digest))
	hex := fmt.Sprintf("%x", sri)
	var archives []string
	if in.archives != "" {
		archives = append(archives, in.archives+"/"+strings.ReplaceAll(strings.TrimPrefix(name, "@"), "/", "-")+"-"+pin.version+".tgz")
	}
	if in.npm != "" {
		archives = append(archives, in.npm+"/content-v2/sha512/"+hex[:2]+"/"+hex[2:4]+"/"+hex[4:])
	}
	data := map[string][]byte{}
	for _, path := range archives {
		if !exists(path) {
			continue
		}
		raw := read(path)
		digest := sha512.Sum512(raw)
		need(bytes.Equal(sri, digest[:]), "archive differs from bun.lock: "+path)
		untar(raw, func(h *tar.Header, r io.Reader) {
			need(h.Name == "package" || strings.HasPrefix(h.Name, "package/"), "unexpected package path")
			if h.Typeflag == tar.TypeDir {
				return
			}
			need(h.Typeflag == tar.TypeReg && h.Name != "package", "unexpected package entry")
			data[strings.TrimPrefix(h.Name, "package/")] = get(io.ReadAll(r))
		})
		manifest(name, data["package.json"])
		return data, metadata{"proof": "sri", "from": path}
	}
	slug := strings.ReplaceAll(name, "/", "+") + "@" + pin.version
	var trees, others, installed, witness []string
	if in.bun != "" {
		trees = append(trees, in.bun+"/"+name+"@"+pin.version+"@@@1")
	}
	if in.checkout != "" {
		trees = append(trees, in.checkout+"/node_modules/.bun/"+slug+"/node_modules/"+name, in.checkout+"/node_modules/"+name)
		e := in.checkout + "/packages/electron/"
		others = append(others, e+".cache/opencode-server/"+slug+"/package/"+pin.main, e+".cache/speech-native/"+name+"-"+pin.version+"/package/"+pin.main, e+"resources/opencode-server/assets/"+name+"/"+pin.main)
	}
	if in.app != "" {
		r := in.app + "/Contents/Resources/"
		others = append(others, r+"opencode-server/assets/"+name+"/"+pin.main, r+"app.asar.unpacked/node_modules/"+name+"/"+pin.main)
	}
	for _, tree := range trees {
		path := tree + "/package.json"
		if !exists(path) || decode[struct{ Version string }](read(path)).Version != pin.version {
			continue
		}
		root := get(filepath.EvalSymlinks(tree))
		copy := map[string][]byte{}
		for _, file := range files(root) {
			copy[get(filepath.Rel(root, file))] = read(file)
		}
		need(len(installed) == 0 || maps.EqualFunc(data, copy, bytes.Equal), "installed copies differ: "+name)
		data = copy
		installed = append(installed, tree)
	}
	need(len(installed) > 0, "no local package: "+name)
	manifest(name, data["package.json"])
	code := inspect(data[pin.main]).code
	for _, path := range others {
		if exists(path) {
			need(inspect(read(path)).code == code, "standalone differs: "+path)
			witness = append(witness, path)
		}
	}
	need(len(witness) > 0, "need original archive or independent copy: "+name)
	return data, metadata{"proof": "agreed", "from": installed, "standalone": witness}
}

func writeReceipt(path string, value metadata) {
	data := append(get(json.MarshalIndent(value, "", " ")), '\n')
	put(path, data, 0400)
	fmt.Println(sha(data), path)
}
func trustedCore(kit, digest string) []byte {
	lock := kit + "/core.json"
	need(get(os.Lstat(lock)).Mode().IsRegular(), "unexpected Core lock")
	data := read(lock)
	need(sha(data) == digest, "untrusted core.json")
	need(maps.Equal(hashes(kit+"/core"), decode[receipt](data).SHA), "changed Core kit")
	return data
}

func checkCore(modules string) {
	root := modules + "/@opencode/core"
	need(decode[struct{ Version string }](read(root+"/package.json")).Version == coreVersion, "Core version")
	need(get(os.Lstat(root+"/dist/instance.js")).Mode().IsRegular(), "Core instance")
	_, err := os.Lstat(root + "/dist/chunks/oc-turns.mjs")
	need(os.IsNotExist(err), "expected native turn book")
}

func installCore(modules, kit, digest string) {
	info := decode[struct {
		Packages map[string]struct{ Code string }
	}](trustedCore(kit, digest))
	need(filepath.IsAbs(modules) && get(filepath.EvalSymlinks(modules)) == modules && filepath.Base(modules) == "node_modules", "invalid modules root")
	checkCore(modules)
	need(sha(read(modules+"/"+pty)) == "280ee7412cf45bb77587fed9d757ec5826408b44fd27f136d69dd1a86f3b83fc", "bun-pty")
	need(len(info.Packages) == len(core), "unexpected Core package list")
	for _, name := range core {
		root := kit + "/core/" + name
		manifest(name, read(root+"/package.json"))
		need(inspect(read(root+"/"+pinned(name).main)).code == info.Packages[name].Code, "Core identity: "+name)
		check(filepath.WalkDir(modules, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			need(d.Name() != filepath.Base(name), "already present: "+path)
			return nil
		}))
	}
	check(os.CopyFS(modules, os.DirFS(kit+"/core")))
	for _, name := range core {
		check(os.Chmod(modules+"/"+name+"/"+pinned(name).main, 0700))
	}
	for _, name := range []string{"@parcel/watcher-linux-x64-glibc", "@opencode/pty-linux-x64-gnu"} {
		check(os.RemoveAll(modules + "/" + name))
	}
}
func collect(action string, args []string) {
	var in inputs
	flags := flag.NewFlagSet(action, flag.ExitOnError)
	for key, dest := range map[string]*string{"bun-cache": &in.bun, "npm-cache": &in.npm, "archives": &in.archives, "checkout": &in.checkout, "app": &in.app, "brew": &in.brew, "libs": &in.libs, "voice": &in.voice, "bottles": &in.bottles, "bottle-info": &in.info} {
		flags.StringVar(dest, key, "", "local path")
	}
	flags.StringVar(&in.tag, "bottle-tag", "arm64_golden_gate", "bottle tag")
	flags.StringVar(&in.rename, "install-name-tool", "/usr/bin/install_name_tool", "Mach-O editor")
	flags.StringVar(&in.sign, "codesign", "/usr/bin/codesign", "signer")
	targetBun := flags.String("target-bun", "", "Bun 1.4.5 executable for the workflow engine")
	flags.BoolVar(&in.coreOnly, "core-only", false, "only Core packages")
	flags.BoolVar(&in.noVoice, "no-voice-build", false, "inspect libraries without compiling adapters")
	if action == "native" {
		kit, digest := args[0], args[1]
		args = args[2:]
		raw := trustedCore(kit, digest)
		out := get(filepath.Abs(args[0]))
		check(flags.Parse(args[1:]))
		check(os.Mkdir(out, 0700))
		check(os.CopyFS(out+"/core", os.DirFS(kit+"/core")))
		put(out+"/core.json", raw, 0400)
		in.native(out)
		return
	}
	out := get(filepath.Abs(args[0]))
	check(flags.Parse(args[1:]))
	check(os.Mkdir(out, 0700))
	if action == "libraries" {
		bun := read(*targetBun)
		need(len(inspect(bun).data) == len(bun), "expected thin target Bun")
		put(out+"/bun", bun, 0700)
		in.native(out)
		return
	}
	packages := metadata{}
	for _, name := range core {
		data, proof := in.payload(name)
		pin := pinned(name)
		im := inspect(data[pin.main])
		proof["version"], proof["code"], proof["minos"] = pin.version, im.code, floor(im.target)
		packages[name] = proof
		for path, raw := range data {
			mode := os.FileMode(0600)
			if path == pin.main {
				mode = 0700
			}
			put(out+"/core/"+name+"/"+path, raw, mode)
		}
	}
	writeReceipt(out+"/core.json", metadata{"packages": packages, "sha256": hashes(out + "/core")})
	if !in.coreOnly {
		in.native(out)
	}
}
