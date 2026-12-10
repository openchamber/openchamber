//! Dumps the layout tree of one harness fixture as JSON: every view with its
//! bounds in points, kind, test id, fill, opacity and corner radius, and each
//! text with its string, color and font. It runs the harness headless, on the
//! same engine `nsh test` runs. On macOS CoreText lays the texts out, so their
//! widths, and the boxes that follow from them, are the real window's; on
//! other systems the headless engine's approximate widths stand in.
//!
//!   layout-dump <bytecode> <unit> [--scheme light|dark] [--width 1280] [--height 800] [--oc]
//!
//! `--oc` writes the reference stand's tree format instead (src/oc.rs), for
//! `node scripts/reference/ref.mjs compare`.
//!
//! Steps bring the fixture to a state before the dump, in the order given:
//! `--press`, `--right-click` and `--hover` take a selector as `nsh test`
//! does, `--keys` space-separated keystrokes (`"shift+f10 down"`); then
//! `--wait <ms>` lets the app's timers run.
//!
//! `<bytecode>` is the harness as `nsh build harness/Harness.tsx` compiles it;
//! scripts/layout-dump.sh builds both and runs this. The JSON goes to stdout.

mod oc;

use std::{env, fs, path::PathBuf, process::ExitCode};

use nsh_engine::{Bundle, ColorScheme, EngineConfig, Idiom, Os, Points, Size};
use nsh_testing::{Headless, LayoutNode, Screen};
use serde_json::{Map, Value, json};

struct Args {
    bytecode: PathBuf,
    unit: String,
    dark: bool,
    width: f32,
    height: f32,
    oc: bool,
    wait: f64,
    steps: Vec<(String, String)>,
}

fn main() -> ExitCode {
    match run() {
        Ok(json) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("layout-dump: {error}");
            ExitCode::FAILURE
        }
    }
}

fn parse() -> Result<Args, String> {
    let mut positional = Vec::new();
    let mut scheme = "light".to_owned();
    let (mut width, mut height) = (1280.0, 800.0);
    let mut oc = false;
    let mut wait = 0.0;
    let mut steps = Vec::new();
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        let mut value = |name: &str| args.next().ok_or_else(|| format!("{name} needs a value"));
        match arg.as_str() {
            "--scheme" => scheme = value("--scheme")?,
            "--width" => width = value("--width")?.parse().map_err(|_| "--width takes a number")?,
            "--height" => height = value("--height")?.parse().map_err(|_| "--height takes a number")?,
            "--oc" => oc = true,
            "--wait" => wait = value("--wait")?.parse().map_err(|_| "--wait takes milliseconds")?,
            "--press" | "--right-click" | "--hover" | "--keys" => steps.push((arg.clone(), value(&arg)?)),
            _ => positional.push(arg),
        }
    }
    let [bytecode, unit] = <[String; 2]>::try_from(positional)
        .map_err(|_| "usage: layout-dump <bytecode> <unit> [--scheme light|dark] [--width N] [--height N] [--wait MS] [--press|--right-click|--hover SELECTOR] [--keys KEYS]")?;
    if scheme != "light" && scheme != "dark" {
        return Err(format!("--scheme is light or dark, not {scheme}"));
    }
    Ok(Args { bytecode: bytecode.into(), unit, dark: scheme == "dark", width, height, oc, wait, steps })
}

fn run() -> Result<String, String> {
    let args = parse()?;
    let bytes = fs::read(&args.bytecode).map_err(|e| format!("{}: {e}", args.bytecode.display()))?;
    // SAFETY: bytecode the pinned nsh compiled from this package's harness
    // (scripts/layout-dump.sh runs `nsh build` right before this).
    let bundle = unsafe { Bundle::bytecode(bytes) };
    let mut config = EngineConfig {
        viewport: Size::new(Points(args.width), Points(args.height)),
        // The sets the app's runners serve: nsh/base, then the app's crate.
        ui_sets: vec![nsh_base::registry(), openchamber_native::__nsh_native_module()],
        ..EngineConfig::new(bundle)
    };
    config.environment.color_scheme = if args.dark { ColorScheme::Dark } else { ColorScheme::Light };
    // As tests/helpers/open-unit.ts opens it: a Mac in the desktop idiom.
    config.environment.os = Os::MacOs;
    config.environment.idiom = Idiom::Desktop;
    let mut params = Map::new();
    params.insert("unit".to_owned(), Value::String(args.unit.clone()));
    config.host.set_params(params);

    let mut app = start(config).map_err(|e| format!("the engine did not start: {e}"))?;
    app.settle();
    for (step, target) in &args.steps {
        match step.as_str() {
            "--press" => app.press(target)?,
            "--right-click" => app.right_click(target)?,
            "--hover" => app.hover(target)?,
            _ => app.press_keys(&target.split(' ').collect::<Vec<_>>())?,
        }
        app.settle();
    }
    if args.wait > 0.0 {
        app.wait(std::time::Duration::from_secs_f64(args.wait / 1000.0))?;
    }
    let screen = app.screen();
    if args.oc {
        let mut tree = oc::tree(screen, &engine(), args.width, args.height);
        tree["unit"] = json!(args.unit);
        tree["scheme"] = json!(if args.dark { "dark" } else { "light" });
        return serde_json::to_string_pretty(&tree).map_err(|e| e.to_string());
    }
    let nodes: Vec<Value> = screen.layout_nodes().iter().map(|node| describe(screen, node)).collect();
    let dump = json!({
        "source": "nsh",
        "unit": args.unit,
        "scheme": if args.dark { "dark" } else { "light" },
        "viewport": { "width": args.width, "height": args.height },
        "nodes": nodes,
    });
    serde_json::to_string_pretty(&dump).map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
fn engine() -> nsh_platform_macos::CoreTextEngine {
    nsh_platform_macos::CoreTextEngine::default()
}

#[cfg(not(target_os = "macos"))]
fn engine() -> nsh_core::ApproxTextEngine {
    nsh_core::ApproxTextEngine::default()
}

#[cfg(target_os = "macos")]
fn start(config: EngineConfig) -> std::io::Result<Headless> {
    Headless::start_with_text_engine(config, nsh_platform_macos::CoreTextEngine::default)
}

#[cfg(not(target_os = "macos"))]
fn start(config: EngineConfig) -> std::io::Result<Headless> {
    Headless::start(config)
}

fn hex(rgba: u32) -> String {
    format!("#{rgba:08x}")
}

fn describe(screen: &Screen, node: &LayoutNode) -> Value {
    let b = node.bounds;
    let style = screen.view_style(&format!("view:{}", node.id)).ok().flatten();
    let mut out = json!({
        "id": node.id,
        "parent": node.parent,
        "kind": format!("{:?}", node.kind),
        "testID": node.test_id.as_deref(),
        "bounds": { "x": b.origin.x.0, "y": b.origin.y.0, "width": b.size.width.0, "height": b.size.height.0 },
        "hidden": node.hidden,
        "radius": node.corners[0].0,
        "background": style.and_then(|s| s.background_color).map(hex),
        "opacity": style.map_or(1.0, |s| s.opacity),
        "effectiveOpacity": style.map_or(1.0, |s| s.effective_opacity),
    });
    if let Some(text) = &node.text {
        let first = text.text.paragraph_strut.or_else(|| text.text.spans.first().map(|span| span.style));
        out["text"] = json!({
            "text": text.text.text,
            "color": first.map(|s| hex(s.color.0)),
            "fontSize": first.map(|s| s.font_size.0),
            "fontWeight": first.map(|s| s.font_weight),
            "lineHeight": first.map(|s| s.line_height.0),
        });
    }
    out
}
