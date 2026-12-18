use nsh_core::{ApproxTextEngine, Core, MountItem, NodeId, Op, Points, ROOT_ID, Size, Style, StylePatch, StyleValue, Tag};

fn style(id: NodeId, w: f64, h: f64) -> Op {
    let mut style = Box::<Style>::default();
    let mut patch = StylePatch::default();
    for (key, value) in [("width", w), ("height", h)] {
        patch.set(&mut style, key, StyleValue::Number(value as _)).unwrap();
    }
    Op::SetStyle { id, style, patch }
}

fn main() {
    let mut args = std::env::args().skip(1);
    let width: u32 = args.next().unwrap().parse().unwrap();
    let row = match args.next().as_deref() {
        Some("row") => true, Some("column") => false, _ => panic!("need row or column"),
    };
    assert!((320..=4096).contains(&width));
    let mut core = Core::new(ApproxTextEngine, Size { width: Points(width as f32), height: Points(480.) });
    for (id, parent, tag, w, h) in [
        (2, ROOT_ID, Tag::View, width as f64, 480.),
        (3, 2, Tag::View, 128., 32.),
        (4, 2, Tag::Text, 176., 40.),
    ] {
        core.apply(Op::Create { id, tag }).unwrap();
        core.apply(style(id, w, h)).unwrap();
        core.apply(Op::Insert { parent, child: id, before: None }).unwrap();
    }
    core.apply(Op::CreateText { id: 5, text: "Session".into() }).unwrap();
    core.apply(Op::Insert { parent: 4, child: 5, before: None }).unwrap();
    for (first, offset, label) in [(true, 32., "Session"), (false, 56., "Session updated")] {
        if !first {
            core.apply(style(3, 144., offset)).unwrap();
            core.apply(Op::SetText { id: 5, text: label.into() }).unwrap();
        }
        let batch = core.commit().unwrap();
        assert!(batch.items.iter().any(|m| matches!(m, MountItem::Text { id: 4, text, .. } if text.text == label)));
        let frame = core.measure(4).unwrap().frame;
        let (x,y) = (frame.origin.x.0, frame.origin.y.0);
        assert_eq!((x,y), if row { (if first {128.} else {144.}, 0.) } else { (0.,offset as f32) });
        assert_eq!(core.measure(2).unwrap().frame.size.width.0, width as f32);
        assert!(core.commit().is_none());
        println!("{{\"width\":{width},\"x\":{x},\"y\":{y},\"text\":\"{label}\",\"mounts\":{},\"idle\":true}}", batch.items.len());
    }
}
