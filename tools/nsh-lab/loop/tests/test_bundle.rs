//! Builds what NSH's headless test runner asks for, as `nsh test` does, but for many runners at once.
//!
//!   test_bundle DESCRIPTION
//!
//! One JSON line on stdin per entry: {"id", "entry", "kind": "app" | "test_file", "out"}. One line on stdout per
//! finished entry: {"id", "reply", "watch", "ms"}, where `reply` is the runner's own `Reply` and `watch` lists the
//! files the bundle was made from. DESCRIPTION is `.nsh/rust/description.json` of the app.

use std::{
    io::{BufRead, Write},
    path::PathBuf,
    sync::Arc,
    time::Instant,
};

use nsh_bundler::BundleOptions;
use nsh_core::element::{
    Registry,
    description::{Description, SetDescription},
};
use nsh_testing::{Entry, Reply};
use serde_json::{Value, json};

unsafe extern "C" {
    // glibc, which is all this program is built for.
    fn malloc_trim(pad: usize) -> i32;
}

fn describe(sets: &[Registry]) -> Vec<SetDescription> {
    sets.iter()
        .flat_map(Registry::sets)
        .map(SetDescription::from)
        .collect()
}

fn build(
    entry: PathBuf,
    kind: Entry,
    out: PathBuf,
    app: &[SetDescription],
    tests: &[SetDescription],
) -> Result<(Reply, Vec<PathBuf>), String> {
    let sets = match kind {
        Entry::App => app,
        Entry::TestFile => tests,
    };
    let mut bundle = nsh_bundler::bundle(&BundleOptions {
        entry,
        minify: false,
        split: false,
        ui_sets: sets.to_vec(),
        development: true,
        ..Default::default()
    })
    .map_err(|error| error.to_string())?;
    if kind == Entry::App {
        // Native mount disposes the root after a throw. A cleanup can clear the pending
        // QuickJS exception. Record it before disposal and rethrow the original value.
        let binding = bundle.code.lines().find(|line| {
            line.starts_with("import { ")
                && line.ends_with(" } from \"nsh\";")
                && line.split([' ', ',']).any(|word| word == "mount")
        });
        if let Some(binding) = binding {
            let new = binding
                .replace(" mount,", " mount as __testMount,")
                .replace(" mount }", " mount as __testMount }");
            if new != binding {
                bundle.code = bundle.code.replacen(binding, &new, 1);
                bundle.code.push_str(
                    r#"
function mount(app, ...args) {
    return __testMount(function(...props) {
        try { return app.apply(this, props); }
        catch (error) {
            console.error("NSH mount: " + String(error) + "\n" + (error?.stack ?? ""));
            throw error;
        }
    }, ...args);
}
"#,
                );
            }
        }
    }
    let file = |suffix: &str, content: &[u8]| {
        let path = out.with_extension(suffix);
        std::fs::write(&path, content)
            .map_err(|error| format!("{}: {error}", path.display()))
            .map(|()| path)
    };
    let source_map = bundle
        .source_map
        .take()
        .map(|map| file("js.map", map.as_bytes()))
        .transpose()?;
    // What bundling took is free by now, but stays in this process, and compiling takes as much again beside it.
    // SAFETY: `malloc_trim` releases only memory that is free.
    unsafe { malloc_trim(0) };
    // Without the text of every function, which each test would read again: it was most of the file. Stack traces keep their lines.
    let bytecode = nsh_js::compile_bytecode_with(&bundle.code, nsh_js::Strip::Source, sets)
        .map_err(|error| error.to_string())?;
    let reply = Reply::Js {
        bytecode: file("nshc", &bytecode)?,
        source_map,
        capabilities: bundle
            .capabilities
            .map(|capabilities| capabilities.to_json().to_string()),
        links: bundle.links,
        main_window: bundle.main_window,
        application: bundle.application,
        asset_root: Some(bundle.asset_root),
    };
    Ok((reply, bundle.watch_files))
}

fn main() {
    let path = std::env::args()
        .nth(1)
        .expect("usage: test_bundle DESCRIPTION");
    let described: Value =
        serde_json::from_slice(&std::fs::read(&path).expect("read the description"))
            .expect("the description is JSON");
    let own = Description::from_json(described["description"].as_str().expect("a description"))
        .expect("a description this version reads");
    let mut app = describe(&[nsh_base::registry()]);
    app.extend(own.sets);
    let mut tests = app.clone();
    tests.extend(describe(&nsh_testing::test_sets()));
    let (app, tests) = (Arc::new(app), Arc::new(tests));
    let mut running = Vec::new();
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let request: Value = serde_json::from_str(&line).expect("a request is JSON");
        let (app, tests) = (app.clone(), tests.clone());
        running.push(std::thread::spawn(move || {
            let started = Instant::now();
            let path = |name: &str| PathBuf::from(request[name].as_str().unwrap_or_default());
            let kind = serde_json::from_value(request["kind"].clone()).expect("app or test_file");
            let (reply, watch) = build(path("entry"), kind, path("out"), &app, &tests).unwrap_or_else(|message| (Reply::Failed { message }, Vec::new()));
            let answer = json!({"id": request["id"], "reply": reply, "watch": watch, "ms": started.elapsed().as_millis() as u64});
            let _ = writeln!(std::io::stdout().lock(), "{answer}");
        }));
    }
    for thread in running {
        let _ = thread.join();
    }
}
