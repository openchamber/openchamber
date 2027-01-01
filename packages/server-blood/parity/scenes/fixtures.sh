#!/bin/sh
# Shared git fixtures. Called inside the stand sandbox: sh fixtures.sh <name> <root>
# <root> becomes /p/s/<scene>; repository is <root>/repo, bare remote <root>/remote.git.
set -eu
export GIT_AUTHOR_NAME=Parity GIT_AUTHOR_EMAIL=parity@example.test
export GIT_COMMITTER_NAME=Parity GIT_COMMITTER_EMAIL=parity@example.test
g() { git -c init.defaultBranch=main "$@"; }
# Root may be a host path during local checks and /p/s/<id> inside bwrap.
new_repo() {
  mkdir -p "$root/repo"
  cd "$root/repo"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
}
new_remote() {
  mkdir -p "$root/remote.git"
  g init -q --bare "$root/remote.git"
  git --git-dir="$root/remote.git" config core.bare true
  git --git-dir="$root/remote.git" symbolic-ref HEAD refs/heads/main
  git -C "$root/repo" remote add origin "$root/remote.git"
}

plain() {
  root=$2
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  printf 'two\n' > README.md
  printf 'a\n' > a.txt
  g add README.md a.txt
  g commit -q -m 'second'
  printf 'three\n' > README.md
  printf 'b\n' > b.txt
  g add README.md b.txt
  g commit -q -m 'third'
  g branch feature HEAD~1
  new_remote
  g push -q -u origin main
  g push -q -u origin feature
}

dirty() {
  root=$2
  new_repo
  printf 'base\n' > kept.txt
  printf 'base\n' > staged.txt
  printf 'base\n' > unstaged.txt
  printf 'rename me\n' > renamed.txt
  printf 'delete me\n' > deleted.txt
  printf '\000\001\002\003' > binary.bin
  g add kept.txt staged.txt unstaged.txt renamed.txt deleted.txt binary.bin
  g commit -q -m 'base'
  new_remote
  g push -q -u origin main
  printf 'staged change\n' > staged.txt
  g add staged.txt
  printf 'unstaged change\n' > unstaged.txt
  g mv renamed.txt renamed-now.txt
  rm -f deleted.txt
  printf '\000\001\002\377\376' > binary.bin
  printf 'space file\n' > 'name with spaces.txt'
  printf 'кирилиця\n' > 'кирилиця.txt'
}

conflict() {
  root=$2
  new_repo
  printf 'base\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'base'
  g branch feature
  printf 'main side\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'main change'
  g checkout -q feature
  printf 'feature side\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'feature change'
  g checkout -q main
}

empty() {
  root=$2
  new_repo
  new_remote
}

folder() {
  root=$2
  mkdir -p "$root/repo"
  printf 'not a repository\n' > "$root/repo/note.txt"
}

stashes() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  printf 'one\n' > b.txt
  g add a.txt b.txt
  g commit -q -m 'first'
  new_remote
  g push -q -u origin main
  printf 'two\n' > a.txt
  g stash push -q -m 'first stash' -- a.txt
  printf 'three\n' > b.txt
  g add b.txt
  g stash push -q -m 'second stash' -- b.txt
}

worktrees() {
  root=$2
  new_repo
  printf 'one\n' > file.txt
  g add file.txt
  g commit -q -m 'first'
  printf 'two\n' > file.txt
  g add file.txt
  g commit -q -m 'second'
  g branch feature HEAD~1
  g branch fix HEAD
  new_remote
  g push -q -u origin main
  g push -q origin feature fix
  mkdir -p "$root/wt-feature"
  g worktree add -q "$root/wt-feature" feature
  mkdir -p "$root/wt-old"
  g worktree add -q --detach "$root/wt-old" HEAD~1
}

read_tracking() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m 'first'
  printf 'two\n' > a.txt
  g add a.txt
  g commit -q -m 'second'
  printf 'three\n' > a.txt
  g add a.txt
  g commit -q -m 'third'
  new_remote
  g push -q -u origin main
  git clone -q "$root/remote.git" "$root/other"
  (
    cd "$root/other"
    git config user.name Parity
    git config user.email parity@example.test
    printf 'remote\n' > remote.txt
    git add remote.txt
    git commit -q -m 'remote change'
    git push -q origin main
  )
  g fetch -q origin
  g checkout -q -b ahead origin/main
  printf 'ahead\n' > ahead.txt
  g add ahead.txt
  g commit -q -m 'ahead change'
  g branch --set-upstream-to=origin/main ahead
  g checkout -q main
  g checkout -q -b diverged main
  printf 'diverged\n' > diverged.txt
  g add diverged.txt
  g commit -q -m 'diverged change'
  g branch --set-upstream-to=origin/main diverged
  g checkout -q main
  g checkout -q -b gone main
  g push -q -u origin gone
  g push -q origin --delete gone
  g fetch -q --prune
  g checkout -q main
}

read_linked() {
  root=$2
  mkdir -p "$root/primary"
  cd "$root/primary"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  printf 'one\n' > file.txt
  g add file.txt
  g commit -q -m 'first'
  printf 'two\n' > file.txt
  g add file.txt
  g commit -q -m 'second'
  g branch feature HEAD~1
  g worktree add -q "$root/repo" -b linked
}

read_submodule() {
  root=$2
  new_repo
  printf 'root\n' > root.txt
  g add root.txt
  g commit -q -m 'root first'
  new_remote
  g push -q -u origin main
  mkdir -p "$root/sub"
  cd "$root/sub"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  printf 'sub one\n' > lib.txt
  g add lib.txt
  g commit -q -m 'sub first'
  cd "$root/repo"
  g -c protocol.file.allow=always submodule add -q "$root/sub" sub
  g commit -q -m 'add submodule'
  printf 'sub two\n' > "$root/repo/sub/lib.txt"
  printf 'untracked\n' > "$root/repo/sub/untracked.txt"
}

read_special() {
  root=$2
  new_repo
  printf 'target\n' > real.txt
  ln -s real.txt link.txt
  printf 'version https://git-lfs.github.com/spec/v1\noid sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\nsize 12\n' > lfs.bin
  printf '\211PNG\r\n\032\n' > pic.png
  g add real.txt link.txt lfs.bin pic.png
  g commit -q -m 'base'
  new_remote
  g push -q -u origin main
  printf '\211PNG\r\n\032\n\r\n' > pic.png
  ln -s real.txt newlink.txt
  printf 'with space\n' > 'name with spaces.txt'
  printf 'кирилиця\n' > 'кирилиця.txt'
  yes 'aaaaaaaaaa' | head -c 1200000 > big.txt || true
  mkdir -p many
  i=0
  while [ "$i" -lt 12 ]; do
    printf 'file %s\n' "$i" > "many/f$i.txt"
    i=$((i + 1))
  done
}

read_remote() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m 'first'
  new_remote
  g remote set-url origin https://example.invalid/org/project.git
  g remote add backup git@example.invalid:org/project.git
  g remote add local "$root/remote.git"
}

read_stash_single() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m 'first'
  new_remote
  g push -q -u origin main
  printf 'two\n' > a.txt
  g stash push -q -m 'only stash' -- a.txt
}

# ---- write_ fixtures ----
write_base() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-01-01T00:00:00Z GIT_COMMITTER_DATE=2024-01-01T00:00:00Z
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  export GIT_AUTHOR_DATE=2024-01-01T01:00:00Z GIT_COMMITTER_DATE=2024-01-01T01:00:00Z
  printf 'one\ntwo\n' > README.md
  printf 'a\n' > a.txt
  g add README.md a.txt
  g commit -q -m 'second'
  export GIT_AUTHOR_DATE=2024-01-01T02:00:00Z GIT_COMMITTER_DATE=2024-01-01T02:00:00Z
  printf 'one\ntwo\nthree\n' > README.md
  printf 'b\n' > b.txt
  g add README.md b.txt
  g commit -q -m 'third'
  g branch feature HEAD~1
  g branch topic HEAD~1
  g checkout -q topic
  export GIT_AUTHOR_DATE=2024-01-01T03:00:00Z GIT_COMMITTER_DATE=2024-01-01T03:00:00Z
  printf 'topic\n' > topic.txt
  g add topic.txt
  g commit -q -m 'topic work'
  g checkout -q main
  new_remote
  g push -q -u origin main
  g push -q -u origin feature
  g push -q origin topic
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_changes() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-02-01T00:00:00Z GIT_COMMITTER_DATE=2024-02-01T00:00:00Z
  i=0
  while [ "$i" -lt 60 ]; do printf 'line%s\n' "$i"; i=$((i + 1)); done > lines.txt
  printf 'base\n' > staged.txt
  printf 'base\n' > unstaged.txt
  printf 'base\n' > both.txt
  printf 'base\n' > reverted.txt
  printf 'rename me\n' > renamed.txt
  printf 'delete me\n' > deleted.txt
  printf '\000\001\002\003' > binary.bin
  printf 'space base\n' > 'name with spaces.txt'
  printf 'кирилиця base\n' > 'кирилиця.txt'
  g add -A
  g commit -q -m base
  new_remote
  g push -q -u origin main
  sed -i 's/^line1$/FIRST/; s/^line25$/SECOND/; s/^line50$/THIRD/' lines.txt
  printf 'staged change\n' > staged.txt
  g add staged.txt
  printf 'unstaged change\n' > unstaged.txt
  printf 'staged both\n' > both.txt
  g add both.txt
  printf 'working both\n' > both.txt
  printf 'changed\n' > reverted.txt
  g mv renamed.txt renamed-now.txt
  rm -f deleted.txt
  printf '\000\001\002\377\376' > binary.bin
  printf 'space changed\n' > 'name with spaces.txt'
  printf 'кирилиця changed\n' > 'кирилиця.txt'
  printf 'untracked\n' > 'новий файл.txt'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_stash() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-03-01T00:00:00Z GIT_COMMITTER_DATE=2024-03-01T00:00:00Z
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m first
  export GIT_AUTHOR_DATE=2024-03-01T01:00:00Z GIT_COMMITTER_DATE=2024-03-01T01:00:00Z
  printf 'two\n' > a.txt
  g stash push -q -m 'first stash' -- a.txt
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_noident() {
  root=$2
  new_repo
  g config --unset user.name
  g config --unset user.email
  printf 'base\n' > file.txt
  g add file.txt
  g commit -q -m base
  printf 'changed\n' > file.txt
}

write_remotes() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-04-01T00:00:00Z GIT_COMMITTER_DATE=2024-04-01T00:00:00Z
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m first
  new_remote
  g push -q -u origin main
  mkdir -p "$root/extra.git"
  g init -q --bare "$root/extra.git"
  g remote add mirror "$root/extra.git"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_conflict() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-06-01T00:00:00Z GIT_COMMITTER_DATE=2024-06-01T00:00:00Z
  printf 'base\n' > conflict.txt
  g add conflict.txt
  g commit -q -m base
  g branch feature
  export GIT_AUTHOR_DATE=2024-06-01T01:00:00Z GIT_COMMITTER_DATE=2024-06-01T01:00:00Z
  printf 'main side\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'main change'
  g checkout -q feature
  export GIT_AUTHOR_DATE=2024-06-01T02:00:00Z GIT_COMMITTER_DATE=2024-06-01T02:00:00Z
  printf 'feature side\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'feature change'
  g checkout -q main
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_two_stashes() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-07-01T00:00:00Z GIT_COMMITTER_DATE=2024-07-01T00:00:00Z
  printf 'one\n' > a.txt
  printf 'one\n' > b.txt
  g add a.txt b.txt
  g commit -q -m first
  export GIT_AUTHOR_DATE=2024-07-01T01:00:00Z GIT_COMMITTER_DATE=2024-07-01T01:00:00Z
  printf 'two\n' > a.txt
  g stash push -q -m 'first stash' -- a.txt
  export GIT_AUTHOR_DATE=2024-07-01T02:00:00Z GIT_COMMITTER_DATE=2024-07-01T02:00:00Z
  printf 'two\n' > b.txt
  g stash push -q -m 'second stash' -- b.txt
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_stash_conflict() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-08-01T00:00:00Z GIT_COMMITTER_DATE=2024-08-01T00:00:00Z
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m base
  export GIT_AUTHOR_DATE=2024-08-01T01:00:00Z GIT_COMMITTER_DATE=2024-08-01T01:00:00Z
  printf 'two\n' > a.txt
  g stash push -q -m 'conflicting stash' -- a.txt
  export GIT_AUTHOR_DATE=2024-08-01T02:00:00Z GIT_COMMITTER_DATE=2024-08-01T02:00:00Z
  printf 'main\n' > a.txt
  g add a.txt
  g commit -q -m 'main change'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

write_integrate() {
  root=$2
  new_repo
  export GIT_AUTHOR_DATE=2024-09-01T00:00:00Z GIT_COMMITTER_DATE=2024-09-01T00:00:00Z
  printf 'base\n' > shared.txt
  printf 'base\n' > other.txt
  g add shared.txt other.txt
  g commit -q -m base
  g branch clean
  g worktree add -q -b task "$root/wt-task"
  cd "$root/wt-task"
  export GIT_AUTHOR_DATE=2024-09-01T01:00:00Z GIT_COMMITTER_DATE=2024-09-01T01:00:00Z
  printf 'task\n' > shared.txt
  g add shared.txt
  g commit -q -m 'task change'
  export GIT_AUTHOR_DATE=2024-09-01T02:00:00Z GIT_COMMITTER_DATE=2024-09-01T02:00:00Z
  printf 'task\n' > last.txt
  g add last.txt
  g commit -q -m 'task last'
  cd "$root/repo"
  export GIT_AUTHOR_DATE=2024-09-01T03:00:00Z GIT_COMMITTER_DATE=2024-09-01T03:00:00Z
  printf 'main\n' > shared.txt
  g add shared.txt
  g commit -q -m 'main change'
  g checkout -q clean
  export GIT_AUTHOR_DATE=2024-09-01T04:00:00Z GIT_COMMITTER_DATE=2024-09-01T04:00:00Z
  printf 'clean\n' > clean.txt
  g add clean.txt
  g commit -q -m 'clean work'
  g checkout -q main
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

# ---- net_ fixtures ----
# Local HTTP remote served by parity/scenes/http-remote.ts, one detached server per stand sandbox.
net_http_start() {
  if [ -s /p/http-remote.port ] && [ -s /p/http-remote.pid ] && kill -0 "$(cat /p/http-remote.pid)" 2>/dev/null; then
    return 0
  fi
  rm -f /p/http-remote.port /p/http-remote.pid
  setsid /usr/bin/node "$(dirname "$0")/http-remote.ts" --port 0 --root /p/s \
    --port-file /p/http-remote.port --pid-file /p/http-remote.pid --watch /p/s \
    >/p/http-remote.log 2>&1 < /dev/null &
  i=0
  while [ ! -s /p/http-remote.port ] && [ "$i" -lt 200 ]; do sleep 0.05; i=$((i + 1)); done
  if [ ! -s /p/http-remote.port ]; then
    printf 'http-remote did not start\n' >&2
    cat /p/http-remote.log >&2 || true
    return 1
  fi
}
net_http_base() {
  printf 'http://127.0.0.1:%s%s' "$(cat /p/http-remote.port)" "$root"
}
net_http_url() {
  printf '%s/remote.git' "$(net_http_base)"
}
net_base() {
  net_http_start
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  printf 'two\n' > README.md
  printf 'a\n' > a.txt
  g add README.md a.txt
  g commit -q -m 'second'
  printf 'three\n' > README.md
  printf 'b\n' > b.txt
  g add README.md b.txt
  g commit -q -m 'third'
  g branch feature HEAD~1
  new_remote
  git --git-dir="$root/remote.git" config http.receivepack true
  g push -q -u origin main
  g push -q -u origin feature
  g remote set-url origin "$(net_http_url)"
}

net_clone_other() {
  git clone -q "$root/remote.git" "$root/other"
  cd "$root/other"
  git config user.name Parity
  git config user.email parity@example.test
  git config commit.gpgsign false
}

net_http_plain() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-01T00:00:00Z GIT_COMMITTER_DATE=2025-01-01T00:00:00Z
  net_base
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

# Git reaches modules.invalid through a stand-in for ssh that serves the
# repositories of this stand. Any other host gets the real ssh.
net_ssh_address() {
  cat > /p/ssh-local <<'SSH'
#!/bin/sh
for last in "$@"; do :; done
case " $* " in
  *" -G "*) exit 0 ;;
  *modules.invalid*) exec sh -c "$(printf %s "$last" | sed 's/^git-/git /')" ;;
esac
exec ssh "$@"
SSH
  chmod +x /p/ssh-local
  HOME=/p/home git config --global core.sshCommand /p/ssh-local
  g remote set-url origin "ssh://git@modules.invalid$root/remote.git"
}

# A project with a submodule by relative address, one inside it, and a file
# whose content Git LFS would fetch. Every checkout here is still empty.
net_http_modules() {
  root=$2
  export GIT_AUTHOR_DATE=2025-03-01T00:00:00Z GIT_COMMITTER_DATE=2025-03-01T00:00:00Z
  net_base
  for name in inner outer; do
    git init -q --bare -b main "$root/$name.git"
    git clone -q "$root/$name.git" "$root/work-$name" 2>/dev/null
    (
      cd "$root/work-$name"
      git config user.name Parity; git config user.email parity@example.invalid
      echo "$name" > "$name.txt"
      if [ "$name" = outer ]; then
        printf '[submodule "deep"]\n\tpath = deep\n\turl = ../inner.git\n' > .gitmodules
        git add .gitmodules
        git update-index --add --cacheinfo "160000,$(git --git-dir="$root/inner.git" rev-parse main),deep"
      fi
      git add "$name.txt"; git commit -q -m "$name"; git push -q origin HEAD:main
    )
    rm -rf "$root/work-$name"
  done
  mkdir -p parts
  printf '[submodule "outer"]\n\tpath = parts/outer\n\turl = ../outer.git\n[submodule "gone"]\n\tpath = gone\n\turl = ../gone.git\n' > .gitmodules
  g add .gitmodules
  g update-index --add --cacheinfo "160000,$(git --git-dir="$root/outer.git" rev-parse main),parts/outer"
  if [ "${3:-}" != whole ]; then
    g update-index --add --cacheinfo "160000,1111111111111111111111111111111111111111,gone"
  fi
  g commit -q -m modules
  net_ssh_address
  git push -q "$root/remote.git" HEAD:main
  git update-ref refs/remotes/origin/main HEAD
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_ssh_plain() {
  net_http_plain "$1" "$2"
  net_ssh_address
}

net_http_gone() {
  net_http_plain "$1" "$2"
  rm -rf "$root/remote.git"
}

net_http_modules_whole() { net_http_modules "$1" "$2" whole; }

net_http_pointer() {
  root=$2
  export GIT_AUTHOR_DATE=2025-03-02T00:00:00Z GIT_COMMITTER_DATE=2025-03-02T00:00:00Z
  net_base
  printf '*.bin filter=lfs diff=lfs merge=lfs -text\n' > .gitattributes
  printf 'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n' > big.bin
  g add .gitattributes big.bin
  g commit -q -m pointer
  net_ssh_address
  git push -q "$root/remote.git" HEAD:main
  git update-ref refs/remotes/origin/main HEAD
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_ff() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-02T00:00:00Z GIT_COMMITTER_DATE=2025-01-02T00:00:00Z
  net_base
  net_clone_other
  export GIT_AUTHOR_DATE=2025-01-02T01:00:00Z GIT_COMMITTER_DATE=2025-01-02T01:00:00Z
  printf 'remote advance\n' > remote.txt
  git add remote.txt
  git commit -q -m 'remote advance'
  git push -q origin main
  cd "$root/repo"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_diverged() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-03T00:00:00Z GIT_COMMITTER_DATE=2025-01-03T00:00:00Z
  net_base
  net_clone_other
  export GIT_AUTHOR_DATE=2025-01-03T01:00:00Z GIT_COMMITTER_DATE=2025-01-03T01:00:00Z
  printf 'remote side\n' > remote.txt
  git add remote.txt
  git commit -q -m 'remote change'
  git push -q origin main
  cd "$root/repo"
  export GIT_AUTHOR_DATE=2025-01-03T02:00:00Z GIT_COMMITTER_DATE=2025-01-03T02:00:00Z
  printf 'local side\n' > local.txt
  g add local.txt
  g commit -q -m 'local change'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_conflict() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-04T00:00:00Z GIT_COMMITTER_DATE=2025-01-04T00:00:00Z
  new_repo
  printf 'base\n' > conflict.txt
  g add conflict.txt
  g commit -q -m base
  new_remote
  git --git-dir="$root/remote.git" config http.receivepack true
  g push -q -u origin main
  net_http_start
  g remote set-url origin "$(net_http_url)"
  net_clone_other
  export GIT_AUTHOR_DATE=2025-01-04T01:00:00Z GIT_COMMITTER_DATE=2025-01-04T01:00:00Z
  printf 'remote side\n' > conflict.txt
  git add conflict.txt
  git commit -q -m 'remote conflict'
  git push -q origin main
  cd "$root/repo"
  export GIT_AUTHOR_DATE=2025-01-04T02:00:00Z GIT_COMMITTER_DATE=2025-01-04T02:00:00Z
  printf 'local side\n' > conflict.txt
  g add conflict.txt
  g commit -q -m 'local conflict'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_dirty() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-05T00:00:00Z GIT_COMMITTER_DATE=2025-01-05T00:00:00Z
  net_base
  net_clone_other
  export GIT_AUTHOR_DATE=2025-01-05T01:00:00Z GIT_COMMITTER_DATE=2025-01-05T01:00:00Z
  printf 'remote advance\n' > remote.txt
  git add remote.txt
  git commit -q -m 'remote advance'
  git push -q origin main
  cd "$root/repo"
  printf 'dirty working tree\n' > README.md
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_reject() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-06T00:00:00Z GIT_COMMITTER_DATE=2025-01-06T00:00:00Z
  net_base
  net_clone_other
  export GIT_AUTHOR_DATE=2025-01-06T01:00:00Z GIT_COMMITTER_DATE=2025-01-06T01:00:00Z
  printf 'remote ahead\n' > remote.txt
  git add remote.txt
  git commit -q -m 'remote ahead'
  git push -q origin main
  cd "$root/repo"
  export GIT_AUTHOR_DATE=2025-01-06T02:00:00Z GIT_COMMITTER_DATE=2025-01-06T02:00:00Z
  printf 'local diverged\n' > local.txt
  g add local.txt
  g commit -q -m 'local diverged'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_firstpush() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-07T00:00:00Z GIT_COMMITTER_DATE=2025-01-07T00:00:00Z
  net_base
  g checkout -q -b topic
  export GIT_AUTHOR_DATE=2025-01-07T01:00:00Z GIT_COMMITTER_DATE=2025-01-07T01:00:00Z
  printf 'topic\n' > topic.txt
  g add topic.txt
  g commit -q -m 'topic commit'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_emptyremote() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-08T00:00:00Z GIT_COMMITTER_DATE=2025-01-08T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  mkdir -p "$root/remote.git"
  g init -q --bare "$root/remote.git"
  git --git-dir="$root/remote.git" symbolic-ref HEAD refs/heads/main
  git --git-dir="$root/remote.git" config http.receivepack true
  net_http_start
  g remote add origin "$(net_http_url)"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_tags() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-09T00:00:00Z GIT_COMMITTER_DATE=2025-01-09T00:00:00Z
  net_base
  export GIT_AUTHOR_DATE=2025-01-09T01:00:00Z GIT_COMMITTER_DATE=2025-01-09T01:00:00Z
  g tag v1
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_delete() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-10T00:00:00Z GIT_COMMITTER_DATE=2025-01-10T00:00:00Z
  net_base
  g push -q "$root/remote.git" feature:extra
  g update-ref refs/remotes/origin/extra refs/heads/feature
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_multi() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-11T00:00:00Z GIT_COMMITTER_DATE=2025-01-11T00:00:00Z
  net_base
  mkdir -p "$root/upstream.git"
  g init -q --bare "$root/upstream.git"
  git --git-dir="$root/upstream.git" symbolic-ref HEAD refs/heads/main
  git --git-dir="$root/upstream.git" config http.receivepack true
  g push -q "$root/upstream.git" main
  g remote add upstream "$root/upstream.git"
  g fetch -q upstream
  g branch --set-upstream-to=upstream/main main
  g remote set-url upstream "$(net_http_base)/upstream.git"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_updated() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-12T00:00:00Z GIT_COMMITTER_DATE=2025-01-12T00:00:00Z
  net_base
  net_clone_other
  git checkout -q feature
  export GIT_AUTHOR_DATE=2025-01-12T01:00:00Z GIT_COMMITTER_DATE=2025-01-12T01:00:00Z
  printf 'feature advance\n' > feature.txt
  git add feature.txt
  git commit -q -m 'feature advance'
  git push -q origin feature
  cd "$root/repo"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_auth() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-13T00:00:00Z GIT_COMMITTER_DATE=2025-01-13T00:00:00Z
  net_base
  g remote set-url origin "http://127.0.0.1:$(cat /p/http-remote.port)/auth${root}/remote.git"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_http_credentials() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-14T00:00:00Z GIT_COMMITTER_DATE=2025-01-14T00:00:00Z
  net_base
  g remote set-url origin "http://parity:secret@127.0.0.1:$(cat /p/http-remote.port)${root}/remote.git"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_closed() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-15T00:00:00Z GIT_COMMITTER_DATE=2025-01-15T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  g remote add origin "http://127.0.0.1:1/s/$(basename "$root")/remote.git"
  g branch feature
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_ssh_invalid() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-16T00:00:00Z GIT_COMMITTER_DATE=2025-01-16T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  g remote add origin "git@example.invalid:org/project.git"
  g remote add loopback "ssh://git@127.0.0.1:1/org/project.git"
  g branch feature
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_no_remote() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-17T00:00:00Z GIT_COMMITTER_DATE=2025-01-17T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  printf 'two\n' > README.md
  g add README.md
  g commit -q -m 'second'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_local_only() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-18T00:00:00Z GIT_COMMITTER_DATE=2025-01-18T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  printf 'two\n' > README.md
  g add README.md
  g commit -q -m 'second'
  new_remote
  g push -q -u origin main
  g remote add filemirror "file://$root/remote.git"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

# ---- wt_ fixtures ----
wt_plain() {
  root=$2
  export GIT_AUTHOR_DATE=2024-11-01T00:00:00Z GIT_COMMITTER_DATE=2024-11-01T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  export GIT_AUTHOR_DATE=2024-11-01T01:00:00Z GIT_COMMITTER_DATE=2024-11-01T01:00:00Z
  printf 'one\ntwo\n' > README.md
  printf 'a\n' > a.txt
  g add README.md a.txt
  g commit -q -m 'second'
  export GIT_AUTHOR_DATE=2024-11-01T02:00:00Z GIT_COMMITTER_DATE=2024-11-01T02:00:00Z
  printf 'one\ntwo\nthree\n' > README.md
  printf 'b\n' > b.txt
  g add README.md b.txt
  g commit -q -m 'third'
  g branch feature HEAD~1
  g branch fix HEAD
  g config branch.main.openchamberPinned '1700000000001 main-list'
  new_remote
  g push -q -u origin main
  g push -q origin feature fix
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

wt_worktrees() {
  wt_plain "$1" "$2"
  root=$2
  cd "$root/repo"
  g worktree add -q "$root/wt-feature" feature
  g worktree add -q --detach "$root/wt-old" HEAD~1
  g config branch.feature.description 'Feature task'
  g config branch.feature.openchamberPinned '1700000000000 list-feature'
}

wt_arch() {
  root=$2
  export GIT_AUTHOR_DATE=2024-11-02T00:00:00Z GIT_COMMITTER_DATE=2024-11-02T00:00:00Z
  new_repo
  printf '# Base\n' > README.md
  printf 'gone\n' > gone.txt
  printf 'secret.env\n' > .gitignore
  g add README.md gone.txt .gitignore
  g commit -q -m 'base'
  export GIT_AUTHOR_DATE=2024-11-02T01:00:00Z GIT_COMMITTER_DATE=2024-11-02T01:00:00Z
  printf 'second\n' > second.txt
  g add second.txt
  g commit -q -m 'second'
  new_remote
  g push -q -u origin main
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

wt_setup() {
  root=$2
  export GIT_AUTHOR_DATE=2024-11-03T00:00:00Z GIT_COMMITTER_DATE=2024-11-03T00:00:00Z
  new_repo
  printf 'local.env\ncache/\n' > .gitignore
  printf 'setup base\n' > README.md
  g add .gitignore README.md
  g commit -q -m 'base'
  new_remote
  g push -q -u origin main
  printf 'LOCAL=1\n' > local.env
  printf 'UNREGISTERED=1\n' > other.env
  mkdir -p cache
  printf 'cached\n' > cache/entry.txt
  printf '["local.env"]\n' > .git/openchamber-carried-files.json
  chmod 600 .git/openchamber-carried-files.json
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

wt_sub() {
  root=$2
  export GIT_AUTHOR_DATE=2024-11-04T00:00:00Z GIT_COMMITTER_DATE=2024-11-04T00:00:00Z
  new_repo
  printf 'root\n' > root.txt
  g add root.txt
  g commit -q -m 'root first'
  new_remote
  g push -q -u origin main
  mkdir -p "$root/subrepo"
  cd "$root/subrepo"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  printf 'lib one\n' > lib.txt
  g add lib.txt
  g commit -q -m 'sub one'
  g clone -q --bare "$root/subrepo" "$root/sub.git"
  git --git-dir="$root/sub.git" symbolic-ref HEAD refs/heads/main
  cd "$root/repo"
  g config protocol.file.allow always
  g -c protocol.file.allow=always submodule add -q "$root/sub.git" libs/sub
  g commit -q -m 'add submodule'
  g push -q origin main
  g worktree add -q "$root/wt-sub" -b subwork
  git -C "$root/wt-sub" -c protocol.file.allow=always submodule update --init -q
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

wt_sub_noremote() {
  root=$2
  export GIT_AUTHOR_DATE=2024-11-05T00:00:00Z GIT_COMMITTER_DATE=2024-11-05T00:00:00Z
  new_repo
  printf 'root\n' > root.txt
  g add root.txt
  g commit -q -m 'root first'
  mkdir -p "$root/subrepo"
  cd "$root/subrepo"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  printf 'lib one\n' > lib.txt
  g add lib.txt
  g commit -q -m 'sub one'
  g clone -q --bare "$root/subrepo" "$root/sub.git"
  git --git-dir="$root/sub.git" symbolic-ref HEAD refs/heads/main
  cd "$root/repo"
  g config protocol.file.allow always
  g -c protocol.file.allow=always submodule add -q "$root/sub.git" libs/sub
  g commit -q -m 'add submodule'
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

wt_trust() {
  root=$2
  wt_plain "$1" "$2"
  root=$2
  cd "$root/repo"
  g worktree add -q "$root/wt-trust" -b fork
  printf '#!/bin/sh\nexit 0\n' > .git/hooks/post-checkout
  chmod 755 .git/hooks/post-checkout
  case "$root" in */.fixtures/*) return 0 ;; esac
  if [ -d /p/data ]; then
    node -e '
const fs=require("fs"),crypto=require("crypto"),cp=require("child_process"),path=require("path");
const root=process.argv[1], repo=path.join(root,"repo"), wt=path.join(root,"wt-trust");
const sha=(s)=>crypto.createHash("sha256").update(s).digest("base64url");
const common=fs.realpathSync(cp.execFileSync("git",["-C",repo,"rev-parse","--path-format=absolute","--git-common-dir"]).toString().trim());
const cstat=fs.statSync(common);
const repoId="repo_"+"A".repeat(43);
fs.mkdirSync("/p/data/repository-identities",{recursive:true});
fs.writeFileSync("/p/data/repository-identities/"+sha(common)+".json",JSON.stringify({version:1,ino:String(cstat.ino),birthtimeMs:cstat.birthtimeMs,repositoryId:repoId}));
const gitdir=fs.realpathSync(cp.execFileSync("git",["-C",wt,"rev-parse","--path-format=absolute","--git-dir"]).toString().trim());
const st=fs.statSync(gitdir);
const head=cp.execFileSync("git",["-C",wt,"rev-parse","HEAD"]).toString().trim();
const wtId="worktree_"+sha(repoId+"\0"+gitdir+"\0"+String(st.dev)+"\0"+String(st.ino));
const rec={worktreeId:wtId,repositoryId:repoId,gitDirectory:gitdir,revision:1,provenance:{kind:"contributor-fork",remoteName:"origin",endpointFingerprint:"fp-one",sourceSha:head,sourceRef:"refs/heads/fork",sourceProjectId:"proj-one",targetProjectId:"proj-two",provider:"github",instance:"github.com",accountId:"acct-one",bindingRevision:1,primaryRemote:"origin",projectId:"project-one",setupCommand:"printf trusted > trust-marker.txt"}};
fs.writeFileSync("/p/data/git-contributor-provenance.json",JSON.stringify({version:1,records:[rec]}),{mode:0o600});
fs.chmodSync("/p/data/git-contributor-provenance.json",0o600);
' "$root"
  fi
}

net_ssh_keys() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-19T00:00:00Z GIT_COMMITTER_DATE=2025-01-19T00:00:00Z
  net_base
  rm -rf /p/home/.ssh
  mkdir -p /p/home/.ssh
  chmod 700 /p/home/.ssh
  cat > /p/home/.ssh/id_encrypted <<'KEY'
-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAACmFlczI1Ni1jdHIAAAAGYmNyeXB0AAAAGAAAABDw9d1moR
G3lLK6yyHTszyjAAAAGAAAAAEAAAAzAAAAC3NzaC1lZDI1NTE5AAAAICF/ElSjP6XQEqQJ
x7Y7MT5iNAPczppoG0OMzjPNvZlpAAAAoGX5U2ps+284N40AYKqaZnlkFEpLy6ggoDF9CS
2B7+6l3NJPK5M5GvALEm0cbxfb/fLhYErvxaE6e1x+6+bxgaduax6umL/9IxFbxK+Jt6rk
cReZiBCQWDa/J4CsG/tW9dl2gHvSiofop9Xhid01JYjNYU587rdvJlHOcxc15u3gRimKdp
4DIjnEBB3B/Iw+I9moBdJtTJxly/w5Hu0+3iU=
-----END OPENSSH PRIVATE KEY-----
KEY
  chmod 600 /p/home/.ssh/id_encrypted
  cp /p/home/.ssh/id_encrypted /p/home/.ssh/id_insecure
  chmod 644 /p/home/.ssh/id_insecure
  printf 'Host *\n' > /p/home/.ssh/config
  chmod 600 /p/home/.ssh/config
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_ssh_saved() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-20T00:00:00Z GIT_COMMITTER_DATE=2025-01-20T00:00:00Z
  net_base
  rm -rf /p/home/.ssh
  mkdir -p /p/data/git-ssh-private-keys
  chmod 700 /p/data/git-ssh-private-keys
  cat > /p/data/git-ssh-private-keys/ssh_fixed.key <<'KEY'
-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACAV2kybNglGJHUB4C9SH7/rStu/UR2NP10lt9YgqYfezwAAAJhrwf65a8H+
uQAAAAtzc2gtZWQyNTUxOQAAACAV2kybNglGJHUB4C9SH7/rStu/UR2NP10lt9YgqYfezw
AAAECnyNQ5ivokde8TiWRASy0WfUmfojAuos7m2Vh43XlypBXaTJs2CUYkdQHgL1Ifv+tK
279RHY0/XSW31iCph97PAAAAEHBhcml0eSBmaXhlZCBrZXkBAgMEBQ==
-----END OPENSSH PRIVATE KEY-----
KEY
  chmod 600 /p/data/git-ssh-private-keys/ssh_fixed.key
  cat > /p/data/git-ssh-credentials.json <<'JSON'
{
  "version": 1,
  "keys": [
    {
      "id": "ssh_fixed",
      "privateKeyPath": "/p/data/git-ssh-private-keys/ssh_fixed.key",
      "fingerprint": "SHA256:FF17HcMNiJtmZErqCVC2gOVjZTlaVbfYpsmRprF6/mU"
    }
  ]
}
JSON
  chmod 600 /p/data/git-ssh-credentials.json
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_https_closed() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-21T00:00:00Z GIT_COMMITTER_DATE=2025-01-21T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  g remote add origin "https://127.0.0.1:1/org/project.git"
  g branch feature
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_contributor_ready() {
  root=$2
  export GIT_AUTHOR_DATE=2025-01-22T00:00:00Z GIT_COMMITTER_DATE=2025-01-22T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  printf 'two\n' > README.md
  printf 'a\n' > a.txt
  g add README.md a.txt
  g commit -q -m 'second'
  g branch feature HEAD~1
  g remote add origin https://example.invalid/org/repo.git
  printf '/s/net_contributor_ready/\n' > marker.txt
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
  ROOT="$root" node <<'JS'
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = process.env.ROOT;
const repo = path.join(root, 'repo');
const gitDir = fs.realpathSync(path.join(repo, '.git'));
const gitStat = fs.statSync(gitDir);
const fixedId = 'repo_' + 'A'.repeat(43);
const url = 'https://example.invalid/org/repo.git';
const digest = (...values) => crypto.createHash('sha256').update(values.join('\0')).digest('base64url');
const fingerprint = (raw) => {
  const parsed = new URL(raw);
  parsed.username = '';
  parsed.password = '';
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.search = '';
  parsed.hash = '';
  return crypto.createHash('sha256').update(parsed.toString().replace(/\/$/, '')).digest('base64url');
};
const fp = fingerprint(url);
const remotes = [{ name: 'origin', fetch: fp, push: fp }];
const configRevision = digest('repository-config-v2', fixedId, JSON.stringify(remotes));
const sourceSha = require('child_process').execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const worktreeId = 'worktree_' + crypto.createHash('sha256').update(`${fixedId}\0${gitDir}\0${gitStat.dev}\0${gitStat.ino}`).digest('base64url');
const data = '/p/data';
fs.mkdirSync(path.join(data, 'repository-identities'), { recursive: true });
const idFile = path.join(data, 'repository-identities', `${digest(gitDir)}.json`);
fs.writeFileSync(idFile, JSON.stringify({ version: 1, ino: String(gitStat.ino), birthtimeMs: gitStat.birthtimeMs, repositoryId: fixedId }) + '\n', { mode: 0o600 });
fs.chmodSync(idFile, 0o600);
const binding = {
  version: 2,
  repositories: {
    [fixedId]: {
      revision: 1,
      binding: {
        repositoryId: fixedId,
        revision: 1,
        state: 'bound',
        configRevision,
        providers: [],
        remotes: [
          {
            name: 'origin',
            fetch: { displayUrl: url, fingerprint: fp },
            push: { displayUrl: url, fingerprint: fp },
            mode: 'managed',
            credentialId: 'credential-one',
            readiness: 'ready',
          },
        ],
        auxiliary: [],
      },
    },
  },
};
const bindingFile = path.join(data, 'source-control-bindings.json');
fs.writeFileSync(bindingFile, JSON.stringify(binding, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(bindingFile, 0o600);
const provenance = {
  version: 1,
  records: [
    {
      worktreeId,
      repositoryId: fixedId,
      revision: 2,
      gitDirectory: gitDir,
      provenance: {
        kind: 'contributor-fork',
        remoteName: 'origin',
        endpointFingerprint: fp,
        sourceSha,
        sourceRef: 'refs/heads/main',
        sourceProjectId: 'project-source',
        targetProjectId: 'project-target',
        provider: 'github',
        instance: 'github.com',
        accountId: 'account-one',
        bindingRevision: 1,
        primaryRemote: 'origin',
        projectId: 'project-one',
        setupCommand: '',
      },
    },
  ],
};
const provenanceFile = path.join(data, 'git-contributor-provenance.json');
fs.writeFileSync(provenanceFile, JSON.stringify(provenance, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(provenanceFile, 0o600);
JS
}


read_bare() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m 'first'
  g init -q --bare "$root/bare.git"
  g push -q "$root/bare.git" main
  rm -rf "$root/repo"
  mv "$root/bare.git" "$root/repo"
}

net_http_slow() {
  root=$2
  export GIT_AUTHOR_DATE=2025-02-01T00:00:00Z GIT_COMMITTER_DATE=2025-02-01T00:00:00Z
  net_base
  printf '4000\n' > "$root/.http-delay"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_ssh_import() {
  root=$2
  export GIT_AUTHOR_DATE=2025-02-02T00:00:00Z GIT_COMMITTER_DATE=2025-02-02T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  rm -f /p/data/git-ssh-credentials.json /p/data/git-ssh-credentials.json.lock
  rm -rf /p/data/git-ssh-private-keys
  rm -rf /p/home/.ssh
  mkdir -p /p/home/.ssh
  chmod 700 /p/home/.ssh
  cat > /p/home/.ssh/id_ed25519 <<'KEY'
-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACAV2kybNglGJHUB4C9SH7/rStu/UR2NP10lt9YgqYfezwAAAJhrwf65a8H+
uQAAAAtzc2gtZWQyNTUxOQAAACAV2kybNglGJHUB4C9SH7/rStu/UR2NP10lt9YgqYfezw
AAAECnyNQ5ivokde8TiWRASy0WfUmfojAuos7m2Vh43XlypBXaTJs2CUYkdQHgL1Ifv+tK
279RHY0/XSW31iCph97PAAAAEHBhcml0eSBmaXhlZCBrZXkBAgMEBQ==
-----END OPENSSH PRIVATE KEY-----
KEY
  chmod 600 /p/home/.ssh/id_ed25519
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_repo_credential() {
  root=$2
  export GIT_AUTHOR_DATE=2025-02-03T00:00:00Z GIT_COMMITTER_DATE=2025-02-03T00:00:00Z
  new_repo
  printf 'one\n' > README.md
  g add README.md
  g commit -q -m 'first'
  mkdir -p "$root/secretrepo"
  cd "$root/secretrepo"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  g commit -q --allow-empty -m 'fixture commit'
  secret=$(node -e 'const fs=require("fs"); const p="/p/data/git-credential-endpoint.json"; process.stdout.write(JSON.parse(fs.readFileSync(p,"utf8")).secret)')
  g config user.name "$secret"
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}

net_review_ready() {
  root=$2
  export GIT_AUTHOR_DATE=2025-02-04T00:00:00Z GIT_COMMITTER_DATE=2025-02-04T00:00:00Z
  net_base
  printf '/s/net_review_ready/\n' > marker.txt
  unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE
  ROOT="$root" node <<'JS'
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = process.env.ROOT;
const repo = path.join(root, 'repo');
const gitDir = fs.realpathSync(path.join(repo, '.git'));
const gitStat = fs.statSync(gitDir);
const fixedId = 'repo_' + 'B'.repeat(43);
const url = require('child_process').execFileSync('git', ['-C', repo, 'config', 'remote.origin.url'], { encoding: 'utf8' }).trim();
const digest = (...values) => crypto.createHash('sha256').update(values.join('\0')).digest('base64url');
const fingerprint = (raw) => {
  const parsed = new URL(raw);
  parsed.username = '';
  parsed.password = '';
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.search = '';
  parsed.hash = '';
  return crypto.createHash('sha256').update(parsed.toString().replace(/\/$/, '')).digest('base64url');
};
const fp = fingerprint(url);
const remotes = [{ name: 'origin', fetch: fp, push: fp }];
const configRevision = digest('repository-config-v2', fixedId, JSON.stringify(remotes));
const worktreeId = 'worktree_' + crypto.createHash('sha256').update(`${fixedId}\0${gitDir}\0${gitStat.dev}\0${gitStat.ino}`).digest('base64url');
const data = '/p/data';
fs.mkdirSync(path.join(data, 'repository-identities'), { recursive: true });
const idFile = path.join(data, 'repository-identities', `${digest(gitDir)}.json`);
fs.writeFileSync(idFile, JSON.stringify({ version: 1, ino: String(gitStat.ino), birthtimeMs: gitStat.birthtimeMs, repositoryId: fixedId }) + '\n', { mode: 0o600 });
fs.chmodSync(idFile, 0o600);
const point = { displayUrl: url, fingerprint: fp };
const binding = {
  version: 2,
  repositories: {
    [fixedId]: {
      revision: 1,
      binding: {
        repositoryId: fixedId,
        revision: 1,
        state: 'bound',
        configRevision,
        providers: [
          {
            provider: 'gerrit',
            instance: 'https://example.invalid',
            accountId: 'account-one',
            primaryRemote: 'origin',
            readiness: 'ready',
            endpoint: point,
            repository: { owner: 'team', name: 'repo' },
          },
        ],
        remotes: [
          { name: 'origin', fetch: point, push: point, mode: 'system', readiness: 'ready' },
        ],
        auxiliary: [],
      },
    },
  },
};
const bindingFile = path.join(data, 'source-control-bindings.json');
fs.writeFileSync(bindingFile, JSON.stringify(binding, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(bindingFile, 0o600);
JS
}


read_blame_edge() {
  root=$2
  new_repo
  printf 'caf\351\n' > win.txt
  yes x | head -n 50001 > many.txt || true
  g add win.txt many.txt
  g commit -q -m 'edge'
}

read_submodule_conflict() {
  root=$2
  new_repo
  printf 'root\n' > root.txt
  g add root.txt
  g commit -q -m 'root'
  mkdir -p "$root/sub"
  cd "$root/sub"
  g init -q
  g config user.name Parity
  g config user.email parity@example.test
  printf 'base\n' > lib.txt
  g add lib.txt
  g commit -q -m 'sub base'
  s1=$(git rev-parse HEAD)
  cd "$root/repo"
  g -c protocol.file.allow=always submodule add -q "$root/sub" sub
  g commit -q -m 'add sub'
  g branch feature
  cd "$root/repo/sub"
  git config user.name Parity
  git config user.email parity@example.test
  git checkout -q -B main
  printf 'main\n' > lib.txt
  git add lib.txt
  git commit -q -m 'main sub'
  cd "$root/repo"
  g add sub
  g commit -q -m 'main pointer'
  g checkout -q feature
  cd "$root/repo/sub"
  git checkout -q "$s1"
  printf 'feature\n' > lib.txt
  git add lib.txt
  git commit -q -m 'feature sub'
  cd "$root/repo"
  g add sub
  g commit -q -m 'feature pointer'
  g checkout -q main
}

read_remote_fetch() {
  root=$2
  new_repo
  printf 'one\n' > a.txt
  g add a.txt
  g commit -q -m 'first'
  new_remote
  g push -q -u origin main
  g checkout -q -b extra
  printf 'extra\n' > extra.txt
  g add extra.txt
  g commit -q -m 'extra'
  g push -q origin extra
  g checkout -q main
  g branch -q -D extra
  git update-ref -d refs/remotes/origin/extra
}

name=$1
root=$2
"$name" "$name" "$root"

