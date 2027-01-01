// Extract only declarations from the authenticated Blood 0.0.29 store.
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
	if fmt.Sprintf("%x", sha256.Sum256(data)) != "a16ccb1c42cf61945af556a91858c80981b72eef064ea8cacabbace72b68c324" {
		log.Fatal("expected Blood 0.0.29 Linux x64 std store")
	}
	namespace := regexp.MustCompile(`namespace [\w.#]+;?\n`)
	for i := range 393 {
		end := 8 + binary.LittleEndian.Uint64(data)
		// The frame key is four varint-encoded words, so its length varies.
		block := data[8:end]
		for range 4 {
			_, n := binary.Uvarint(block)
			if n <= 0 {
				log.Fatal("invalid std frame key")
			}
			block = block[n:]
		}
		data = data[end+32:]
		number := func() int {
			v, n := binary.Uvarint(block)
			if n <= 0 {
				log.Fatal("invalid std varint")
			}
			block = block[n:]
			return int(v)
		}
		if number() != i || number() != 393 {
			log.Fatal("unexpected std file table")
		}
		length := number()
		if length > len(block) {
			log.Fatal("invalid std name length")
		}
		name := string(block[:length])
		block = block[length:]
		count := number()
		var source bytes.Buffer
		covered := 0
		for _, match := range namespace.FindAllIndex(block, -1) {
			// A namespace word inside an accepted declaration is only comment text.
			if match[0] < covered || match[0] == 0 {
				continue
			}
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
			covered = match[0] + int(n)
			count--
			if !bytes.HasPrefix(block[match[1]:], []byte("@derive impl")) {
				source.Write(text)
				source.WriteByte(10)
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
