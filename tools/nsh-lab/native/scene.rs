extern crate nsh_core;
use nsh_core::{ApproxTextEngine, Core, JsonValue, MountItem, NodeId, Op, Points, ROOT_ID, Size, Style, StylePatch, StyleValue, Tag};

fn scripted() {
    use std::io::Read;
    let mut input = String::new();
    std::io::stdin().take(1024*1024+1).read_to_string(&mut input).unwrap();
    assert!(input.len() <= 1024*1024);
    let spec: JsonValue = input.parse().unwrap();
    let dimension = |key: &str| {
        let n = spec[key].as_u64().unwrap();
        assert!((1..=8192).contains(&n));
        Points(n as f32)
    };
    let mut c = Core::new(ApproxTextEngine, Size {width: dimension("width"),height: dimension("height")});
    let mut views = std::collections::BTreeMap::new();
    let steps = spec["steps"].as_array().unwrap();
    assert!(!steps.is_empty());
    for (index,step) in steps.iter().enumerate() {
        for node in step.as_array().unwrap() {
            let id = node["id"].as_u64().unwrap();
            assert!((2..=4096).contains(&id));
            let id = id as u32;
            let text = node.get("text").map(|s| s.as_str().unwrap());
            if let Some(parent) = node.get("parent") {
                let parent = u32::try_from(parent.as_u64().unwrap()).unwrap();
                assert!(parent==ROOT_ID || views.get(&parent)==Some(&false));
                assert!(views.insert(id,text.is_some()).is_none());
                let tag = if text.is_some() {Tag::Text} else {Tag::View};
                c.apply(Op::Create {id, tag}).unwrap();
                c.apply(Op::Insert {parent,child:id,before:None}).unwrap();
                if let Some(label) = text {
                    c.apply(Op::CreateText {id:id+4096,text:label.into()}).unwrap();
                    c.apply(Op::Insert {parent:id,child:id+4096,before:None}).unwrap();
                }
            } else {
                assert!(views.contains_key(&id));
                if let Some(label) = text {
                    assert!(views[&id]);
                    c.apply(Op::SetText {id:id+4096,text:label.into()}).unwrap();
                }
            }
            if let Some(props) = node.get("style") {
                let mut style = Box::<Style>::default();
                let mut patch = StylePatch::default();
                for (key,v) in props.as_object().unwrap() {
                    let val = match v {
                        JsonValue::String(s) => StyleValue::Str(s),
                        JsonValue::Null => StyleValue::Null,
                        _ => StyleValue::Number(v.as_f64().unwrap() as f32),
                    };
                    patch.set(&mut style,key,val).unwrap();
                }
                c.apply(Op::SetStyle {id,style,patch}).unwrap();
            }
        }
        assert!(!views.is_empty());
        let batch = c.commit();
        let mut frames = JsonValue::Object(Default::default());
        let mut labels = JsonValue::Object(Default::default());
        for id in views.keys() {
            let f = c.measure(*id).unwrap().frame;
            let rect = [f.origin.x.0,f.origin.y.0,f.size.width.0,f.size.height.0];
            assert!(rect.iter().all(|n| n.is_finite()));
            frames[id.to_string()] = JsonValue::from(rect.to_vec());
        }
        if let Some(b) = &batch {
            for m in &b.items {
                if let MountItem::Text {id,text,..}=m {
                    labels[id.to_string()] = JsonValue::from(text.text.to_string());
                }
            }
        }
        assert!(c.commit().is_none());
        println!("{{\"step\":{index},\"frames\":{frames},\"textChanges\":{labels},\"mounts\":{}}}",batch.map_or(0,|b|b.items.len()));
    }
}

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
    if std::env::args().nth(1).as_deref()==Some("json") {return scripted();}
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
