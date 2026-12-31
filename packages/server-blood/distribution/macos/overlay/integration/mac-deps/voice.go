package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const espeak = "espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1/src"
const sherpaHeader = "sherpa-onnx/c-api/c-api.h"

func voiceSources(root string) []byte {
	for dir, expected := range map[string]string{
		espeak:           "1d4c83967a7c5054e84446360a21d5a33fc3feef05b9f2e9f4c857cbc30911e8",
		"phon/src":       "94af108efdf70695bb666f4d04d1d5b3670fe2c7f4cdd1091e6c2a237230d70a",
		"espeak-ng-data": "ac9faac0cfdb1234d78d794cda532c0293920f6828038fd257b66417b9ab3875",
	} {
		var rows strings.Builder
		for _, path := range files(root + "/" + dir) {
			fmt.Fprintf(&rows, "%s  %s\n", sha(read(path)), get(filepath.Rel(root, path)))
		}
		need(sha([]byte(rows.String())) == expected, "voice source mismatch: "+dir)
	}
	header := read(root + "/sherpa/" + sherpaHeader)
	need(sha(header) == "584fab7e0a2e5efc2655fcf181f5949bf2fb506fbec0994c042cdf57b3ed277b", "Sherpa header")
	return header
}
func buildVoice(source, include, lib, target string) {
	put(include+"/"+sherpaHeader, voiceSources(source), 0600)
	put(include+"/phon/src/c-api.h", read(source+"/phon/src/c-api.h"), 0600)
	work := get(os.MkdirTemp(filepath.Dir(lib), "voice-"))
	defer os.RemoveAll(work)
	es := source + "/" + espeak
	config := regexp.MustCompile(`(?m)^#cmakedefine01 (\w+)`).ReplaceAllString(string(read(es+"/libespeak-ng/config.h.in")), "#define $1 0")
	config = strings.ReplaceAll(config, "#define HAVE_MKSTEMP 0", "#define HAVE_MKSTEMP 1")
	put(work+"/config.h", []byte(strings.ReplaceAll(config, "${PROJECT_VERSION}", "1.52.0.1")), 0600)
	put(work+"/endian.h", []byte(`#pragma once
#include <machine/endian.h>
#include <libkern/OSByteOrder.h>
#define le16toh(x) OSSwapLittleToHostInt16(x)
#define le32toh(x) OSSwapLittleToHostInt32(x)
`), 0600)
	link := func(cc, name string, options ...string) {
		file := "lib" + name + ".dylib"
		args := []string{"--sdk", "macosx", cc, "-arch", appleArch, "-mmacosx-version-min=" + target, "-O2", "-fPIC", "-dynamiclib", "-L", lib, "-install_name", "@rpath/" + file, "-o", lib + "/" + file}
		if os.Getenv("OC_NIX_SDK_VERSION") != "" {
			run(cc, append(args[3:], options...)...)
		} else {
			run("/usr/bin/xcrun", append(args, options...)...)
		}
		check(os.Chmod(lib+"/"+file, 0600))
	}
	cmake := regexp.MustCompile(`(?ms)^add_library\(espeak-ng$.*?^\)`).Find(read(es + "/libespeak-ng/CMakeLists.txt"))
	ucd := es + "/ucd-tools/src"
	options := []string{"-std=gnu11", "-fwrapv", "-DLIBESPEAK_NG_EXPORT=1", "-I", work, "-I", es + "/include", "-I", ucd + "/include"}
	for _, m := range regexp.MustCompile(`(?m)^  ([a-z0-9_]*\.c)$`).FindAllSubmatch(cmake, -1) {
		options = append(options, es+"/libespeak-ng/"+string(m[1]))
	}
	for _, unit := range strings.Fields("case categories ctype proplist scripts tostring") {
		options = append(options, ucd+"/"+unit+".c")
	}
	link("clang", "oc_espeak", options...)
	phon := source + "/phon/src/"
	link("clang++", "oc_piper", "-std=c++17", "-I", es+"/include", phon+"c-api.cpp", phon+"phonemize.cpp", phon+"shared.cpp", "-loc_espeak")
	native := "../../include"
	if !exists(native + "/sherpa.cpp") {
		native = "../../../../../integration/kokoro-ffi/native"
	}
	link("clang++", "oc_kokoro", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", include, "-I", native, native+"/sherpa.cpp", "-loc_piper", "-lsherpa-onnx-c-api", "-licuuc")
}
