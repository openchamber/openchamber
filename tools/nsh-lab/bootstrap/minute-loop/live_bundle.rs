use std::{env, fs, path::PathBuf};
use anyhow::{Context, Result, ensure};
use nsh_bundler::{AppInfo, BundleOptions, Imported};
use nsh_core::element::description::{Description, SetDescription};
use serde_json::{Value, json};

fn main() -> Result<()> {
    let args = env::args_os().skip(1).map(PathBuf::from).collect::<Vec<_>>();
    let [entry, metadata, output] = args.as_slice() else { anyhow::bail!("usage: live_bundle ENTRY DESCRIPTION OUTPUT") };
    let start = std::time::Instant::now();
    let metadata: Value = serde_json::from_slice(&fs::read(metadata)?)?;
    let description = Description::from_json(metadata["description"].as_str().context("missing description")?)
        .map_err(anyhow::Error::msg)?;
    let mut ui_sets: Vec<SetDescription> = nsh_base::registry().sets().into_iter().map(SetDescription::from).collect();
    ui_sets.extend(description.sets);
    let config: Value = serde_json::from_slice(&fs::read(entry.with_file_name("nsh.json"))?)?;
    let mut app = AppInfo::default();
    app.id = config["id"].as_str().map(str::to_owned);
    app.name = config["name"].as_str().map(str::to_owned);
    app.version = config["version"].as_str().map(str::to_owned);
    app.build = config["build"].as_u64();
    let options = BundleOptions {
        entry: entry.clone(), minify: true, development: false, split: true, ui_sets, app,
        asset_root_from: None, validate_output: true,
    };
    // `nsh_bundler::bundle` compiles all modules on one thread.
    let bundle = tokio::runtime::Builder::new_multi_thread().worker_threads(8).enable_all().build()?
        .block_on(nsh_bundler::bundle_async(&options)).map_err(|error| anyhow::anyhow!("{error:?}"))?;
    fs::create_dir_all(output)?;
    fs::write(output.join("bundle.js"), bundle.code)?;
    let mut chunks = Vec::new();
    for chunk in bundle.chunks {
        ensure!(!chunk.id.contains('/') && chunk.id.ends_with(".js"), "unexpected chunk path {}", chunk.id);
        fs::write(output.join(&chunk.id), chunk.code)?;
        chunks.push(chunk.id);
    }
    let native_exports = bundle.native_use.imports.iter().filter_map(|(name, imports)| match imports {
        Imported::Names(names) => Some((name.clone(), json!(names))),
        _ => None,
    }).collect::<serde_json::Map<_, _>>();
    fs::write(output.join("bundle.json"), serde_json::to_vec(&json!({
        "chunks": chunks, "entryChunks": bundle.entry_imports, "watchFiles": bundle.watch_files,
        "nativeExports": native_exports, "bundleMs": start.elapsed().as_millis(),
    }))?)?;
    Ok(())
}
