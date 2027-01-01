//! Hash maps and sets for keys that the analyses make themselves: a node, a field, a pair of them. The standard library's
//! hasher is there for keys that an adversary picks, and it was a seventh of what the analysis of a large program executed
//! (`docs/kpi.md`, "What a build takes"). This one multiplies. Its order is the same in every run.
use std::hash::{BuildHasherDefault, Hasher};

pub type HashMap<K, V> = std::collections::HashMap<K, V, BuildHasherDefault<Multiply>>;
pub type HashSet<K> = std::collections::HashSet<K, BuildHasherDefault<Multiply>>;

#[derive(Default, Clone, Copy)]
pub struct Multiply(u64);
impl Multiply {
    #[inline]
    fn add(&mut self, word: u64) {
        self.0 = self.0.wrapping_add(word).wrapping_mul(0xf135_7aea_2e62_a9c5);
    }
}
impl Hasher for Multiply {
    #[inline]
    fn finish(&self) -> u64 {
        // (the table takes its place from the low bits and its tag from the high ones; a product's good bits are high)
        self.0.rotate_left(26)
    }
    fn write(&mut self, bytes: &[u8]) {
        let mut eights = bytes.chunks_exact(8);
        for c in &mut eights {
            self.add(u64::from_le_bytes(c.try_into().unwrap()));
        }
        let rest = eights.remainder();
        let mut last = [0u8; 8];
        last[..rest.len()].copy_from_slice(rest);
        self.add(u64::from_le_bytes(last) ^ (bytes.len() as u64) << 56);
    }
    #[inline]
    fn write_u8(&mut self, v: u8) {
        self.add(v as u64);
    }
    #[inline]
    fn write_u32(&mut self, v: u32) {
        self.add(v as u64);
    }
    #[inline]
    fn write_u64(&mut self, v: u64) {
        self.add(v);
    }
    #[inline]
    fn write_usize(&mut self, v: usize) {
        self.add(v as u64);
    }
}
