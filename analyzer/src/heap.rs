//! The analyzer's allocator. An analysis makes and drops small vectors and maps by the hundred million, and the system's
//! allocator was a tenth of what the analysis of a large program executed (`docs/kpi.md`, "What a build takes"). Here a block
//! is the head of its size's list, and a dropped one goes back there. A thread has lists of its own, so nothing is locked; a
//! block that another thread drops joins that thread's. Small blocks are never given back to the system: the analyzer runs once
//! and ends.
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::UnsafeCell;
use std::ptr::null_mut;

/// up to 1 KB a class for every 16 bytes; above, four classes for every doubling, up to `LARGEST`; larger ones are the system's
const LARGEST: usize = 128 << 10;
const CLASSES: usize = 64 + 4 * 7;
const CHUNK: usize = 1 << 20;

pub struct Lists;

struct Heap {
    free: [*mut u8; CLASSES],
    next: *mut u8,
    left: usize,
}
thread_local! {
    static HEAP: UnsafeCell<Heap> = const { UnsafeCell::new(Heap { free: [null_mut(); CLASSES], next: null_mut(), left: 0 }) };
}

/// the class of a size (1 ..= LARGEST) and how many bytes its blocks have
#[inline]
fn class(size: usize) -> (usize, usize) {
    if size <= 1024 {
        let c = (size + 15) >> 4;
        return (c - 1, c << 4);
    }
    let top = usize::BITS - 1 - (size - 1).leading_zeros(); // (2^top < size <= 2^(top + 1), top >= 10)
    let step = 1usize << (top - 2);
    let quarter = (size - 1 - (1 << top)) / step; // 0 ..= 3
    (64 + 4 * (top as usize - 10) + quarter, (1 << top) + (quarter + 1) * step)
}
#[inline]
fn ours(layout: &Layout) -> bool {
    layout.size() <= LARGEST && layout.align() <= 16 && layout.size() != 0
}
#[cold]
unsafe fn refill(h: &mut Heap, c: usize, bytes: usize) -> *mut u8 {
    // what is left of the chunk is less than one block of this size: it is lost
    let chunk = System.alloc(Layout::from_size_align_unchecked(CHUNK, 16));
    if chunk.is_null() {
        return chunk;
    }
    debug_assert!(h.free[c].is_null());
    h.next = chunk.add(bytes);
    h.left = CHUNK - bytes;
    chunk
}

unsafe impl GlobalAlloc for Lists {
    #[inline]
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if !ours(&layout) {
            return System.alloc(layout);
        }
        let (c, bytes) = class(layout.size());
        HEAP.with(|h| {
            let h = &mut *h.get();
            let head = h.free[c];
            if !head.is_null() {
                h.free[c] = *(head as *mut *mut u8);
                return head;
            }
            if h.left >= bytes {
                let at = h.next;
                h.next = at.add(bytes);
                h.left -= bytes;
                return at;
            }
            refill(h, c, bytes)
        })
    }
    #[inline]
    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        if !ours(&layout) {
            return System.dealloc(block, layout);
        }
        let (c, _) = class(layout.size());
        HEAP.with(|h| {
            let h = &mut *h.get();
            *(block as *mut *mut u8) = h.free[c];
            h.free[c] = block;
        })
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if !ours(&layout) {
            return System.alloc_zeroed(layout);
        }
        let block = self.alloc(layout);
        if !block.is_null() {
            std::ptr::write_bytes(block, 0, layout.size());
        }
        block
    }
    #[inline]
    unsafe fn realloc(&self, block: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let to = Layout::from_size_align_unchecked(size, layout.align());
        match (ours(&layout), ours(&to)) {
            (false, false) => return System.realloc(block, layout, size),
            (true, true) if class(layout.size()).0 == class(size).0 => return block,
            _ => {}
        }
        let moved = self.alloc(to);
        if !moved.is_null() {
            std::ptr::copy_nonoverlapping(block, moved, layout.size().min(size));
            self.dealloc(block, layout);
        }
        moved
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_class_holds_its_sizes() {
        let mut last = (0, 0);
        for size in 1..=LARGEST {
            let (c, bytes) = class(size);
            assert!(c < CLASSES && bytes >= size && bytes % 16 == 0, "{size}: {c} {bytes}");
            if size > 1 {
                assert!(c == last.0 && bytes == last.1 || c == last.0 + 1 && bytes > last.1 && last.1 == size - 1, "{size}");
            }
            last = (c, bytes);
        }
        assert_eq!(last, (CLASSES - 1, LARGEST));
    }
}
