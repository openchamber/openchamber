// Extract only declarations from the authenticated Blood 0.0.23 store.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"
)

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: std STD-STORE OUTPUT")
	}
	var data []byte
	check(filepath.WalkDir(os.Args[1], func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.Name() == "std.pack" {
			data, err = os.ReadFile(path)
			if err != nil {
				return err
			}
			return fs.SkipAll
		}
		return nil
	}))
	if fmt.Sprintf("%x", sha256.Sum256(data)) != "7c7828304323be8ee5988a315ed59d6cbbf018c3c3dda33d317817b2fbd862b2" {
		log.Fatal("expected Blood 0.0.23 Linux x64 std store")
	}
	namespace := regexp.MustCompile(`namespace [\w.#]+;\n`)
	for i := range 383 {
		end := 8 + binary.LittleEndian.Uint64(data)
		block := data[47:end]
		data = data[end+32:]
		number := func() int {
			v, n := binary.Uvarint(block)
			if n <= 0 {
				log.Fatal("invalid std varint")
			}
			block = block[n:]
			return int(v)
		}
		if number() != i || number() != 383 {
			log.Fatal("unexpected std file table")
		}
		length := number()
		name := string(block[:length])
		block = block[length:]
		count := number()
		var source bytes.Buffer
		for _, match := range namespace.FindAllIndex(block, -1) {
			start := match[0] - 1
			for start > 0 && block[start-1] >= 128 {
				start--
			}
			n, _ := binary.Uvarint(block[start:])
			if n <= uint64(match[1]-match[0]) || n > uint64(len(block)-match[0]) {
				continue
			}
			text := block[match[0] : match[0]+int(n)]
			if !utf8.Valid(text) || bytes.IndexByte(text, 0) >= 0 {
				continue
			}
			count--
			if !bytes.HasPrefix(block[match[1]:], []byte("@derive impl")) {
				source.Write(text)
				source.WriteByte('\n')
			}
		}
		if count != 0 || !strings.HasPrefix(name, "std/") || !fs.ValidPath(name) {
			log.Fatal("unexpected std entry: ", name)
		}
		path := filepath.Join(os.Args[2], name)
		check(os.MkdirAll(filepath.Dir(path), 0700))
		f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		check(err)
		_, err = f.Write(source.Bytes())
		check(err)
		check(f.Close())
	}
	if len(data) != 0 {
		log.Fatal("unexpected trailing std data")
	}
}
