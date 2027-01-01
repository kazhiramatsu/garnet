//! Work on the functions of a program side by side.

use std::sync::atomic::{AtomicUsize, Ordering};

/// TSAOT_JOBS: the threads of the analyzer; the machine's without it, eight at most.
pub fn jobs() -> usize {
    static JOBS: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *JOBS.get_or_init(|| {
        let asked = std::env::var("TSAOT_JOBS").ok().and_then(|v| v.parse().ok()).filter(|&n| n > 0);
        asked.unwrap_or_else(|| std::thread::available_parallelism().map_or(1, |n| n.get()).min(8))
    })
}

/// `of` of every item, in the order of the items, whoever computes which.
pub fn map<T: Sync, R: Send>(items: &[T], of: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let jobs = jobs().min(items.len());
    if jobs < 2 {
        return items.iter().map(of).collect();
    }
    let next = AtomicUsize::new(0);
    let mut parts: Vec<Vec<(usize, R)>> = Vec::new();
    std::thread::scope(|scope| {
        let started: Vec<_> = (0..jobs)
            .map(|_| {
                // (the stack of the main thread: the walks over a function's blocks recurse)
                std::thread::Builder::new().stack_size(64 << 20).spawn_scoped(scope, || {
                    let mut done = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(i) else { return done };
                        done.push((i, of(item)));
                    }
                })
            })
            .collect();
        for t in started {
            match t.expect("a thread of the analyzer did not start").join() {
                Ok(done) => parts.push(done),
                Err(panic) => std::panic::resume_unwind(panic),
            }
        }
    });
    let mut all: Vec<Option<R>> = items.iter().map(|_| None).collect();
    for (i, r) in parts.into_iter().flatten() {
        all[i] = Some(r);
    }
    all.into_iter().map(|r| r.expect("every item was computed")).collect()
}
