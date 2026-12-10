//! The layout tree in the reference stand's shape (`oc-layout/1`,
//! scripts/reference/DOCUMENTATION.md, *The tree*), so `ref.mjs compare`
//! reads an NSH screen next to a React one: every view with its bounds,
//! corners, fill, accessibility role and name, and every text with the
//! extent of its laid-out lines, measured by the engine that laid it out.
//!
//! A span in another font or with a background of its own (inline code, a
//! file link) is a node of its own, as the reference keeps an inline element
//! that paints apart from its sentence; the sentence's own text is then
//! `partial`. A text's box is its glyphs' extent as Chromium reports a range:
//! each line's characters from the font's ascent above the line's baseline to
//! its descent below, leaving out the placeholders (U+FFFC) a padded span adds.

use std::ops::Range;

use nsh_core::{ATTACHMENT_CHAR, AttributedText, Color, ROOT_ID, ResolvedTextStyle, TextEngine, TextSpan};
use nsh_engine::{Bounds, Points};
use nsh_testing::{LayoutNode, Screen};
use serde_json::{Value, json};

pub fn tree<E: TextEngine>(screen: &Screen, engine: &E, width: f32, height: f32) -> Value {
    let mut nodes = vec![json!({
        "id": ROOT_ID,
        "parent": null,
        "kind": "Root",
        "bounds": [0.0, 0.0, width, height],
    })];
    for node in screen.layout_nodes() {
        nodes.extend(describe(screen, engine, &node));
    }
    json!({
        "format": "oc-layout/1",
        "source": "nsh",
        "unreported": ["border", "padding"],
        "viewport": { "width": width, "height": height, "dpr": 2 },
        "nodes": nodes,
    })
}

fn hex(color: Color) -> String {
    format!("#{:08x}", color.0)
}

fn rect(b: Bounds<Points>) -> [f32; 4] {
    [b.origin.x.0, b.origin.y.0, b.size.width.0, b.size.height.0]
}

/// The roles whose accessible name comes from their content when they have
/// no label (WAI-ARIA, "Name From: contents"); a dialog or a region without
/// a label has no name, as in the browser.
const NAMED_BY_CONTENT: &[&str] = &[
    "button", "link", "checkbox", "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio",
    "option", "radio", "heading", "cell", "columnheader", "treeitem", "text",
];

fn role_name(role: nsh_core::AccessibilityRole) -> Option<String> {
    use nsh_core::AccessibilityRole as R;
    let aria = match role {
        R::None => return None,
        R::Header => "heading",
        R::Search => "searchbox",
        R::Adjustable => "slider",
        R::Menuitem => "menuitem",
        R::Progressbar => "progressbar",
        R::Radiogroup => "radiogroup",
        R::Spinbutton => "spinbutton",
        R::ColumnHeader => "columnheader",
        R::RowGroup => "rowgroup",
        R::TreeItem => "treeitem",
        R::MenuItemCheckbox => "menuitemcheckbox",
        R::MenuItemRadio => "menuitemradio",
        other => return Some(format!("{other:?}").to_lowercase()),
    };
    Some(aria.to_owned())
}

fn describe<E: TextEngine>(screen: &Screen, engine: &E, node: &LayoutNode) -> Vec<Value> {
    let style = screen.view_style(&format!("view:{}", node.id)).ok().flatten();
    let ax = screen.accessibility(Some(&format!("view:{}", node.id))).ok().flatten();
    let mut out = json!({
        "id": node.id,
        "parent": node.parent,
        "kind": format!("{:?}", node.kind),
        "bounds": rect(node.bounds),
    });
    if let Some(id) = &node.test_id {
        out["testID"] = json!(id.as_ref());
    }
    if node.corners.iter().any(|r| r.0 > 0.0) {
        out["corners"] = json!(node.corners.map(|r| r.0));
    }
    if node.clips {
        out["clips"] = json!(true);
    }
    if node.hidden {
        out["hidden"] = json!(true);
    }
    let input = matches!(node.kind, nsh_core::ViewKind::Input);
    let role = ax.as_ref().and_then(|ax| ax.role.and_then(role_name).or(input.then(|| "textbox".to_owned())).map(|role| (role, ax)));
    if let Some((role, ax)) = role {
        let name = ax.label.clone().or_else(|| NAMED_BY_CONTENT.contains(&role.as_str()).then(|| ax.name.clone()));
        out["role"] = json!(role);
        if let Some(name) = name.filter(|name| !name.is_empty()) {
            out["name"] = json!(name);
        }
        let mut states = Vec::new();
        if ax.disabled {
            states.push("disabled".to_owned());
        }
        if let Some(checked) = ax.checked {
            states.push(format!("checked={}", format!("{checked:?}").to_lowercase()));
        }
        if !states.is_empty() {
            out["states"] = json!(states);
        }
    }
    let mut paint = serde_json::Map::new();
    if let Some(style) = style {
        if let Some(color) = style.background_color {
            paint.insert("background".into(), json!(format!("#{color:08x}")));
        }
        if style.opacity < 1.0 {
            paint.insert("opacity".into(), json!(style.opacity));
        }
        if style.effective_opacity < 1.0 {
            out["effectiveOpacity"] = json!(style.effective_opacity);
        }
    }
    if !paint.is_empty() {
        out["style"] = Value::Object(paint);
    }
    let Some(text) = &node.text else { return vec![out] };
    let content = text.content;
    let prepared = engine.prepare(&text.text);
    let layout = engine.layout(&prepared, content.size);
    let lines = engine.lines(&layout).iter().filter(|line| line.width.0 > 0.0).count();
    let apart = spans_apart(&text.text);
    let own: Vec<Range<u32>> = visible(&text.text.text, 0..utf16_len(&text.text.text), &apart);
    let first = text.text.spans.iter().find(|span| !apart.iter().any(|r| r.start == span.start));
    let extent = glyphs(engine, &layout, content, &own, first.map(|s| &s.style));
    let words: String = own.iter().map(|r| utf16_slice(&text.text.text, r.clone())).collect();
    out["text"] = text_json(&words, extent.unwrap_or(content), lines.max(1), first.map(|s| &s.style));
    if !apart.is_empty() {
        out["text"]["partial"] = json!(true);
    }
    let mut nodes = vec![out];
    for (index, range) in apart.iter().enumerate() {
        let span = text.text.spans.iter().find(|s| s.start == range.start).expect("a span apart is a span");
        let ranges = visible(&text.text.text, range.clone(), &[]);
        let Some(extent) = glyphs(engine, &layout, content, &ranges, Some(&span.style)) else { continue };
        let words: String = ranges.iter().map(|r| utf16_slice(&text.text.text, r.clone())).collect();
        let mut part = json!({
            "id": format!("{}.{index}", node.id),
            "parent": node.id,
            "kind": "Text",
            "bounds": rect(extent),
        });
        if let Some(background) = &span.style.background {
            part["style"] = json!({ "background": hex(background.color) });
            part["corners"] = json!(vec![background.radius.0; 4]);
        }
        part["text"] = text_json(&words, extent, 1, Some(&span.style));
        nodes.push(part);
    }
    nodes
}

fn utf16_len(text: &str) -> u32 {
    text.encode_utf16().count() as u32
}

/// The parts of `range` that draw characters: without placeholders and
/// without the ranges in `skip`.
fn visible(text: &str, range: Range<u32>, skip: &[Range<u32>]) -> Vec<Range<u32>> {
    let units: Vec<u16> = text.encode_utf16().collect();
    let attachment = ATTACHMENT_CHAR as u16;
    let mut out: Vec<Range<u32>> = Vec::new();
    for i in range {
        let shown = units.get(i as usize).is_some_and(|u| *u != attachment) && !skip.iter().any(|r| r.contains(&i));
        if !shown {
            continue;
        }
        match out.last_mut() {
            Some(last) if last.end == i => last.end = i + 1,
            _ => out.push(i..i + 1),
        }
    }
    out
}

/// The ascent and descent of `style`'s font, from one line laid out with no
/// line height set, rounded to whole points as Chromium rounds a font's.
fn font_extent<E: TextEngine>(engine: &E, style: &ResolvedTextStyle) -> (f32, f32) {
    let mut style = *style;
    style.line_height = Points(0.0);
    style.line_height_multiple = 0.0;
    style.background = None;
    let probe = AttributedText {
        text: "Hg".to_owned(),
        spans: vec![TextSpan { start: 0, end: 2, style }],
        ..AttributedText::default()
    };
    let prepared = engine.prepare(&probe);
    let size = engine.measure(&prepared, None);
    let line = engine.lines(&engine.layout(&prepared, size)).into_iter().next();
    line.map_or((size.height.0, 0.0), |line| (line.ascender.0.round(), line.descender.0.round()))
}

/// The extent of the characters in `ranges`: each one's line's baseline,
/// with the font's ascent above it and its descent below, as Chromium
/// reports a range's box, so text sitting higher or lower shows.
fn glyphs<E: TextEngine>(
    engine: &E,
    layout: &nsh_core::TextLayout,
    content: Bounds<Points>,
    ranges: &[Range<u32>],
    style: Option<&ResolvedTextStyle>,
) -> Option<Bounds<Points>> {
    let lines = engine.lines(layout);
    let font = style.map(|s| font_extent(engine, s));
    let mut rects = Vec::new();
    for range in ranges {
        engine.range_rects(layout, range.clone(), &mut rects);
    }
    let boxes: Vec<Bounds<Points>> = rects
        .into_iter()
        .filter(|r| r.size.width.0 > 0.0)
        .map(|r| {
            let middle = r.origin.y.0 + r.size.height.0 / 2.0;
            let line = lines.iter().find(|l| l.y.0 <= middle && middle <= l.y.0 + l.height.0);
            let (top, height) = match (line, font) {
                (Some(line), Some((ascent, descent))) => (line.y.0 + line.ascender.0 - ascent, ascent + descent),
                _ => (r.origin.y.0, r.size.height.0),
            };
            Bounds::new(
                content.origin + nsh_engine::Point::new(r.origin.x, Points(top)),
                nsh_engine::Size::new(r.size.width, Points(height)),
            )
        })
        .collect();
    union(&boxes)
}

fn text_json(content: &str, extent: Bounds<Points>, lines: usize, style: Option<&nsh_core::ResolvedTextStyle>) -> Value {
    let mut text = json!({
        "content": content,
        "box": rect(extent),
        "lines": lines,
    });
    if let Some(style) = style {
        let mut font = json!({
            "size": style.font_size.0,
            "weight": style.font_weight,
            "lineHeight": style.line_height.0,
            "letterSpacing": style.letter_spacing.0,
        });
        if let Some(family) = style.font_family {
            let name = family.name();
            let first = name.split(',').next().unwrap_or("").trim().trim_matches(['"', '\'']);
            font["family"] = json!(first);
        }
        if style.font_variant.0 & nsh_core::FontVariant::TABULAR_NUMS != 0 {
            font["features"] = json!("tabular-nums");
        }
        text["font"] = font;
        text["color"] = json!(hex(style.color));
    }
    text
}

fn union(rects: &[Bounds<Points>]) -> Option<Bounds<Points>> {
    let first = rects.first()?;
    let (mut x0, mut y0) = (first.origin.x.0, first.origin.y.0);
    let (mut x1, mut y1) = (x0 + first.size.width.0, y0 + first.size.height.0);
    for r in &rects[1..] {
        x0 = x0.min(r.origin.x.0);
        y0 = y0.min(r.origin.y.0);
        x1 = x1.max(r.origin.x.0 + r.size.width.0);
        y1 = y1.max(r.origin.y.0 + r.size.height.0);
    }
    Some(Bounds::new(
        nsh_engine::Point::new(Points(x0), Points(y0)),
        nsh_engine::Size::new(Points(x1 - x0), Points(y1 - y0)),
    ))
}

fn spans_apart(text: &AttributedText) -> Vec<Range<u32>> {
    let mut weight = std::collections::HashMap::<Option<String>, u32>::new();
    for span in &text.spans {
        *weight.entry(span.style.font_family.map(|f| f.name().to_string())).or_default() += span.end - span.start;
    }
    let base = match &text.paragraph_strut {
        Some(strut) => strut.font_family.map(|f| f.name().to_string()),
        None => weight.into_iter().max_by_key(|(_, n)| *n).and_then(|(family, _)| family),
    };
    if text.spans.len() < 2 {
        return Vec::new();
    }
    text.spans
        .iter()
        .filter(|span| span.style.background.is_some() || span.style.font_family.map(|f| f.name().to_string()) != base)
        .map(|span| span.start..span.end)
        .collect()
}

fn utf16_slice(text: &str, range: Range<u32>) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    String::from_utf16_lossy(&units[range.start as usize..(range.end as usize).min(units.len())])
}
