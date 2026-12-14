use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{ErrorKind, Read},
    path::PathBuf,
};

const COMMIT: &str = "83fb95624b04";
const LOCK: &str = include_str!("archives.lock");

/// The archives root and the target's archive directory inside it.
/// `OPENCHAMBER_GHOSTTY_DIR` is both.
fn source_dirs(target: &str) -> Option<(PathBuf, PathBuf)> {
    if let Some(dir) = env::var_os("OPENCHAMBER_GHOSTTY_DIR").filter(|dir| !dir.is_empty()) {
        let dir = PathBuf::from(dir);
        return Some((dir.clone(), dir));
    }
    let home = env::var_os("OPENCHAMBER_NSH_HOME")
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            let home = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE"))?;
            Some(PathBuf::from(home).join(".openchamber-nsh"))
        })?;
    let root = home.join("ghostty").join(COMMIT);
    let dir = root.join(target);
    Some((root, dir))
}

fn missing(required: bool, reason: &str) {
    if required {
        panic!("{reason}");
    }
    println!("cargo::warning={reason}; using NSH's built-in terminal emulator");
}

fn main() {
    println!("cargo::rustc-check-cfg=cfg(ghostty)");
    println!("cargo::rerun-if-changed=archives.lock");
    for name in [
        "OPENCHAMBER_GHOSTTY_DIR",
        "OPENCHAMBER_GHOSTTY_REQUIRED",
        "OPENCHAMBER_NSH_HOME",
        "HOME",
        "USERPROFILE",
    ] {
        println!("cargo::rerun-if-env-changed={name}");
    }

    let required = matches!(env::var("OPENCHAMBER_GHOSTTY_REQUIRED").as_deref(), Ok("1"));
    let target = env::var("TARGET").expect("Cargo sets TARGET");
    let windows = target.contains("-windows-");
    let name = if windows {
        "ghostty-vt-static.lib"
    } else {
        "libghostty-vt.a"
    };
    let Some((root, dir)) = source_dirs(&target) else {
        missing(required, "no Ghostty archive directory configured");
        return;
    };
    let path = dir.join(name);

    let file = match fs::File::open(&path) {
        Ok(file) => {
            println!("cargo::rerun-if-changed={}", path.display());
            file
        }
        Err(err) if err.kind() == ErrorKind::NotFound => {
            // Cargo reruns on every build for a path that does not exist, so
            // watch the nearest existing directory instead: adding the archive
            // there changes its mtime and reruns this script.
            let watched = if dir.is_dir() { &dir } else { &root };
            println!("cargo::rerun-if-changed={}", watched.display());
            missing(
                required,
                &format!("Ghostty archive is absent at {}", path.display()),
            );
            return;
        }
        Err(err) => panic!("cannot open Ghostty archive {}: {err}", path.display()),
    };
    let mut entries = LOCK.lines().filter_map(|line| {
        let mut words = line.split_whitespace();
        (words.next()? == target).then_some(words)
    });
    let mut entry = entries
        .next()
        .unwrap_or_else(|| panic!("Ghostty archive target {target} is not in archives.lock"));
    let (Some(hash), Some(len), None) = (entry.next(), entry.next(), entry.next()) else {
        panic!("invalid archives.lock entry for {target}");
    };
    let len: u64 = len.parse().expect("invalid Ghostty archive size");
    assert!(
        entries.next().is_none()
            && len > 0
            && len < isize::MAX as u64
            && hash.len() == 64
            && hash.bytes().all(|byte| byte.is_ascii_hexdigit()),
        "no valid Ghostty archive is locked for {target}",
    );
    assert!(
        file.metadata()
            .is_ok_and(|info| info.is_file() && info.len() == len),
        "Ghostty archive {} does not match the locked file size for {target}",
        path.display(),
    );
    let mut bytes = Vec::new();
    file.take(len + 1)
        .read_to_end(&mut bytes)
        .expect("read Ghostty archive");
    let sha256: String = Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    assert!(
        bytes.len() as u64 == len && sha256.eq_ignore_ascii_case(hash),
        "Ghostty archive {} failed SHA-256 verification for {target}",
        path.display(),
    );

    // The linker only sees the bytes that were actually checked.
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR"));
    fs::write(out.join(name), bytes).expect("stage checked Ghostty archive");
    println!("cargo::rustc-link-search=native={}", out.display());
    if windows {
        println!("cargo::rustc-link-lib=static:+verbatim={name}");
        println!("cargo::rustc-link-lib=ntdll");
    } else {
        println!("cargo::rustc-link-lib=static=ghostty-vt");
        if target.contains("-apple-") {
            println!("cargo::rustc-link-lib=c++");
        }
    }
    println!("cargo::rustc-cfg=ghostty");
}
