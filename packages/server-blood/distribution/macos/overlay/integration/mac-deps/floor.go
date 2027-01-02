// The oldest macOS the app starts on.
package main

import (
	"bytes"
	"debug/macho"
	_ "embed"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// macOS 13, Darwin 22 in finalize-latest-yml.mjs. An app that updates itself
// stops for everyone below a raised limit, so raising it is a product decision.
const supported = 13 << 16

// Node names 13.5 and uses nothing that 13.0 lacks.
var named = map[string]uint32{"libexec/opencode-server/node": 13<<16 | 5<<8}

// What our own programs take from macOS. Every name is in the SDK of macOS 13.
//
//go:embed system-symbols.txt
var systemSymbols string

// imports lists the symbols a program cannot start without.
func imports(im image) []string {
	file := get(macho.NewFile(bytes.NewReader(im.data)))
	// Symbols count every kind of library, in the order of the load commands.
	var libraries []string
	for _, load := range file.Loads {
		b := load.Raw()
		switch le.Uint32(b) & 0x7fffffff {
		case 0x0c, 0x18, 0x1f, 0x20, 0x23:
			libraries = append(libraries, strings.SplitN(string(b[le.Uint32(b[8:]):]), "\x00", 2)[0])
		}
	}
	var names []string
	for _, symbol := range file.Symtab.Syms {
		if symbol.Type&0xe0 != 0 || symbol.Type&0x0e != 0 || symbol.Type&1 == 0 || symbol.Value != 0 || symbol.Desc&0x40 != 0 {
			continue
		}
		from := int(symbol.Desc >> 8)
		if from > 0 && from <= len(libraries) && !system(libraries[from-1]) {
			continue
		}
		names = append(names, symbol.Name)
	}
	slices.Sort(names)
	return names
}

// hostSymbol says whether the program that loads a Node addon defines the name.
func hostSymbol(name string) bool {
	return strings.HasPrefix(name, "_napi_") || strings.HasPrefix(name, "_node_api_")
}

func systemFloor(root string) {
	known := strings.Fields(systemSymbols)
	var refused []string
	count := 0
	check(filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		check(err)
		if !d.Type().IsRegular() {
			return nil
		}
		file := get(os.Open(path))
		defer file.Close()
		magic := make([]byte, 4)
		n, _ := file.Read(magic)
		if n < 4 || !slices.Contains([]uint32{0xfeedfacf, 0xbebafeca, 0xbfbafeca}, le.Uint32(magic)) {
			return nil
		}
		count++
		rel := get(filepath.Rel(root, path))
		im := inspect(read(path))
		if limit := max(supported, named[rel]); im.target > limit {
			refused = append(refused, fmt.Sprintf("%s needs macOS %s, the limit is %s", rel, floor(im.target), floor(limit)))
		}
		switch dir, name := filepath.Split(rel); {
		case dir == "bin/", dir == "libexec/" && name != "oc-workflow-engine", strings.HasPrefix(rel, "lib/liboc_"):
			for _, name := range imports(im) {
				if strings.HasSuffix(rel, ".node") && hostSymbol(name) {
					continue
				}
				if _, ok := slices.BinarySearch(known, name); !ok {
					refused = append(refused, rel+" takes "+name+" from macOS. Add it to system-symbols.txt if macOS 13.0 has it")
				}
			}
		}
		return nil
	}))
	need(count > 10, "no programs in "+root)
	need(len(refused) == 0, strings.Join(refused, "\n"))
	fmt.Println("System floor:", count, "programs and libraries start on macOS", floor(supported))
}
