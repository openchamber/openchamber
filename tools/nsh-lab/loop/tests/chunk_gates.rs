//! Which gates of the engine each chunk of a bundle needs, for the page that `loop` makes: `chunk_gates DESCRIPTION FOLDER...`
//! prints one `{"entry": [...], "chunks": {ID: [...]}}` for each folder that `live_bundle` wrote.
//!
//! `nsh package` works this out while it links the runtime, and prints it nowhere. This is `GatePlan::of` and `linked_gates_of` of
//! nsh-cli 0.9.0 (`web.rs`), which no crate exports. It leaves out where a WOFF font goes: the app ships none.
use std::{collections::{BTreeMap, BTreeSet}, env, fs, path::{Path, PathBuf}, sync::{Mutex, atomic::{AtomicUsize, Ordering}}};
use anyhow::{Context, Result, bail};
use nsh_bundler::{Imported, NativeUse};
use nsh_core::element::{Registry, description::{Description, SetParts, parts_from_json}};
use serde_json::{Map, Value, json};

const SHADER: &str = "nsh_feature_shader";
const IMAGES: &str = "nsh_feature_imagesize";
const AUDIO: &str = "nsh_feature_audio";

fn exports(set: &Registry) -> BTreeSet<String> {
    let mut names: BTreeSet<String> = set.specs().iter().map(|spec| spec.export.to_string()).collect();
    names.extend(set.class_specs().iter().map(|class| class.name.to_owned()));
    names.extend(set.module_specs().iter().map(|module| module.name.to_owned()));
    names.extend(set.native_value_names().iter().map(|name| (*name).to_owned()));
    names
}

/// The parts of `nsh/base` beyond its core, with the names only they export.
fn base_parts() -> Vec<(&'static str, BTreeSet<String>)> {
    let core = exports(&nsh_base::registry_of([nsh_base::parts::core as nsh_base::parts::Part]));
    nsh_base::parts::ALL.iter().filter(|(name, _)| *name != "core").map(|(name, part)| {
        let set = nsh_base::registry_of([nsh_base::parts::core as nsh_base::parts::Part, *part]);
        (*name, exports(&set).difference(&core).cloned().collect())
    }).collect()
}

struct Gates {
    parts: Vec<(&'static str, BTreeSet<String>)>,
    sets: Vec<SetParts>,
}

impl Gates {
    fn set(&self, module: &str) -> Option<&SetParts> {
        self.sets.iter().find(|set| module == set.specifier || set.parts.iter().flat_map(|part| &part.submodules).any(|sub| {
            module == sub || module.strip_prefix(sub.as_str()).is_some_and(|rest| rest.starts_with('/'))
        }))
    }

    fn of_set(set: &SetParts, module: Option<&str>, names: Option<&BTreeSet<String>>) -> Vec<String> {
        let gate = format!("nsh_ui_set_{}", set.specifier.replace(|c: char| !c.is_ascii_alphanumeric(), "_"));
        if set.parts.is_empty() {
            return vec![gate];
        }
        let own = module.is_none_or(|module| module == set.specifier);
        let unknown = names.is_none_or(|names| own && names.iter().any(|name| !set.parts.iter().any(|part| part.exports.contains(name))));
        set.parts.iter().filter(|part| {
            unknown || part.set_level || own && names.is_some_and(|names| part.exports.iter().any(|export| names.contains(export)))
        }).map(|part| format!("{gate}__{}", part.name)).collect()
    }

    fn every(&self) -> Vec<String> {
        let mut gates: Vec<String> = nsh_base::parts::ALL.iter().map(|(name, _)| format!("nsh_part_{name}")).collect();
        gates.extend(["nsh_std_zlib", "nsh_std_crypto", "nsh_std_url", "nsh_std_fs", SHADER, "nsh_feature_woff", IMAGES, AUDIO].map(str::to_owned));
        gates.extend(self.sets.iter().flat_map(|set| Self::of_set(set, None, None)));
        gates
    }

    fn of(&self, uses: &NativeUse) -> Vec<String> {
        if uses.computed_import || matches!(uses.imports.get("nsh/base"), Some(Imported::All)) {
            return self.every();
        }
        let mut gates: Vec<String> = Vec::new();
        let mut add = |gate: &str| if !gates.iter().any(|known| known == gate) { gates.push(gate.to_owned()) };
        if uses.scrollbar_theme || uses.imports.keys().any(|module| module == "nsh/base" || module.starts_with("nsh/base/") || self.set(module).is_some()) {
            add("nsh_part_core");
        }
        if uses.global_crypto { add("nsh_std_crypto"); }
        if uses.shader { add(SHADER); }
        if uses.image_header { add(IMAGES); }
        for (module, imported) in &uses.imports {
            let names = match imported { Imported::Names(names) => Some(names), _ => None };
            let any = |wanted: &[&str]| names.is_none_or(|names| wanted.iter().any(|name| names.contains(*name)));
            match module.as_str() {
                "zlib" | "node:zlib" => add("nsh_std_zlib"),
                "crypto" | "node:crypto" => add("nsh_std_crypto"),
                "url" | "node:url" => add("nsh_std_url"),
                "fs/promises" | "node:fs/promises" => add("nsh_std_fs"),
                "nsh" => {
                    if any(&["Shader", "ShaderEffect", "ShaderTransition", "ScreenEffect", "ScreenTransition", "gpuView"]) { add(SHADER); }
                    if any(&["Image", "Picker"]) { add(IMAGES); }
                    if any(&["Sound", "AudioPlayer"]) { add(AUDIO); }
                }
                "nsh/base/plot" => add("nsh_part_plot"),
                "nsh/base" => for name in names.into_iter().flatten() {
                    if name == "Avatar" { add(IMAGES); }
                    if let Some((part, _)) = self.parts.iter().find(|(_, exports)| exports.contains(name)) {
                        add(&format!("nsh_part_{part}"));
                        if matches!(*part, "rich_editor" | "text_view") { add(IMAGES); }
                    }
                },
                module => if let Some(set) = self.set(module) {
                    for gate in Self::of_set(set, Some(module), names) { add(&gate); }
                    add(IMAGES);
                    add(AUDIO);
                },
            }
        }
        gates
    }

    fn plan(&self, folder: &Path) -> Result<Value> {
        let bundle: Value = serde_json::from_slice(&fs::read(folder.join("bundle.json"))?)?;
        let list = |key: &str| -> Result<Vec<String>> { Ok(serde_json::from_value(bundle[key].clone())?) };
        let uses = |file: &str| -> Result<NativeUse> {
            let code = fs::read_to_string(folder.join(file)).with_context(|| format!("read {file}"))?;
            let mut uses = NativeUse::default();
            // Chunks import one another by a relative path. All else is the engine's or the app's own native module.
            uses.add(&code, |module| !module.starts_with('.'));
            Ok(uses)
        };
        let first = list("entryChunks")?;
        // Reading what each file needs is nearly all of the work, and an author waits for it.
        let ids = [vec!["bundle.js".to_owned()], list("chunks")?].concat();
        let (next, read) = (AtomicUsize::new(0), Mutex::new(BTreeMap::new()));
        std::thread::scope(|scope| for _ in 0..8 {
            scope.spawn(|| while let Some(id) = ids.get(next.fetch_add(1, Ordering::Relaxed)) {
                let found = uses(id);
                read.lock().expect("no reader panics").insert(id.clone(), found);
            });
        });
        let mut read = read.into_inner().expect("no reader panics");
        let mut uses = |id: &str| read.remove(id).with_context(|| format!("{id} is named twice"))?;
        let mut main = uses("bundle.js")?;
        let mut whole = main.clone();
        let mut chunks = Vec::new();
        let (mut files, mut audio) = (false, false);
        for id in list("chunks")? {
            let uses = uses(&id)?;
            // Names the page must know before the app starts, because it makes its map of modules then.
            files |= uses.computed_import || ["fs/promises", "node:fs/promises"].iter().any(|module| match uses.imports.get(*module) {
                Some(Imported::Names(names)) => names.is_empty(),
                Some(_) => true,
                None => false,
            });
            whole.merge(&uses);
            if first.contains(&id) { main.merge(&uses) } else { chunks.push((id, uses)) }
        }
        audio |= whole.computed_import || matches!(whole.imports.get("nsh"), Some(Imported::All));
        let mut entry = self.of(&main);
        for (early, gate) in [(files, "nsh_std_fs"), (audio, AUDIO)] {
            if early && !entry.iter().any(|known| known == gate) { entry.push(gate.to_owned()); }
        }
        let chunks = chunks.into_iter().filter_map(|(id, uses)| {
            let gates: Vec<String> = self.of(&uses).into_iter().filter(|gate| !entry.contains(gate)).collect();
            (!gates.is_empty()).then(|| (id, json!(gates)))
        }).collect::<Map<_, _>>();
        Ok(json!({ "entry": entry, "chunks": chunks }))
    }
}

fn main() -> Result<()> {
    let args = env::args_os().skip(1).map(PathBuf::from).collect::<Vec<_>>();
    let [metadata, folders @ ..] = args.as_slice() else { bail!("usage: chunk_gates DESCRIPTION FOLDER...") };
    let metadata: Value = serde_json::from_slice(&fs::read(metadata)?)?;
    let text = metadata["description"].as_str().context("missing description")?;
    let split = parts_from_json(text).map_err(anyhow::Error::msg)?;
    // `parts_from_json` skips a set that has no parts.
    let sets: Vec<SetParts> = Description::from_json(text).map_err(anyhow::Error::msg)?.sets.into_iter().map(|set| {
        split.iter().find(|parts| parts.specifier == set.specifier).cloned().unwrap_or_else(|| {
            let mut whole = SetParts::default();
            whole.specifier = set.specifier;
            whole
        })
    }).collect();
    // A set that another one serves as its own part of a name has no gate.
    let sets = sets.iter().filter(|set| !set.specifier.starts_with("nsh/") && !sets.iter().any(|other| {
        other.specifier != set.specifier && Gates { parts: Vec::new(), sets: vec![(*other).clone()] }.set(&set.specifier).is_some()
    })).cloned().collect();
    let gates = Gates { parts: base_parts(), sets };
    for folder in folders { println!("{}", gates.plan(folder)?); }
    Ok(())
}
