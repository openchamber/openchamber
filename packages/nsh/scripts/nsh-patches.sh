#!/bin/sh
# Prepares the NSH crates this package builds with patches of its own
# (patches/nsh) and points Cargo at them. scripts/nsh runs it before every
# command; run it by hand only to see what it does.
#
#   packages/nsh/scripts/nsh-patches.sh
#
# The patched crates are the exact sources crates.io publishes for the
# pinned version (the registry's copy, or a download checked against the
# SHA-256 in patches/nsh/crates, which also names the version of a crate that
# is not NSH's own), with patches/nsh/series applied in order,
# in $OPENCHAMBER_NSH_HOME/nsh-patched-<version>/<revision>. Worktrees on
# the same patch revision use the same sources and artifacts. Different
# revisions never replace a tree that another build might be reading.
#
# Cargo takes the tree through [patch.crates-io] in .cargo/config.toml of
# this package (written here, ignored by Git): scripts/nsh runs nsh from the
# package's directory, so every cargo nsh starts reads it.
#
# With OPENCHAMBER_NSH_ONE_TREE=1 Cargo gets the tree at one path that stays
# the same (nsh-patched-<version>/current), where only the files that differ
# are written. Cargo tells crates apart by their path, so in a new one every
# crate compiles again; here only the patched ones and what uses them do.
# Only for a home where nobody builds another revision at the same time.
#
# OPENCHAMBER_NSH_PATCH_WORK names a tree to use instead, laid out as
# crates/<name> (the tree a patch is written in); nothing is generated then.
set -eu

package="$(cd "$(dirname "$0")/.." && pwd)"
home="${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}"
patches="$package/patches/nsh"
version="$(sed -n 's/^NSH_PINNED_VERSION=//p' "$package/scripts/nsh")"
tree="$home/nsh-patched-$version"
config="$package/.cargo/config.toml"

if [ -n "${OPENCHAMBER_NSH_PATCH_WORK:-}" ]; then
  tree="$OPENCHAMBER_NSH_PATCH_WORK"
else
  revision="$(
    {
      shasum -a 256 < "$patches/crates"
      shasum -a 256 < "$patches/series"
      while read -r patch; do
        [ -n "$patch" ] || continue
        shasum -a 256 < "$patches/$patch"
      done < "$patches/series"
    } | shasum -a 256 | cut -d' ' -f1
  )"
  tree="$tree/$revision"
  if [ ! -d "$tree" ]; then
    mkdir -p "$(dirname "$tree")"
    work="$(mktemp -d "$(dirname "$tree")/prepare.XXXXXX")"
    trap 'rm -rf "$work"' EXIT
    mkdir -p "$work/crates"
    registry="$(ls -d "${CARGO_HOME:-$HOME/.cargo}"/registry/src/index.crates.io-* 2>/dev/null | head -1 || true)"
    while read -r name sum own; do
      [ -n "$name" ] || continue
      release="${own:-$version}"
      if [ -n "$registry" ] && [ -d "$registry/$name-$release" ]; then
        cp -R "$registry/$name-$release" "$work/crates/$name"
      else
        crate="$work/$name.crate"
        curl -fsSL "https://static.crates.io/crates/$name/$name-$release.crate" -o "$crate"
        if [ "$(shasum -a 256 "$crate" | cut -d' ' -f1)" != "$sum" ]; then
          echo "nsh-patches.sh: $name $release does not match its checksum" >&2
          exit 1
        fi
        # Without a drive letter in its arguments: tar takes E:/ for another machine.
        (cd "$work/crates" && tar -xzf "../$name.crate")
        mv "$work/crates/$name-$release" "$work/crates/$name"
        rm "$crate"
      fi
      # The published lock is the crate's own; the app's workspace resolves.
      rm -f "$work/crates/$name/Cargo.lock"
    done < "$patches/crates"
    while read -r patch; do
      [ -n "$patch" ] || continue
      (cd "$work" && git apply --whitespace=nowarn "$patches/$patch") || {
        echo "nsh-patches.sh: $patch does not apply to NSH $version" >&2
        exit 1
      }
    done < "$patches/series"
    # Publish the whole directory in one rename. A concurrent publisher
    # can win, but its non-empty directory cannot be replaced.
    node -e '
      const fs = require("node:fs");
      const [, source, target] = process.argv;
      try {
        fs.renameSync(source, target);
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
      }
    ' "$work" "$tree"
    rm -rf "$work"
    trap - EXIT
  fi
  if [ "${OPENCHAMBER_NSH_ONE_TREE:-}" = 1 ]; then
    # Compared by content. A file that is the same keeps its time, and one that is written gets a new one, which Cargo goes by.
    # Node and not rsync, which Git Bash on Windows does not have. Written under another name first: a stopped run leaves no half file.
    current="$home/nsh-patched-$version/current"
    mkdir -p "$current"
    node -e '
      const fs = require("node:fs");
      const { join } = require("node:path");
      const [, source, target] = process.argv;
      const mirror = (from, to) => {
        const names = fs.readdirSync(from);
        for (const name of fs.readdirSync(to)) if (!names.includes(name)) fs.rmSync(join(to, name), { recursive: true, force: true });
        for (const name of names) {
          const [ours, theirs] = [join(from, name), join(to, name)];
          const wanted = fs.lstatSync(ours);
          const found = fs.lstatSync(theirs, { throwIfNoEntry: false });
          if (wanted.isDirectory()) {
            if (!found?.isDirectory()) {
              fs.rmSync(theirs, { force: true });
              fs.mkdirSync(theirs);
            }
            mirror(ours, theirs);
          } else if (wanted.isSymbolicLink()) {
            const link = fs.readlinkSync(ours);
            if (found?.isSymbolicLink() && fs.readlinkSync(theirs) === link) continue;
            fs.rmSync(theirs, { recursive: true, force: true });
            fs.symlinkSync(link, theirs);
          } else {
            const bytes = fs.readFileSync(ours);
            if (!found?.isFile() || !bytes.equals(fs.readFileSync(theirs))) {
              if (found?.isDirectory()) fs.rmSync(theirs, { recursive: true, force: true });
              fs.writeFileSync(`${theirs}.next`, bytes);
              fs.renameSync(`${theirs}.next`, theirs);
            }
            if ((fs.statSync(theirs).mode & 0o777) !== (wanted.mode & 0o777)) fs.chmodSync(theirs, wanted.mode & 0o777);
          }
        }
      };
      mirror(source, target);
    ' "$tree" "$current"
    tree="$current"
  fi
fi

# opencode-kit takes patches of ours too (patches/opencode-kit): its
# opencode-rune checkout at the rev ext/openchamber-native pins, with the
# series applied, in $OPENCHAMBER_NSH_HOME/opencode-rune-patched/<revision>.
# The whole workspace is copied (cloned where the filesystem can), because
# opencode-kit inherits its workspace's fields.
kit_patches="$package/patches/opencode-kit"
kit_rev="$(sed -n 's/^opencode-kit = .*rev = "\([0-9a-f]*\)".*/\1/p' "$package/ext/openchamber-native/Cargo.toml")"
kit_revision="$(
  {
    echo "$kit_rev"
    while read -r patch; do
      [ -n "$patch" ] || continue
      shasum -a 256 < "$kit_patches/$patch"
    done < "$kit_patches/series"
  } | shasum -a 256 | cut -d' ' -f1
)"
kit_tree="$home/opencode-rune-patched/$kit_revision"
if [ ! -d "$kit_tree" ]; then
  mkdir -p "$(dirname "$kit_tree")"
  kit_work="$(mktemp -d "$(dirname "$kit_tree")/prepare.XXXXXX")"
  trap 'rm -rf "$kit_work"' EXIT
  checkout="$(ls -d "${CARGO_HOME:-$HOME/.cargo}"/git/checkouts/opencode-rune-*/"$(printf %.7s "$kit_rev")" 2>/dev/null | head -1 || true)"
  if [ -n "$checkout" ]; then
    cp -Rc "$checkout/." "$kit_work/" 2>/dev/null || cp -R "$checkout/." "$kit_work/"
  else
    git clone -q -c core.autocrlf=false https://github.com/anomalyco/opencode-rune "$kit_work/clone"
    git -C "$kit_work/clone" checkout -q "$kit_rev"
    rm -rf "$kit_work/clone/.git"
    mv "$kit_work/clone/"* "$kit_work/clone/".[!.]* "$kit_work/" 2>/dev/null || true
    rmdir "$kit_work/clone"
  fi
  while read -r patch; do
    [ -n "$patch" ] || continue
    (cd "$kit_work" && git apply --whitespace=nowarn "$kit_patches/$patch") || {
      echo "nsh-patches.sh: $patch does not apply to opencode-rune $kit_rev" >&2
      exit 1
    }
  done < "$kit_patches/series"
  node -e '
    const fs = require("node:fs");
    const [, source, target] = process.argv;
    try {
      fs.renameSync(source, target);
    } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
    }
  ' "$kit_work" "$kit_tree"
  rm -rf "$kit_work"
  trap - EXIT
fi

mkdir -p "$package/.cargo"
next="$(mktemp "$config.XXXXXX")"
trap 'rm -f "$next"' EXIT
{
  echo "# Written by scripts/nsh-patches.sh: NSH's crates with patches/nsh applied."
  cat "$patches/cargo-config.toml"
  while read -r name sum own; do
    [ -n "$name" ] || continue
    echo "$name = { path = \"$tree/crates/$name\" }"
  done < "$patches/crates"
  echo
  echo "[patch.\"https://github.com/anomalyco/opencode-rune\"]"
  echo "opencode-kit = { path = \"$kit_tree/crates/opencode-kit\" }"
} > "$next"
if cmp -s "$next" "$config"; then
  rm "$next"
else
  mv "$next" "$config"
fi
