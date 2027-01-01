package main

/*
// The server links libgit2 through ocsatellite. Standalone push clients
// don't link it and cannot serve project transfers.
#include <stdlib.h>
#include <string.h>
typedef struct git_repository git_repository;
typedef struct git_remote git_remote;
typedef struct git_index git_index;
typedef struct { git_repository *repo; git_index *index; } project_git;
#if defined(__linux__) || defined(_WIN32)
#ifdef _WIN32
#define OPTIONAL
#else
#define OPTIONAL __attribute__((weak))
#endif
extern int git_libgit2_init(void) OPTIONAL;
extern int git_libgit2_shutdown(void) OPTIONAL;
extern int git_repository_open_ext(git_repository **, const char *, unsigned, const char *) OPTIONAL;
extern const char *git_repository_workdir(const git_repository *) OPTIONAL;
extern void git_repository_free(git_repository *) OPTIONAL;
extern int git_remote_lookup(git_remote **, git_repository *, const char *) OPTIONAL;
extern const char *git_remote_url(const git_remote *) OPTIONAL;
typedef struct { char **strings; size_t count; } git_strarray;
extern int git_remote_list(git_strarray *, git_repository *) OPTIONAL;
extern void git_strarray_dispose(git_strarray *) OPTIONAL;
extern void git_remote_free(git_remote *) OPTIONAL;
extern int git_ignore_path_is_ignored(int *, git_repository *, const char *) OPTIONAL;
extern int git_repository_index(git_index **, git_repository *) OPTIONAL;
extern int git_index_find(size_t *, git_index *, const char *) OPTIONAL;
extern void git_index_free(git_index *) OPTIONAL;
#endif
static void project_close(project_git *ctx) {
#if defined(__linux__) || defined(_WIN32)
    git_index_free(ctx->index);
    git_repository_free(ctx->repo);
    git_libgit2_shutdown();
#endif
}
static int project_ignored(project_git *ctx, char *name) {
#if defined(__linux__) || defined(_WIN32)
    size_t pos=0;
    int ignored=0;
    return git_index_find(&pos,ctx->index,name)==-3 &&
        !git_ignore_path_is_ignored(&ignored,ctx->repo,name) && ignored;
#else
    return 0;
#endif
}
static char *project_origin(project_git *ctx, char *path) {
#if defined(__linux__) || defined(_WIN32)
    if (!git_libgit2_init || !git_libgit2_shutdown || !git_repository_open_ext ||
        !git_repository_workdir || !git_repository_free || !git_remote_lookup ||
        !git_remote_url || !git_remote_free || !git_ignore_path_is_ignored ||
        !git_repository_index || !git_index_find || !git_index_free || git_libgit2_init()<0) return NULL;
    git_remote *remote=NULL;
    char *result=NULL;
    // GIT_REPOSITORY_OPEN_NO_SEARCH. Never borrow a parent checkout.
    if (git_repository_open_ext(&ctx->repo,path,1,NULL) || !git_repository_workdir(ctx->repo) ||
        strcmp(git_repository_workdir(ctx->repo),path) || git_repository_index(&ctx->index,ctx->repo) ||
        git_remote_lookup(&remote,ctx->repo,"origin") ||
        !git_remote_url(remote)) goto done;
    result=strdup(git_remote_url(remote));
done:
    git_remote_free(remote);
    if (!result) project_close(ctx);
    return result;
#else
    return NULL;
#endif
}
// Like project_origin for a folder that may lie inside its checkout, or in a
// linked worktree. Takes origin, or the only remote when there is no origin.
static char *project_source(project_git *ctx, char *path, char **remote_name, char **prefix) {
#if defined(__linux__) || defined(_WIN32)
    if (!git_libgit2_init || !git_libgit2_shutdown || !git_repository_open_ext ||
        !git_repository_workdir || !git_repository_free || !git_remote_lookup ||
        !git_remote_url || !git_remote_free || !git_ignore_path_is_ignored || !git_remote_list ||
        !git_strarray_dispose || !git_repository_index || !git_index_find || !git_index_free || git_libgit2_init()<0) return NULL;
    git_remote *remote=NULL;
    git_strarray names={0};
    char *result=NULL;
    const char *name="origin";
    if (git_repository_open_ext(&ctx->repo,path,0,NULL) || !git_repository_workdir(ctx->repo) ||
        strncmp(git_repository_workdir(ctx->repo),path,strlen(git_repository_workdir(ctx->repo))) ||
        git_repository_index(&ctx->index,ctx->repo)) goto done;
    if (git_remote_lookup(&remote,ctx->repo,name)) {
        if (git_remote_list(&names,ctx->repo) || names.count!=1) goto done;
        name=names.strings[0];
        if (git_remote_lookup(&remote,ctx->repo,name)) goto done;
    }
    if (!git_remote_url(remote)) goto done;
    *remote_name=strdup(name);
    *prefix=strdup(path+strlen(git_repository_workdir(ctx->repo)));
    result=strdup(git_remote_url(remote));
done:
    git_strarray_dispose(&names);
    git_remote_free(remote);
    if (!result) project_close(ctx);
    return result;
#else
    return NULL;
#endif
}
*/
import "C"

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/json/jsontext"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"unicode/utf8"
	"unsafe"
)

var badProjectFile = errors.New("project file or checkout unavailable")

// projectPathError carries the message web's ProjectFilePathError gives.
type projectPathError struct{ message string }

func (e projectPathError) Error() string { return e.message }

// projectWriteFailure is a logical answer of the local project writer.
type projectWriteFailure struct {
	status  int
	code    string
	message string
}

func (e projectWriteFailure) Error() string { return e.message }

func projectWriteError(status int, code, message string) projectWriteFailure {
	return projectWriteFailure{status: status, code: code, message: message}
}

type projectRepo struct {
	root   *os.Root
	url    string
	git    *C.project_git
	prefix string
	remote string
}

func (r projectRepo) close() {
	C.project_close(r.git)
	r.root.Close()
}

func openProject(directory string, dev, ino uint64) (projectRepo, error) {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return projectRepo{}, err
	}
	repo := projectRepo{root: root, git: new(C.project_git)}
	info, err := root.Stat(".")
	git, e := root.Lstat(".git")
	if err == nil && e == nil && git.IsDir() && projectID(root, ".", info, dev, ino) {
		dir := C.CString(directory + "/")
		defer C.free(unsafe.Pointer(dir))
		if url := C.project_origin(repo.git, dir); url != nil {
			repo.url = C.GoString(url)
			C.free(unsafe.Pointer(url))
			if repo.url != "" && len(repo.url) <= 4096 {
				return repo, nil
			}
			C.project_close(repo.git)
		}
	}
	root.Close()
	return projectRepo{}, badProjectFile
}

// A project may be a folder inside its repository. The pinned folder stays the
// root of every read. Git sees names relative to the checkout around it.
func openSource(directory string, dev, ino uint64) (projectRepo, error) {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return projectRepo{}, err
	}
	repo := projectRepo{root: root, git: new(C.project_git)}
	info, err := root.Stat(".")
	if err == nil && projectID(root, ".", info, dev, ino) {
		dir := C.CString(directory + "/")
		defer C.free(unsafe.Pointer(dir))
		var remote, prefix *C.char
		if url := C.project_source(repo.git, dir, &remote, &prefix); url != nil {
			repo.url, repo.remote, repo.prefix = C.GoString(url), C.GoString(remote), C.GoString(prefix)
			for _, s := range []*C.char{url, remote, prefix} {
				C.free(unsafe.Pointer(s))
			}
			if repo.url != "" && len(repo.url) <= 4096 {
				return repo, nil
			}
			C.project_close(repo.git)
		}
	}
	root.Close()
	return projectRepo{}, badProjectFile
}

type projectFile struct {
	Path    string  `json:"path"`
	Content *string `json:"content"`
	Mode    uint32  `json:"mode"`
}
type projectPayload struct {
	Directory string        `json:"directory"`
	Files     []projectFile `json:"files"`
}

func projectPath(name string) bool {
	if name == "" || !utf8.ValidString(name) || strings.ContainsAny(name, ":\\") {
		return false
	}
	for _, s := range strings.Split(name, "/") {
		if s == "" || strings.HasSuffix(s, ".") || strings.HasSuffix(s, " ") || strings.EqualFold(s, ".git") || strings.EqualFold(s, "git~1") {
			return false
		}
		for _, c := range s {
			if c < 32 {
				return false
			}
		}
	}
	return true
}

func (r projectRepo) allowed(name string, seen map[string]bool) bool {
	if len(name) > 1000 || seen[projectName(name)] || !projectPath(name) {
		return false
	}
	seen[projectName(name)] = true
	relative := C.CString(r.prefix + name)
	defer C.free(unsafe.Pointer(relative))
	return C.project_ignored(r.git, relative) != 0
}

func legacyWithin(root, candidate string) bool {
	return candidate == root || strings.HasPrefix(candidate, strings.TrimSuffix(root, "/")+"/")
}

// Descend one real directory at a time. Never use a symlink as a parent,
// even if it points back inside the root (it could name .git).
func (r projectRepo) parent(name string, create bool) (*os.Root, error) {
	return r.parentRule(name, create, true)
}

func (r projectRepo) parentRule(name string, create bool, rejectGit bool) (*os.Root, error) {
	dir, err := r.root.OpenRoot(".")
	if err != nil {
		return nil, err
	}
	parts := strings.Split(name, "/")
	for _, p := range parts[:len(parts)-1] {
		if create {
			if err := dir.Mkdir(p, 0700); err != nil && !os.IsExist(err) {
				dir.Close()
				return nil, err
			}
		}
		info, e := dir.Lstat(p)
		if e != nil || !projectParent(dir, p, info) {
			dir.Close()
			if e != nil {
				return nil, e
			}
			return nil, projectPathError{message: "The file has a parent that is not a plain directory"}
		}
		child, e := dir.OpenRoot(p)
		dir.Close()
		if e != nil {
			return nil, e
		}
		actual, e := child.Stat(".")
		if e != nil || !os.SameFile(info, actual) {
			child.Close()
			return nil, projectPathError{message: "The directory changed"}
		}
		if rejectGit {
			if _, err := child.Lstat(".git"); !os.IsNotExist(err) {
				child.Close()
				return nil, badProjectFile
			}
		}
		dir = child
	}
	return dir, nil
}

// The receiver may keep the project in another folder of the repository. Names
// at the destination come in `to`, in the order of `names`.
func (r projectRepo) read(destination string, names, to []string) ([]byte, error) {
	if destination == "" || len(destination) > 4096 || len(names) == 0 || len(names) > 100 || (len(to) != 0 && len(to) != len(names)) {
		return nil, badProjectFile
	}
	payload := projectPayload{Directory: destination}
	seen := map[string]bool{}
	total := 0
	for i, name := range names {
		if !r.allowed(name, seen) {
			return nil, badProjectFile
		}
		data, mode, err := r.load(name)
		total += len(data)
		if err != nil || total > 8<<20 {
			return nil, badProjectFile
		}
		if len(to) != 0 {
			name = to[i]
			if len(name) > 1000 || !projectPath(name) {
				return nil, badProjectFile
			}
		}
		content := base64.StdEncoding.EncodeToString(data)
		payload.Files = append(payload.Files, projectFile{name, &content, mode})
	}
	return json.Marshal(payload)
}

func (r projectRepo) load(name string) ([]byte, uint32, error) {
	return r.loadRule(name, true)
}

func (r projectRepo) loadRule(name string, rejectGit bool) ([]byte, uint32, error) {
	dir, err := r.parentRule(name, false, rejectGit)
	if err != nil {
		return nil, 0, err
	}
	defer dir.Close()
	// os.Root resolves in-root links itself before the OS sees the
	// final open flags. Require the exact regular entry we selected.
	selected, err := dir.Lstat(path.Base(name))
	if err == nil && selected.Mode()&os.ModeSymlink != 0 {
		return nil, 0, projectPathError{message: "The file is a link"}
	}
	if err != nil || !selected.Mode().IsRegular() {
		return nil, 0, badProjectFile
	}
	f, err := projectRead(dir, path.Base(name))
	if err != nil {
		return nil, 0, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !os.SameFile(selected, info) || !info.Mode().IsRegular() || info.Size() > 1<<20 || !projectSingle(f, info) {
		return nil, 0, badProjectFile
	}
	data, err := io.ReadAll(io.LimitReader(f, info.Size()+1))
	if err != nil || int64(len(data)) != info.Size() {
		return nil, 0, badProjectFile
	}
	return data, uint32(info.Mode().Perm()), nil
}

type projectTaken struct {
	Failed *int   `json:"failed,omitempty"`
	Reason string `json:"reason,omitempty"`
}

// The files a person picked, whatever repository they are in. The caller asked
// Git whether it ignores them. Without a destination it only says what cannot go.
func projectTake(directory, destination string, names, excluded []string) ([]byte, *projectTaken, error) {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	payload := projectPayload{Directory: destination, Files: []projectFile{}}
	total := 0
	for i, name := range names {
		refused := func(reason string) ([]byte, *projectTaken, error) { return nil, &projectTaken{&i, reason}, nil }
		if clean, ok := legacyProjectPath(name); !ok || clean != name {
			return refused("path")
		}
		for _, git := range excluded {
			if git != "" && legacyWithin(git, path.Dir(path.Join(directory, name))) {
				return refused("path")
			}
		}
		data, mode, err := projectRepo{root: root}.loadRule(name, false)
		var odd projectPathError
		if errors.As(err, &odd) {
			return refused("path")
		}
		if err != nil {
			return refused("missing")
		}
		if total += len(data); total > 8<<20 {
			return refused("large")
		}
		if destination != "" {
			content := base64.StdEncoding.EncodeToString(data)
			payload.Files = append(payload.Files, projectFile{name, &content, mode})
		}
	}
	if destination == "" {
		return nil, &projectTaken{}, nil
	}
	plain, err := json.Marshal(payload)
	return plain, nil, err
}

// Which of the kept files could be sent now, and a digest that changes with
// their content, mode or destination. No content leaves this process.
func (r projectRepo) check(destination string, names, to []string) ([]byte, error) {
	type refusal struct {
		Path   string `json:"path"`
		Reason string `json:"reason"`
	}
	refused := []refusal{}
	seen := map[string]bool{}
	total := 0
	for _, name := range names {
		if !r.allowed(name, seen) {
			refused = append(refused, refusal{name, "tracked"})
			continue
		}
		data, _, err := r.load(name)
		if err != nil || total+len(data) > 8<<20 {
			refused = append(refused, refusal{name, "unreadable"})
			continue
		}
		total += len(data)
		clear(data)
	}
	result := map[string]any{"refused": refused, "digest": ""}
	if len(refused) == 0 {
		plain, err := r.read(destination, names, to)
		if err != nil {
			return nil, err
		}
		defer clear(plain)
		sum := sha256.Sum256(plain)
		result["digest"] = hex.EncodeToString(sum[:])
	}
	return json.Marshal(result)
}

type projectReceipt struct {
	Written []string `json:"written"`
	Kept    []string `json:"kept"`
}

func (r projectRepo) publish(file projectFile, data []byte) (string, error) {
	dir, err := r.parent(file.Path, true)
	if err != nil {
		return "", err
	}
	defer dir.Close()
	name := path.Base(file.Path)
	if info, e := dir.Lstat(name); e == nil {
		if !info.Mode().IsRegular() {
			return "", projectPathError{message: "The destination is not a plain project file"}
		}
		return "kept", nil
	} else if !os.IsNotExist(e) {
		return "", e
	}
	tmp := ".oc-copy-" + rand.Text()
	out, err := projectTemp(dir, tmp)
	if err != nil {
		return "", err
	}
	defer dir.Remove(tmp)
	mode := os.FileMode(0644)
	if file.Mode&0111 != 0 {
		mode = 0755
	}
	if file.Mode&0077 == 0 {
		mode &= 0700
	}
	if _, err = out.Write(data); err == nil {
		err = projectMode(out, mode)
	}
	if err == nil {
		err = out.Sync()
	}
	if out.Close() != nil || err != nil {
		return "", badProjectFile
	}
	// Link publishes the complete file only if no entry exists.
	if err = linkNew(dir, tmp, name); err == nil {
		return "written", nil
	}
	if os.IsExist(err) {
		return "kept", nil
	}
	return "", badProjectFile
}

// relativeProjectPath is node-self/project-files.ts relativeProjectPath.
func legacyProjectPath(value string) (string, bool) {
	if value == "" || strings.HasPrefix(value, "/") || value[0] == '\x00' || strings.Contains(value, "\x00") {
		return "", false
	}
	if len(value) >= 2 && ((value[0] >= 'a' && value[0] <= 'z') || (value[0] >= 'A' && value[0] <= 'Z')) && value[1] == ':' {
		return "", false
	}
	raw := strings.Split(value, "/")
	segments := make([]string, 0, len(raw))
	for _, segment := range raw {
		if segment == "" || segment == "." {
			continue
		}
		if segment == ".." {
			return "", false
		}
		if strings.ContainsAny(segment, ":\\") || strings.HasSuffix(segment, ".") || strings.HasSuffix(segment, " ") ||
			strings.EqualFold(segment, ".git") || strings.EqualFold(segment, "git~1") {
			return "", false
		}
		for _, c := range segment {
			if c < 32 {
				return "", false
			}
		}
		segments = append(segments, segment)
	}
	if len(segments) == 0 {
		return "", false
	}
	return strings.Join(segments, "/"), true
}

func legacyBase64(value string) []byte {
	data, err := base64.StdEncoding.DecodeString(value)
	if err == nil {
		return data
	}
	trimmed := strings.TrimRight(value, "=")
	if len(trimmed)%4 == 1 {
		trimmed = trimmed[:len(trimmed)-1]
	}
	data, err = base64.RawStdEncoding.DecodeString(trimmed)
	if err == nil {
		return data
	}
	return []byte{}
}

func legacyReadCarried(gitDir string) ([]string, error) {
	root, err := os.OpenRoot(gitDir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	info, err := root.Lstat(path.Join(".", "openchamber-carried-files.json"))
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("too many levels of symbolic links")
	}
	if !info.Mode().IsRegular() || info.Size() > 1<<20 {
		return []string{}, nil
	}
	f, err := projectRead(root, "openchamber-carried-files.json")
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, err
	}
	defer f.Close()
	actual, err := f.Stat()
	if err != nil || !os.SameFile(info, actual) || !actual.Mode().IsRegular() || actual.Size() > 1<<20 || !projectSingle(f, actual) {
		return []string{}, nil
	}
	data, err := io.ReadAll(io.LimitReader(f, (1<<20)+1))
	if err != nil || len(data) > 1<<20 {
		return []string{}, nil
	}
	var saved []string
	if json.Unmarshal(data, &saved) != nil {
		return []string{}, nil
	}
	out := make([]string, 0, len(saved))
	for _, entry := range saved {
		if relative, ok := legacyProjectPath(entry); ok {
			out = append(out, relative)
		}
	}
	return out, nil
}

func legacyWriteCarried(gitDir string, list []byte) error {
	root, err := os.OpenRoot(gitDir)
	if err != nil {
		return projectWriteError(500, "", err.Error())
	}
	defer root.Close()
	if info, err := root.Lstat("openchamber-carried-files.json"); err == nil {
		if !info.Mode().IsRegular() {
			return projectWriteError(400, "path_outside_project", "The destination is not a plain project file")
		}
	} else if !os.IsNotExist(err) {
		return projectWriteError(500, "", err.Error())
	}
	tmp := ".oc-copy-" + rand.Text()
	out, err := projectTemp(root, tmp)
	if err != nil {
		return projectWriteError(500, "", err.Error())
	}
	defer root.Remove(tmp)
	if _, err = out.Write(list); err == nil {
		err = projectMode(out, 0600)
	}
	if err == nil {
		err = out.Sync()
	}
	if out.Close() != nil || err != nil {
		return projectWriteError(500, "", "project file or checkout unavailable")
	}
	if err := root.Rename(tmp, "openchamber-carried-files.json"); err != nil {
		return projectWriteError(500, "", err.Error())
	}
	return nil
}

// What Git says about the folder. The server asked it before.
type projectGit struct{ Dir, Common, Prefix, Refused string }

func projectWrite(directory string, raw json.RawMessage) ([]byte, error) {
	var payload struct {
		projectPayload
		Git projectGit `json:"git"`
	}
	if !jsontext.Value(raw).IsValid() || json.Unmarshal(raw, &payload) != nil || len(payload.Files) == 0 || len(payload.Files) > 100 {
		return nil, projectWriteError(400, "invalid_request", "Name the project folder and the files, each with a relative path and base64 content")
	}
	type decodedFile struct {
		relative string
		data     []byte
		mode     uint32
	}
	decoded := make([]decodedFile, 0, len(payload.Files))
	total := 0
	for _, f := range payload.Files {
		if f.Mode > 07777 || f.Content == nil {
			return nil, projectWriteError(400, "invalid_request", "Name the project folder and the files, each with a relative path and base64 content")
		}
		relative, ok := legacyProjectPath(f.Path)
		if !ok {
			return nil, projectWriteError(400, "invalid_path", f.Path+" is not a path inside the project")
		}
		data := legacyBase64(*f.Content)
		if len(data) > 1<<20 {
			return nil, projectWriteError(413, "file_too_large", relative+" is larger than 1 MB")
		}
		total += len(data)
		decoded = append(decoded, decodedFile{relative: relative, data: data, mode: f.Mode})
	}
	if total > 8<<20 {
		return nil, projectWriteError(413, "files_too_large", "The files are larger than 8 MB together")
	}
	absolute, err := filepath.Abs(directory)
	if err == nil {
		absolute, err = filepath.EvalSymlinks(absolute)
	}
	if err != nil {
		return nil, projectWriteError(404, "directory_not_found", "There is no such project folder on this machine")
	}
	root, err := os.OpenRoot(absolute)
	if err != nil {
		return nil, projectWriteError(404, "directory_not_found", "There is no such project folder on this machine")
	}
	defer root.Close()
	repo, git := projectRepo{root: root}, payload.Git
	if git.Dir == "" || git.Common == "" {
		return nil, projectWriteError(400, "project_git_missing", "Could not locate Git metadata for this project")
	}
	if git.Refused != "" {
		return nil, projectWriteError(400, "path_not_ignored", git.Refused+" is not ignored by git in this project, so it is not written")
	}
	gitDir, commonDir := git.Dir, git.Common
	carried, err := legacyReadCarried(gitDir)
	if err != nil {
		return nil, projectWriteError(500, "", err.Error())
	}
	names := map[string]bool{}
	for _, name := range carried {
		names[name] = true
	}
	prefix := git.Prefix
	for _, file := range decoded {
		name := file.relative
		if prefix != "" {
			name = prefix + "/" + file.relative
		}
		names[name] = true
	}
	list := make([]string, 0, len(names))
	for name := range names {
		list = append(list, name)
	}
	sort.Strings(list)
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(list); err != nil {
		return nil, projectWriteError(500, "", "The request could not be answered")
	}
	encoded := bytes.TrimSuffix(buffer.Bytes(), []byte("\n"))
	if len(encoded) > 1<<20 {
		return nil, projectWriteError(413, "files_too_large", "The list of carried files is larger than 1 MB")
	}
	if err := legacyWriteCarried(gitDir, encoded); err != nil {
		return nil, err
	}
	result := projectReceipt{Written: []string{}, Kept: []string{}}
	for _, file := range decoded {
		if legacyWithin(gitDir, absolute) || legacyWithin(commonDir, absolute) {
			return nil, projectWriteError(400, "path_outside_project", "The file path changed or points to Git metadata")
		}
		outcome, err := repo.publish(projectFile{Path: file.relative, Mode: file.mode}, file.data)
		if err != nil {
			if pathErr, ok := err.(projectPathError); ok {
				return nil, projectWriteError(400, "path_outside_project", pathErr.message)
			}
			message := err.Error()
			if message == badProjectFile.Error() {
				message = "The request could not be answered"
			}
			return nil, projectWriteError(500, "", message)
		}
		if outcome == "written" {
			result.Written = append(result.Written, file.relative)
		} else {
			result.Kept = append(result.Kept, file.relative)
		}
	}
	return json.Marshal(result)
}
