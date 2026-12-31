// Read the requested slice without loading a candidate executable or library.
package main

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var le = binary.LittleEndian
var be = binary.BigEndian

type image struct {
	data                    []byte
	code, id                string
	target, current, compat uint32
	deps                    map[string]uint32
	paths                   []string
	flags                   uint32
	kind                    macho.Type
	signature               []byte
}

var appleArch, cpu = func() (string, macho.Cpu) {
	switch os.Getenv("OC_MAC_ARCH") {
	case "", "arm64":
		return "arm64", macho.CpuArm64
	case "x64":
		return "x86_64", macho.CpuAmd64
	default:
		panic("expected OC_MAC_ARCH=x64 or arm64")
	}
}()

func selectedSlice(data []byte) []byte {
	magic := be.Uint32(data)
	if magic != 0xcafebabe && magic != 0xcafebabf {
		return data
	}
	var selected []byte
	parts := data[8:]
	for range be.Uint32(data[4:]) {
		entry := parts
		wide := magic == 0xcafebabf
		if wide {
			parts = parts[32:]
		} else {
			parts = parts[20:]
		}
		if be.Uint32(entry) != uint32(cpu) {
			continue
		}
		need(selected == nil, "duplicate "+appleArch+" slice")
		offset, size := uint64(be.Uint32(entry[8:])), uint64(be.Uint32(entry[12:]))
		if wide {
			offset, size = be.Uint64(entry[8:]), be.Uint64(entry[16:])
		}
		selected = data[offset : offset+size]
	}
	need(selected != nil, "missing "+appleArch+" slice")
	return selected
}

func inspect(raw []byte) image {
	data := selectedSlice(raw)
	file := get(macho.NewFile(bytes.NewReader(data)))
	need(file.Magic == macho.Magic64 && file.Cpu == cpu && file.ByteOrder == le, "expected "+appleArch+" Mach-O")
	im := image{data: data, deps: map[string]uint32{}, kind: file.Type, flags: file.Flags}
	start, end := len(data), len(data)
	h := sha256.New()
	h.Write(data[4:16])
	for _, load := range file.Loads {
		b := load.Raw()
		cmd := le.Uint32(b) & 0x7fffffff
		name := func() string { return strings.SplitN(string(b[le.Uint32(b[8:]):]), "\x00", 2)[0] }
		switch cmd {
		case 0x19:
			for i := range le.Uint32(b[64:]) {
				offset := int(le.Uint32(b[72+80*i+48:]))
				if offset > 0 {
					start = min(start, offset)
				}
			}
			// Re-signing changes the size of __LINKEDIT and the signature itself.
			if string(bytes.TrimRight(b[8:24], "\x00")) == "__LINKEDIT" {
				b = bytes.Clone(b)
				clear(b[32:40])
				clear(b[48:56])
			}
		case 0x0c, 0x0d, 0x18, 0x1f, 0x20, 0x23:
			current, compat := le.Uint32(b[16:]), le.Uint32(b[20:])
			need(current >= compat, "invalid ABI version")
			if cmd == 0x0d {
				need(im.id == "", "duplicate install name")
				im.id, im.current, im.compat = name(), current, compat
			} else {
				im.deps[name()] = compat
			}
		case 0x1c:
			im.paths = append(im.paths, name())
		case 0x32:
			need(le.Uint32(b[8:]) == 1, "expected macOS")
			im.target = le.Uint32(b[12:])
		case 0x24:
			im.target = le.Uint32(b[8:])
		case 0x27:
			panic("embedded dyld environment")
		case 0x1d:
			need(im.signature == nil, "duplicate signature")
			end = int(le.Uint32(b[8:]))
			im.signature = data[end : end+int(le.Uint32(b[12:]))]
			continue
		}
		h.Write(b)
	}
	need(im.target != 0, "missing macOS target")
	h.Write(bytes.TrimRight(data[start:end], "\x00"))
	im.code = fmt.Sprintf("%x", h.Sum(nil))
	return im
}

func version(v uint32) string { return fmt.Sprintf("%d.%d.%d", v>>16, v>>8&255, v&255) }
func floor(v uint32) string   { return fmt.Sprintf("%d.%d", v>>16, v>>8&255) }
func parseVersion(s string) uint32 {
	need(regexp.MustCompile(`^\d+(\.\d+){0,2}$`).MatchString(s), "invalid version")
	parts := strings.Split(s+".0.0", ".")
	return uint32(get(strconv.ParseUint(parts[0], 10, 16))<<16 | get(strconv.ParseUint(parts[1], 10, 8))<<8 | get(strconv.ParseUint(parts[2], 10, 8)))
}

type identity struct{ digest, cdhash []byte }

func identify(path string, jit bool) identity {
	need(get(os.Lstat(path)).Mode().IsRegular() && filepath.IsAbs(path), "expected absolute regular executable")
	data := read(path)
	im := inspect(data)
	need(len(data) == len(im.data) && im.kind == macho.TypeExec && im.flags&0x200000 != 0, "expected thin "+appleArch+" PIE")
	for dep := range im.deps {
		need((strings.HasPrefix(dep, "/usr/lib/") || strings.HasPrefix(dep, "/System/Library/")) && !strings.Contains(dep, "/../"), "non-system dependency "+dep)
	}
	// Apple's verifier authenticates each page and special slot. Require a
	// single SHA256 CodeDirectory so the kernel has only one possible cdhash.
	run("codesign", "--verify", "--strict", path)
	sig := im.signature
	need(be.Uint32(sig) == 0xfade0cc0 && int(be.Uint32(sig[4:])) <= len(sig), "invalid signature")
	slots := map[uint32][]byte{}
	for i := range be.Uint32(sig[8:]) {
		slot, pos := be.Uint32(sig[12+8*i:]), be.Uint32(sig[16+8*i:])
		need(slots[slot] == nil && (slot < 0x1000 || slot >= 0x1006), "duplicate or alternate signature")
		slots[slot] = sig[pos : pos+be.Uint32(sig[pos+4:])]
	}
	dir := slots[0]
	need(be.Uint32(dir) == 0xfade0c02 && dir[36] == 32 && dir[37] == 2, "expected SHA256 CodeDirectory")
	need(int(be.Uint32(dir[32:]))+len(sig) == len(data) && dir[39] != 0, "unsigned bytes")
	need(be.Uint32(dir[12:])&0x10300 == 0x10300, "sign with runtime,hard,kill")
	if rights := slots[5]; len(rights) > 8 {
		values := decode[map[string]bool](command(rights[8:], "plutil", "-convert", "json", "-o", "-", "-"))
		for k, v := range values {
			need(jit && k == "com.apple.security.cs.allow-jit" && v, "unexpected entitlement")
		}
	}
	digest, cdhash := sha256.Sum256(data), sha256.Sum256(dir)
	return identity{digest[:], cdhash[:20]}
}

func header(vm identity, engine *identity) []byte {
	var b strings.Builder
	b.WriteString("#define OCWF_CDHASH 1\n")
	if engine == nil {
		b.WriteString("#define OCWF_NATIVE_ONLY 1\n")
	} else {
		b.WriteString("#define OCWF_HAS_ENGINE 1\n")
	}
	add := func(name string, v []byte) {
		fmt.Fprintf(&b, "static const unsigned char %s[%d] = {%s};\n", name, len(v), strings.ReplaceAll(strings.Trim(fmt.Sprint(v), "[]"), " ", ","))
	}
	add("automation_digest", vm.digest)
	add("automation_cdhash", vm.cdhash)
	if engine != nil {
		add("engine_digest", engine.digest)
		add("engine_cdhash", engine.cdhash)
	}
	return []byte(b.String())
}

func seal(stage, dest string) {
	var engine *identity
	if exists(stage + "/oc-workflow-engine") {
		v := identify(stage+"/oc-workflow-engine", true)
		engine = &v
	}
	check(os.WriteFile(dest+"/automation_digest.h", header(identify(stage+"/oc-workflow-vm", false), engine), 0600))
}

func closure(images map[string]image) {
	pending := []string{}
	for _, lib := range direct {
		pending = append(pending, "lib"+lib+".dylib")
	}
	seen := map[string]bool{}
	for len(pending) > 0 {
		name := pending[0]
		pending = pending[1:]
		if seen[name] {
			continue
		}
		seen[name] = true
		im, ok := images[name]
		need(ok, "missing library "+name)
		for dep, min := range im.deps {
			need(!slices.Contains(strings.Split(dep, "/"), ".."), "invalid library path")
			if system(dep) {
				continue
			}
			base := filepath.Base(dep)
			child, ok := images[base]
			need(ok && (dep == "@rpath/"+base || dep == "@loader_path/"+base) && child.current >= min, "unresolved dependency: "+dep)
			pending = append(pending, base)
		}
	}
	need(len(seen) == len(images), "unreachable library")
}
