//! Which class fields hold a reference in four bytes (docs/compact_refs_design.md).
//!
//! The exporter names the fields whose declared type admits heap objects and undefined only
//! (`ClassDef::compact_fields`). `TSAOT_COMPACT_REFS` says which of them are made compact: `0` none, `all` every one,
//! else the path of a list, one entry a line: a class (`Symbol`), a field (`Symbol.parent`), and with a leading `-` an
//! exception. What follows the entry on its line is a comment, and so is a line that begins with `#`.

use crate::escape_ir::Program;
use std::collections::BTreeSet;

pub fn select(program: &mut Program) {
    let var = std::env::var("TSAOT_COMPACT_REFS").unwrap_or_else(|_| "0".into());
    if var == "all" {
        return;
    }
    if var == "0" {
        for c in &mut program.classes {
            c.compact_fields.clear();
            c.compact_objects.clear();
        }
        return;
    }
    let list = std::fs::read_to_string(&var).unwrap_or_else(|e| panic!("TSAOT_COMPACT_REFS={var}: {e}"));
    let (mut on, mut off) = (BTreeSet::new(), BTreeSet::new());
    for word in list.lines().filter_map(|l| l.split_whitespace().next()).filter(|w| !w.starts_with('#')) {
        match word.strip_prefix('-') {
            Some(w) => off.insert(w.to_string()),
            None => on.insert(word.to_string()),
        };
    }
    let known: BTreeSet<&str> = program.classes.iter().filter_map(|c| c.name.as_deref()).collect();
    for w in on.iter().chain(off.iter()) {
        if !known.contains(w.split('.').next().unwrap_or("")) {
            eprintln!("[compact refs] {var}: the program has no class for the entry `{w}`");
        }
    }
    let names: std::collections::BTreeMap<u32, String> =
        program.fields.iter().filter_map(|f| Some((f.id.0, f.name.clone()?))).collect();
    for c in &mut program.classes {
        let Some(class) = c.name.clone() else {
            c.compact_fields.clear();
            c.compact_objects.clear();
            continue;
        };
        let keep = |f: &u32| {
            let field = format!("{class}.{}", names.get(f).map(String::as_str).unwrap_or(""));
            (on.contains(&class) || on.contains(&field)) && !off.contains(&class) && !off.contains(&field)
        };
        c.compact_fields.retain(keep);
        c.compact_objects.retain(keep);
    }
}
