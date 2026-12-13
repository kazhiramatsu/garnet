//! Fuse a small list producer with an immediate typed for-of. The producer
//! chooses between an existing iterable and a fresh singleton. Only the latter
//! is private to the loop, so only that path can skip the allocation.

use super::{collect_local_refs, const_array_index_value, fresh, remap_inst_operands};
use crate::escape_ir::*;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Copy, Clone)]
enum Arm {
    Existing(LocalId),
    Single(LocalId),
}

fn arm(body: &[Inst], result: LocalId) -> Option<Arm> {
    match body {
        [Inst::Copy { dst, src }] if *dst == result => Some(Arm::Existing(*src)),
        [Inst::AllocArray { dst: tmp, .. }, Inst::Const { dst: key, value }, Inst::StoreIndex {
            arr,
            index,
            src,
            elem: 0,
        }, Inst::Copy { dst, src: list }]
            if *dst == result
                && tmp == arr
                && arr == list
                && key == index
                && tmp != key
                && tmp != src
                && key != src
                && const_array_index_value(value) == Some(0) =>
        {
            Some(Arm::Single(*src))
        }
        _ => None,
    }
}

// An inlined producer may run repeatedly in an enclosing loop. Every
// read must be initialized by this invocation, including in the early arm.
// Copy resolved calls with their original receiver and preserve their order.
fn initialized(ops: &[Inst], known: &mut BTreeSet<u32>) -> bool {
    for op in ops {
        let dst = match op {
            Inst::LoadGlobal { dst, .. } | Inst::Const { dst, .. } => dst,
            Inst::LoadField { dst, obj, .. } | Inst::Copy { dst, src: obj }
                if known.contains(&obj.0) =>
            {
                dst
            }
            Inst::BinOp { dst, lhs, rhs, .. }
                if known.contains(&lhs.0) && known.contains(&rhs.0) =>
            {
                dst
            }
            Inst::Call {
                dst: Some(dst),
                callee: CalleeRef::Direct { .. },
                recv: Some(obj),
                args,
                ..
            } if args.is_empty() && known.contains(&obj.0) => dst,
            _ => return false,
        };
        if !known.insert(dst.0) {
            return false;
        }
    }
    true
}

struct Choice<'a> {
    before: &'a [Inst],
    early: Option<(LocalId, &'a [Inst], LocalId)>,
    after: &'a [Inst],
    test: LocalId,
    yes: Arm,
    no: Arm,
}

fn producer(f: &Function) -> Option<Choice<'_>> {
    if f.is_async
        || f.is_generator
        || f.takes_this
        || f.rest_param.is_some()
        || f.capture_count != 0
        || f.body.len() > 16
        || f.params.len() != 1
        || !f
            .locals
            .iter()
            .any(|l| l.id == f.params[0] && matches!(l.ref_kind, RefKind::Reference))
    {
        return None;
    }
    let [prefix @ .., Inst::If {
        cond,
        then_body,
        else_body,
    }, Inst::Return { src: Some(result) }] = f.body.as_slice()
    else {
        return None;
    };
    let yes = arm(then_body, *result)?;
    let no = arm(else_body, *result)?;
    if !matches!(yes, Arm::Single(_)) && !matches!(no, Arm::Single(_)) {
        return None;
    }
    let split = prefix
        .iter()
        .position(|i| matches!(i, Inst::If { .. }))
        .unwrap_or(prefix.len());
    let (before, rest) = prefix.split_at(split);
    let mut known = BTreeSet::from([f.params[0].0]);
    if !initialized(before, &mut known) {
        return None;
    }
    let (early, after) = match rest {
        [] => (None, rest),
        [Inst::If {
            cond,
            then_body,
            else_body,
        }, rest @ ..]
            if else_body.is_empty() =>
        {
            let [ops @ .., Inst::Return { src: Some(src) }] = then_body.as_slice() else {
                return None;
            };
            let mut branch = known.clone();
            if ops.len() > 2
                || !known.contains(&cond.0)
                || !initialized(ops, &mut branch)
                || !branch.contains(&src.0)
                || !initialized(rest, &mut known)
            {
                return None;
            }
            (Some((*cond, ops, *src)), rest)
        }
        _ => return None,
    };
    let available = |arm| match arm {
        Arm::Single(id) | Arm::Existing(id) => known.contains(&id.0),
    };
    if !known.contains(&cond.0) || !available(yes) || !available(no) {
        return None;
    }
    Some(Choice {
        before,
        early,
        after,
        test: *cond,
        yes,
        no,
    })
}

// Match the exporter's indexed loop, including the private index increment.
// Any other use of the list or induction variable needs the original call.
fn fuse(
    body: &[Inst],
    pos: usize,
    funcs: &BTreeMap<u32, Function>,
    outside: &BTreeSet<u32>,
    next: &mut u32,
    locals: &mut Vec<Local>,
) -> Option<Vec<Inst>> {
    let [Inst::Call {
        callee: CalleeRef::Direct { func },
        dst: Some(result),
        recv: None,
        args,
        ..
    }, Inst::CallBuiltinStatic {
        dst: Some(source),
        builtin,
        args: inputs,
    }, Inst::Const { dst: zero, value }, Inst::Copy { dst: idx, src: z }, Inst::Loop {
        cond,
        cond_body,
        body: loop_body,
    }, ..] = &body[pos..]
    else {
        return None;
    };
    if builtin != "forof.arraySource"
        || inputs.as_slice() != [*result]
        || args.len() != 1
        || zero != z
        || const_array_index_value(value) != Some(0)
    {
        return None;
    }
    let callee = funcs.get(&func.0)?;
    let choice = producer(callee)?;
    let [Inst::ArrayLen { dst: len, arr }, Inst::BinOp { dst, lhs, rhs, op }] =
        cond_body.as_slice()
    else {
        return None;
    };
    let [Inst::LoadIndex {
        dst: item,
        arr: a,
        index,
        elem: 0,
    }, Inst::Const {
        dst: one,
        value: step,
    }, Inst::BinOp {
        dst: inc,
        op: add,
        lhs: i,
        rhs: n,
    }, Inst::Copy {
        dst: new_idx,
        src: updated,
    }, tail @ ..] = loop_body.as_slice()
    else {
        return None;
    };
    if arr != source
        || a != source
        || op != "<"
        || lhs != idx
        || rhs != len
        || dst != cond
        || index != idx
        || i != idx
        || n != one
        || add != "+"
        || inc != updated
        || new_idx != idx
        || const_array_index_value(step) != Some(1)
    {
        return None;
    }
    let private = [result, source, zero, idx, len, cond, one, inc];
    let mut used = BTreeSet::from([args[0].0, item.0]);
    collect_local_refs(&body[..pos], &mut used);
    collect_local_refs(&body[pos + 5..], &mut used);
    collect_local_refs(tail, &mut used);
    if private
        .iter()
        .any(|id| outside.contains(&id.0) || !used.insert(id.0))
    {
        return None;
    }

    let single = LocalId(fresh(next, locals, false));
    let element = LocalId(fresh(next, locals, true));
    let picked = LocalId(fresh(next, locals, true));
    let mut names = BTreeMap::new();
    for l in &callee.locals {
        names.insert(
            l.id.0,
            LocalId(fresh(
                next,
                locals,
                !matches!(l.ref_kind, RefKind::Primitive),
            )),
        );
    }
    let m = |l: LocalId| names[&l.0];
    let inline = |ops: &[Inst]| {
        ops.iter()
            .map(|inst| remap_inst_operands(inst, &m))
            .collect::<Vec<_>>()
    };
    let finish = |arm: Arm| {
        let assign = match arm {
            Arm::Single(src) => Inst::Copy {
                dst: element,
                src: m(src),
            },
            Arm::Existing(src) => Inst::Copy {
                dst: picked,
                src: m(src),
            },
        };
        vec![
            assign,
            Inst::Const {
                dst: single,
                value: ConstVal::Bool {
                    value: matches!(arm, Arm::Single(_)),
                },
            },
        ]
    };
    let mut out = vec![Inst::Copy {
        dst: m(callee.params[0]),
        src: args[0],
    }];
    out.extend(inline(choice.before));
    let mut select = inline(choice.after);
    select.push(Inst::If {
        cond: m(choice.test),
        then_body: finish(choice.yes),
        else_body: finish(choice.no),
    });
    if let Some((guard, ops, src)) = choice.early {
        let mut early = inline(ops);
        early.extend(finish(Arm::Existing(src)));
        out.push(Inst::If {
            cond: m(guard),
            then_body: early,
            else_body: select,
        });
    } else {
        out.extend(select);
    }
    // The list the loop reads is defined once, after both arms, by an instruction
    // whose result is an array on either: the existing list's source, or for the
    // singleton an array that is never read (forof.fusedSource). Defined in the
    // existing arm alone it was no known array where the loop reads it (a
    // definition in a branch does not reach what follows the branch), and the
    // existing list paid the tested accessors where the unfused loop has the
    // known ones.
    out.push(Inst::CallBuiltinStatic {
        dst: Some(*source),
        builtin: "forof.fusedSource".to_string(),
        args: vec![picked, single],
    });
    // Keep one copy of the user's loop body. In particular, continue and
    // labeled break still target the same loop, and an existing array's
    // length is re-read after every iteration.
    out.extend_from_slice(&body[pos + 2..pos + 4]);
    let mut test = cond_body.clone();
    test[0] = Inst::If {
        cond: single,
        then_body: vec![Inst::Const {
            dst: *len,
            value: ConstVal::Num { value: 1.0 },
        }],
        else_body: vec![cond_body[0].clone()],
    };
    let mut iteration = loop_body.clone();
    iteration[0] = Inst::If {
        cond: single,
        then_body: vec![Inst::Copy {
            dst: *item,
            src: element,
        }],
        else_body: vec![loop_body[0].clone()],
    };
    out.push(Inst::Loop {
        cond: *cond,
        cond_body: test,
        body: iteration,
    });
    Some(out)
}

pub(super) fn inline_list_loops(
    body: &[Inst],
    funcs: &BTreeMap<u32, Function>,
    outside: &BTreeSet<u32>,
    next: &mut u32,
    locals: &mut Vec<Local>,
) -> Option<Vec<Inst>> {
    let mut out = Vec::new();
    let mut start = 0;
    for (pos, op) in body.iter().enumerate() {
        if pos < start || !matches!(op, Inst::Call { recv: None, .. }) {
            continue;
        }
        if let Some(fused) = fuse(body, pos, funcs, outside, next, locals) {
            out.extend_from_slice(&body[start..pos]);
            out.extend(fused);
            start = pos + 5;
        }
    }
    if start == 0 {
        return None;
    }
    out.extend_from_slice(&body[start..]);
    Some(out)
}
