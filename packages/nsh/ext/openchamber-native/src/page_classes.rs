//! The web app's page DOM draws classes by a stylesheet of its own
//! (`packages/nsh/src/web/page`). NSH's Tailwind is what they mean: here it
//! confirms the cases that `tools/page-css/generate.mjs` writes:
//! `cargo test --lib page_classes`.

use nsh_core::tailwind::{ClassEnvironment, ClassProps, Context, Theme, parse, state};
use nsh_core::element::Tokens;
use nsh_core::prelude::rgb;
use nsh_core::{Size, Style};

#[derive(serde::Deserialize)]
struct Cases {
    colors: Vec<String>,
    filled: Vec<String>,
    merged: Vec<(String, String)>,
    variants: Vec<String>,
    drawn: Vec<String>,
    idle: Vec<String>,
    ignored: Vec<String>,
}

fn cases() -> (Cases, Theme) {
    let read = |path: &str| std::fs::read_to_string(format!("{}/../../{path}", env!("CARGO_MANIFEST_DIR"))).unwrap();
    let cases: Cases = serde_json::from_str(&read("tests/ui/page-classes.cases.json")).unwrap();
    let app: serde_json::Value = serde_json::from_str(&read("nsh.json")).unwrap();
    let mut theme = Theme::from_json(&app["tailwind"].to_string()).unwrap();
    let mut tokens = Tokens::default();
    for (i, name) in cases.colors.iter().enumerate() {
        tokens.set_color(name, rgb(i as u32 * 257 + 1).into());
    }
    theme.set_tokens(&tokens);
    (cases, theme)
}

const STATES: [u16; 10] = [
    0,
    state::HOVERED,
    state::HOVERED | state::PRESSED,
    state::FOCUSED | state::FOCUS_VISIBLE | state::FOCUS_WITHIN | state::HAS_FOCUS_VISIBLE,
    state::DISABLED | state::HOVERED,
    state::CHECKED,
    state::INDETERMINATE,
    state::SELECTED | state::HOVERED,
    state::EXPANDED | state::ARIA_PRESSED | state::BUSY | state::INVALID,
    !state::DISABLED,
];

/// The style of `classes` everywhere the public parser can be asked: it does
/// not know containers and `data-*` attributes outside a tree.
fn styles(theme: &Theme, classes: &str) -> Vec<String> {
    let list = parse(theme, classes);
    let mut found = Vec::new();
    for dark in [false, true] {
        for (width, rtl) in [(390.0_f32, false), (700.0, true), (1100.0, false), (1600.0, false)] {
            for states in STATES {
                let env = ClassEnvironment { dark, reduce_motion: rtl, ..Default::default() };
                let group = |_: &str| states;
                let window = Size { width: width.into(), height: 800.0_f32.into() };
                let context = Context { env, window, rtl, states, position: 0, group: &group };
                let (mut style, mut props) = (Style::default(), ClassProps::default());
                list.apply(&context, theme, &mut style, &mut props, |_| {});
                found.push(format!("{style:?} {props:?}"));
            }
        }
    }
    found
}

#[test]
fn merged_classes_mean_what_all_of_them_mean() {
    let (cases, theme) = cases();
    let wrong: Vec<_> = cases.merged.iter().filter(|(text, merged)| styles(&theme, text) != styles(&theme, merged)).collect();
    assert!(wrong.is_empty(), "{} of {}: {wrong:#?}", wrong.len(), cases.merged.len());
}

#[test]
fn the_stylesheet_orders_variants_as_nsh_does() {
    let (cases, theme) = cases();
    let [first, second] = ["p-1", "p-2"].map(|class| styles(&theme, class));
    let of = |variants: &str, class: &str| if variants.is_empty() { class.to_owned() } else { format!("{variants}:{class}") };
    let mut wrong = Vec::new();
    for (i, earlier) in cases.variants.iter().enumerate() {
        for later in &cases.variants[i + 1..] {
            let (one, two) = (of(earlier, "p-1"), of(later, "p-2"));
            let (one_alone, two_alone) = (styles(&theme, &one), styles(&theme, &two));
            let both = styles(&theme, &format!("{two} {one}"));
            if (0..both.len()).any(|at| one_alone[at] == first[at] && two_alone[at] == second[at] && both[at] != second[at]) {
                wrong.push((earlier, later));
            }
        }
    }
    assert!(wrong.is_empty(), "{} {wrong:?}", wrong.len());
}

#[test]
fn only_classes_that_nsh_does_not_know_have_no_rule() {
    let (cases, theme) = cases();
    let unknown = |classes: &[String]| parse(&theme, &classes.join(" ")).unknown().iter().map(|name| name.to_string()).collect::<Vec<_>>();
    assert_eq!(unknown(&[cases.drawn, cases.idle].concat()), Vec::<String>::new(), "drawn on the page only");
    let filled = cases.filled.iter().map(|key| match key.starts_with("text-[") {
        true => key.replace("[]", "[#123456]"),
        false => key.replace("[]", "[12px]").replace('*', "foreground"),
    });
    assert_eq!(unknown(&filled.collect::<Vec<_>>()), Vec::<String>::new(), "filled in on the page only");
    let missing: Vec<_> = cases.ignored.iter().filter(|name| unknown(&[name.to_string()]).is_empty()).collect();
    assert!(missing.is_empty(), "drawn by NSH only: {missing:?}");
}
