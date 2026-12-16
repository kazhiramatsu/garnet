//! Structured C code writer and lightweight zero-dependency C template engine.
//!
//! Designed for Garnet's C code generator so multi-line C blocks can be written
//! as real C syntax (single `{` and `}` require no escaping) while preserving
//! clean indentation, `c_units`-compatible column-0 preprocessor directives,
//! and direct streaming into `&mut String`.
//!
//! Supported template directives:
//! - `{{name}}` — variable interpolation (`&str`, `String`, integer, bool).
//! - `{{#if key}}...{{#else}}...{{/if}}` — conditional section (nestable).
//! - `{{#unless key}}...{{#else}}...{{/unless}}` — negated conditional section.
//! - `{{#each list}}...{{/each}}` — iteration over `Vec<TmplCtx>` with built-in
//!   `@index` (0-based usize), `@first` (bool), and `@last` (bool).
//! - `{{> slot}}` — invokes a `Fn(&mut CWriter<'_>)` slot callback at the
//!   placeholder's column indentation.
//! - `{{! comment }}` — stripped template comment.

#![allow(dead_code)]

use std::borrow::Cow;
use std::fmt::{self, Write as _};

/// Structured C writer wrapping a target `String` buffer with automatic
/// 2-space indentation and balanced block helpers.
pub struct CWriter<'a> {
    buf: &'a mut String,
    indent: usize,
    at_line_start: bool,
}

impl<'a> CWriter<'a> {
    pub fn new(buf: &'a mut String) -> Self {
        let at_line_start = buf.is_empty() || buf.ends_with('\n');
        Self { buf, indent: 0, at_line_start }
    }

    pub fn with_indent(buf: &'a mut String, spaces: usize) -> Self {
        let at_line_start = buf.is_empty() || buf.ends_with('\n');
        Self { buf, indent: spaces, at_line_start }
    }

    pub fn indent_spaces(&self) -> usize {
        self.indent
    }

    /// Borrow the underlying `String` directly (for interop with legacy helpers).
    pub fn raw_buf(&mut self) -> &mut String {
        self.buf
    }

    /// Write raw text verbatim without altering indentation.
    pub fn raw(&mut self, text: &str) {
        if !text.is_empty() {
            self.buf.push_str(text);
            self.at_line_start = text.ends_with('\n');
        }
    }

    /// Write a blank line.
    pub fn blank(&mut self) {
        self.buf.push('\n');
        self.at_line_start = true;
    }

    /// Write a single line with current indentation (preprocessor `#...` lines
    /// and empty lines are emitted at column 0).
    pub fn line(&mut self, text: &str) {
        if text.is_empty() {
            self.buf.push('\n');
            self.at_line_start = true;
            return;
        }
        if self.at_line_start && !text.starts_with('#') {
            self.push_spaces(self.indent);
        }
        self.buf.push_str(text);
        self.buf.push('\n');
        self.at_line_start = true;
    }

    /// Write a formatted single line directly into the buffer without an
    /// intermediate `String` allocation.
    pub fn line_fmt(&mut self, args: fmt::Arguments<'_>) {
        if self.at_line_start {
            self.push_spaces(self.indent);
        }
        let _ = self.buf.write_fmt(args);
        self.buf.push('\n');
        self.at_line_start = true;
    }

    /// Run `f` with indentation increased by 2 spaces.
    pub fn indented(&mut self, f: impl FnOnce(&mut CWriter<'_>)) {
        self.indent += 2;
        f(self);
        self.indent -= 2;
    }

    /// Emit `<header> {\n  ...\n}\n`.
    pub fn block(&mut self, header: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.line_fmt(format_args!("{} {{", header));
        self.indented(f);
        self.line("}");
    }

    /// Emit `<header> {\n  ...\n};\n`.
    pub fn block_semi(&mut self, header: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.line_fmt(format_args!("{} {{", header));
        self.indented(f);
        self.line("};");
    }

    /// Emit `struct <name> {\n  ...\n};\n`.
    pub fn struct_def(&mut self, name: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.line_fmt(format_args!("struct {} {{", name));
        self.indented(f);
        self.line("};");
    }

    /// Emit `<sig> {\n  ...\n}\n`.
    pub fn fn_def(&mut self, sig: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.block(sig, f);
    }

    /// Emit `if (<cond>) {\n  ...\n}\n`.
    pub fn if_block(&mut self, cond: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.line_fmt(format_args!("if ({}) {{", cond));
        self.indented(f);
        self.line("}");
    }

    /// Emit `else if (<cond>) {\n  ...\n}\n`.
    pub fn else_if_block(&mut self, cond: &str, f: impl FnOnce(&mut CWriter<'_>)) {
        self.line_fmt(format_args!("else if ({}) {{", cond));
        self.indented(f);
        self.line("}");
    }

    /// Emit `else {\n  ...\n}\n`.
    pub fn else_block(&mut self, f: impl FnOnce(&mut CWriter<'_>)) {
        self.block("else", f);
    }

    /// Render a pre-parsed `Template` directly into this writer at its current
    /// indentation level.
    pub fn render(&mut self, tmpl: &Template, ctx: &TmplCtx<'_>) {
        tmpl.render_into(self, ctx);
    }

    /// Parse and render a template string directly into this writer.
    pub fn render_str(&mut self, src: &str, ctx: &TmplCtx<'_>) {
        let tmpl = Template::parse(src);
        tmpl.render_into(self, ctx);
    }

    fn push_spaces(&mut self, n: usize) {
        const SPACES: &str = "                                ";
        let mut rem = n;
        while rem > 0 {
            let chunk = rem.min(SPACES.len());
            self.buf.push_str(&SPACES[..chunk]);
            rem -= chunk;
        }
    }

    fn write_text_aware(&mut self, text: &str) {
        if text.is_empty() {
            return;
        }
        let mut rest = text;
        while !rest.is_empty() {
            if self.at_line_start {
                if rest.starts_with('\n') {
                    self.buf.push('\n');
                    rest = &rest[1..];
                    continue;
                }
                if !rest.starts_with('#') && self.indent > 0 {
                    self.push_spaces(self.indent);
                }
                self.at_line_start = false;
            }
            match rest.find('\n') {
                Some(pos) => {
                    self.buf.push_str(&rest[..=pos]);
                    rest = &rest[pos + 1..];
                    self.at_line_start = true;
                }
                None => {
                    self.buf.push_str(rest);
                    break;
                }
            }
        }
    }
}

/// Typed value stored in a `TmplCtx`.
pub enum TmplVal<'a> {
    Str(Cow<'a, str>),
    Bool(bool),
    Int(i64),
    UInt(u64),
    List(Vec<TmplCtx<'a>>),
}

impl<'a> TmplVal<'a> {
    fn is_truthy(&self) -> bool {
        match self {
            TmplVal::Bool(b) => *b,
            TmplVal::Str(s) => !s.is_empty(),
            TmplVal::Int(n) => *n != 0,
            TmplVal::UInt(n) => *n != 0,
            TmplVal::List(v) => !v.is_empty(),
        }
    }

    fn write_to(&self, w: &mut CWriter<'_>) {
        match self {
            TmplVal::Str(s) => w.write_text_aware(s),
            TmplVal::Bool(b) => w.write_text_aware(if *b { "true" } else { "false" }),
            TmplVal::Int(n) => {
                if w.at_line_start && w.indent > 0 {
                    w.push_spaces(w.indent);
                    w.at_line_start = false;
                }
                let _ = write!(w.buf, "{}", n);
            }
            TmplVal::UInt(n) => {
                if w.at_line_start && w.indent > 0 {
                    w.push_spaces(w.indent);
                    w.at_line_start = false;
                }
                let _ = write!(w.buf, "{}", n);
            }
            TmplVal::List(_) => panic!("c_tmpl: cannot interpolate list directly as text"),
        }
    }
}

/// Template variable and callback slot bindings.
pub struct TmplCtx<'a> {
    vars: Vec<(&'a str, TmplVal<'a>)>,
    slots: Vec<(&'a str, Box<dyn Fn(&mut CWriter<'_>) + 'a>)>,
}

impl<'a> Default for TmplCtx<'a> {
    fn default() -> Self {
        Self::new()
    }
}

impl<'a> TmplCtx<'a> {
    pub fn new() -> Self {
        Self { vars: Vec::new(), slots: Vec::new() }
    }

    pub fn str(mut self, key: &'a str, val: &'a str) -> Self {
        self.vars.push((key, TmplVal::Str(Cow::Borrowed(val))));
        self
    }

    pub fn string(mut self, key: &'a str, val: String) -> Self {
        self.vars.push((key, TmplVal::Str(Cow::Owned(val))));
        self
    }

    pub fn bool(mut self, key: &'a str, val: bool) -> Self {
        self.vars.push((key, TmplVal::Bool(val)));
        self
    }

    pub fn u32(mut self, key: &'a str, val: u32) -> Self {
        self.vars.push((key, TmplVal::UInt(val as u64)));
        self
    }

    pub fn usize(mut self, key: &'a str, val: usize) -> Self {
        self.vars.push((key, TmplVal::UInt(val as u64)));
        self
    }

    pub fn i64(mut self, key: &'a str, val: i64) -> Self {
        self.vars.push((key, TmplVal::Int(val)));
        self
    }

    pub fn list(mut self, key: &'a str, items: Vec<TmplCtx<'a>>) -> Self {
        self.vars.push((key, TmplVal::List(items)));
        self
    }

    pub fn slot<F>(mut self, key: &'a str, f: F) -> Self
    where
        F: Fn(&mut CWriter<'_>) + 'a,
    {
        self.slots.push((key, Box::new(f)));
        self
    }

    fn get_var(&self, key: &str) -> Option<&TmplVal<'a>> {
        self.vars.iter().rev().find(|(k, _)| *k == key).map(|(_, v)| v)
    }

    fn get_slot(&self, key: &str) -> Option<&(dyn Fn(&mut CWriter<'_>) + 'a)> {
        self.slots.iter().rev().find(|(k, _)| *k == key).map(|(_, f)| f.as_ref())
    }
}

struct Scope<'a, 'b> {
    ctx: &'b TmplCtx<'a>,
    parent: Option<&'b Scope<'a, 'b>>,
    loop_meta: Option<(usize, bool, bool)>, // (index, first, last)
}

impl<'a, 'b> Scope<'a, 'b> {
    fn lookup_var(&self, key: &str) -> Option<LookupVal<'b, 'a>> {
        if let Some((idx, first, last)) = self.loop_meta {
            match key {
                "@index" => return Some(LookupVal::UInt(idx as u64)),
                "@first" => return Some(LookupVal::Bool(first)),
                "@last" => return Some(LookupVal::Bool(last)),
                _ => {}
            }
        }
        if let Some(v) = self.ctx.get_var(key) {
            return Some(LookupVal::Ref(v));
        }
        self.parent.and_then(|p| p.lookup_var(key))
    }

    fn lookup_slot(&self, key: &str) -> Option<&'b (dyn Fn(&mut CWriter<'_>) + 'a)> {
        if let Some(s) = self.ctx.get_slot(key) {
            return Some(s);
        }
        self.parent.and_then(|p| p.lookup_slot(key))
    }
}

enum LookupVal<'b, 'a> {
    Ref(&'b TmplVal<'a>),
    Bool(bool),
    UInt(u64),
}

impl<'b, 'a> LookupVal<'b, 'a> {
    fn is_truthy(&self) -> bool {
        match self {
            LookupVal::Ref(v) => v.is_truthy(),
            LookupVal::Bool(b) => *b,
            LookupVal::UInt(n) => *n != 0,
        }
    }

    fn write_to(&self, w: &mut CWriter<'_>) {
        match self {
            LookupVal::Ref(v) => v.write_to(w),
            LookupVal::Bool(b) => w.write_text_aware(if *b { "true" } else { "false" }),
            LookupVal::UInt(n) => {
                if w.at_line_start && w.indent > 0 {
                    w.push_spaces(w.indent);
                    w.at_line_start = false;
                }
                let _ = write!(w.buf, "{}", n);
            }
        }
    }
}

/// Pre-parsed C template AST. Parse once (e.g. via `std::sync::OnceLock`) and
/// render repeatedly with zero reparsing.
#[derive(Debug)]
pub struct Template {
    nodes: Vec<Node>,
}

#[derive(Debug)]
enum Node {
    Text(String),
    Var(String),
    Slot {
        name: String,
        extra_indent: usize,
        standalone: bool,
    },
    If {
        key: String,
        negate: bool,
        then_nodes: Vec<Node>,
        else_nodes: Vec<Node>,
    },
    Each {
        key: String,
        body: Vec<Node>,
    },
}

#[derive(Debug)]
enum Token {
    Text(String),
    Var(String),
    Slot { name: String, extra_indent: usize, standalone: bool },
    If(String),
    Unless(String),
    Else,
    EndIf,
    EndUnless,
    Each(String),
    EndEach,
}

impl Template {
    /// Parse a template string, automatically dedenting common leading
    /// whitespace from multi-line raw string literals.
    pub fn parse(src: &str) -> Self {
        let dedented = dedent(src);
        let tokens = tokenize(&dedented);
        let mut pos = 0usize;
        let nodes = parse_nodes(&tokens, &mut pos, &[]);
        assert!(pos == tokens.len(), "c_tmpl: unexpected trailing token {:?}", tokens.get(pos));
        Self { nodes }
    }

    /// Render this template into a `CWriter` at its current indentation.
    pub fn render_into(&self, w: &mut CWriter<'_>, ctx: &TmplCtx<'_>) {
        let scope = Scope { ctx, parent: None, loop_meta: None };
        render_nodes(&self.nodes, w, &scope);
    }

    /// Render this template directly into a `String` at indent 0.
    pub fn render_to_string(&self, ctx: &TmplCtx<'_>) -> String {
        let mut out = String::new();
        let mut w = CWriter::new(&mut out);
        self.render_into(&mut w, ctx);
        out
    }
}

/// Strip one leading newline (for `r#"\n..."#`), strip trailing whitespace-only
/// final line, and remove common leading ASCII spaces across all non-empty lines.
fn dedent(src: &str) -> String {
    let mut s = src;
    if let Some(rest) = s.strip_prefix('\n') {
        s = rest;
    } else if let Some(rest) = s.strip_prefix("\r\n") {
        s = rest;
    }
    // Trim a trailing whitespace-only last line (the closing `"#;` indent).
    if let Some(last_nl) = s.rfind('\n') {
        if s[last_nl + 1..].chars().all(|c| c == ' ' || c == '\t') {
            s = &s[..=last_nl];
        }
    }
    let min_indent = s
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.bytes().take_while(|&b| b == b' ').count())
        .min()
        .unwrap_or(0);
    if min_indent == 0 {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    for line in s.split_inclusive('\n') {
        let (body, nl) = match line.strip_suffix('\n') {
            Some(b) => (b, "\n"),
            None => (line, ""),
        };
        if body.trim().is_empty() {
            out.push_str(nl);
        } else {
            let strip = body.bytes().take(min_indent).take_while(|&b| b == b' ').count();
            out.push_str(&body[strip..]);
            out.push_str(nl);
        }
    }
    out
}

fn classify_standalone_tag(inner: &str) -> Option<StandaloneKind> {
    let t = inner.trim();
    if t.starts_with('!') {
        Some(StandaloneKind::Comment)
    } else if let Some(k) = t.strip_prefix("#if ") {
        Some(StandaloneKind::Ctrl(Token::If(k.trim().to_string())))
    } else if let Some(k) = t.strip_prefix("#unless ") {
        Some(StandaloneKind::Ctrl(Token::Unless(k.trim().to_string())))
    } else if t == "#else" {
        Some(StandaloneKind::Ctrl(Token::Else))
    } else if t == "/if" {
        Some(StandaloneKind::Ctrl(Token::EndIf))
    } else if t == "/unless" {
        Some(StandaloneKind::Ctrl(Token::EndUnless))
    } else if let Some(k) = t.strip_prefix("#each ") {
        Some(StandaloneKind::Ctrl(Token::Each(k.trim().to_string())))
    } else if t == "/each" {
        Some(StandaloneKind::Ctrl(Token::EndEach))
    } else if let Some(slot) = t.strip_prefix('>') {
        Some(StandaloneKind::Slot(slot.trim().to_string()))
    } else {
        None
    }
}

enum StandaloneKind {
    Comment,
    Ctrl(Token),
    Slot(String),
}

fn tokenize(src: &str) -> Vec<Token> {
    let mut out = Vec::new();
    for line in src.split_inclusive('\n') {
        let (body, has_nl) = match line.strip_suffix('\n') {
            Some(b) => (b, true),
            None => (line, false),
        };
        // Standalone directive / slot / comment line check:
        // `<spaces>{{ <directive> }}<spaces>\n`
        let leading_spaces = body.bytes().take_while(|&b| b == b' ').count();
        let trimmed = body[leading_spaces..].trim_end_matches(|c| c == ' ' || c == '\t');
        if trimmed.starts_with("{{") && trimmed.ends_with("}}") && trimmed.len() >= 4 {
            let inner = &trimmed[2..trimmed.len() - 2];
            if !inner.contains("{{") && !inner.contains("}}") {
                if let Some(kind) = classify_standalone_tag(inner) {
                    match kind {
                        StandaloneKind::Comment => continue,
                        StandaloneKind::Ctrl(tok) => {
                            out.push(tok);
                            continue;
                        }
                        StandaloneKind::Slot(name) => {
                            out.push(Token::Slot {
                                name,
                                extra_indent: leading_spaces,
                                standalone: true,
                            });
                            continue;
                        }
                    }
                }
            }
        }

        // Inline tokenization for this line.
        let mut rest = line;
        while let Some(open) = rest.find("{{") {
            if open > 0 {
                push_text(&mut out, &rest[..open]);
            }
            let after_open = &rest[open + 2..];
            let close = after_open
                .find("}}")
                .unwrap_or_else(|| panic!("c_tmpl: unclosed '{{{{' in line: {:?}", line));
            let inner = after_open[..close].trim();
            if inner.starts_with('!') {
                // inline comment -> skip
            } else if let Some(k) = inner.strip_prefix("#if ") {
                out.push(Token::If(k.trim().to_string()));
            } else if let Some(k) = inner.strip_prefix("#unless ") {
                out.push(Token::Unless(k.trim().to_string()));
            } else if inner == "#else" {
                out.push(Token::Else);
            } else if inner == "/if" {
                out.push(Token::EndIf);
            } else if inner == "/unless" {
                out.push(Token::EndUnless);
            } else if let Some(k) = inner.strip_prefix("#each ") {
                out.push(Token::Each(k.trim().to_string()));
            } else if inner == "/each" {
                out.push(Token::EndEach);
            } else if let Some(slot) = inner.strip_prefix('>') {
                out.push(Token::Slot {
                    name: slot.trim().to_string(),
                    extra_indent: 0,
                    standalone: false,
                });
            } else if !inner.is_empty() {
                out.push(Token::Var(inner.to_string()));
            } else {
                panic!("c_tmpl: empty '{{{{}}}}' tag in line: {:?}", line);
            }
            rest = &after_open[close + 2..];
        }
        if !rest.is_empty() {
            push_text(&mut out, rest);
        }
        let _ = has_nl;
    }
    out
}

fn push_text(out: &mut Vec<Token>, s: &str) {
    if let Some(Token::Text(prev)) = out.last_mut() {
        prev.push_str(s);
    } else {
        out.push(Token::Text(s.to_string()));
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum StopAt {
    Else,
    EndIf,
    EndUnless,
    EndEach,
}

fn matches_stop(tok: &Token, stops: &[StopAt]) -> bool {
    stops.iter().any(|s| {
        matches!(
            (s, tok),
            (StopAt::Else, Token::Else)
                | (StopAt::EndIf, Token::EndIf)
                | (StopAt::EndUnless, Token::EndUnless)
                | (StopAt::EndEach, Token::EndEach)
        )
    })
}

fn parse_nodes(tokens: &[Token], pos: &mut usize, stops: &[StopAt]) -> Vec<Node> {
    let mut nodes = Vec::new();
    while *pos < tokens.len() {
        if matches_stop(&tokens[*pos], stops) {
            break;
        }
        match &tokens[*pos] {
            Token::Text(s) => {
                nodes.push(Node::Text(s.clone()));
                *pos += 1;
            }
            Token::Var(k) => {
                nodes.push(Node::Var(k.clone()));
                *pos += 1;
            }
            Token::Slot { name, extra_indent, standalone } => {
                nodes.push(Node::Slot {
                    name: name.clone(),
                    extra_indent: *extra_indent,
                    standalone: *standalone,
                });
                *pos += 1;
            }
            Token::If(k) => {
                let key = k.clone();
                *pos += 1;
                let then_nodes = parse_nodes(tokens, pos, &[StopAt::Else, StopAt::EndIf]);
                let else_nodes = if matches!(tokens.get(*pos), Some(Token::Else)) {
                    *pos += 1;
                    parse_nodes(tokens, pos, &[StopAt::EndIf])
                } else {
                    Vec::new()
                };
                assert!(
                    matches!(tokens.get(*pos), Some(Token::EndIf)),
                    "c_tmpl: missing '{{{{/if}}}}' for '{{{{#if {}}}}}'",
                    key
                );
                *pos += 1;
                nodes.push(Node::If { key, negate: false, then_nodes, else_nodes });
            }
            Token::Unless(k) => {
                let key = k.clone();
                *pos += 1;
                let then_nodes = parse_nodes(tokens, pos, &[StopAt::Else, StopAt::EndUnless]);
                let else_nodes = if matches!(tokens.get(*pos), Some(Token::Else)) {
                    *pos += 1;
                    parse_nodes(tokens, pos, &[StopAt::EndUnless])
                } else {
                    Vec::new()
                };
                assert!(
                    matches!(tokens.get(*pos), Some(Token::EndUnless)),
                    "c_tmpl: missing '{{{{/unless}}}}' for '{{{{#unless {}}}}}'",
                    key
                );
                *pos += 1;
                nodes.push(Node::If { key, negate: true, then_nodes, else_nodes });
            }
            Token::Each(k) => {
                let key = k.clone();
                *pos += 1;
                let body = parse_nodes(tokens, pos, &[StopAt::EndEach]);
                assert!(
                    matches!(tokens.get(*pos), Some(Token::EndEach)),
                    "c_tmpl: missing '{{{{/each}}}}' for '{{{{#each {}}}}}'",
                    key
                );
                *pos += 1;
                nodes.push(Node::Each { key, body });
            }
            other => panic!("c_tmpl: unexpected directive {:?}", other),
        }
    }
    nodes
}

fn render_nodes(nodes: &[Node], w: &mut CWriter<'_>, scope: &Scope<'_, '_>) {
    for node in nodes {
        match node {
            Node::Text(s) => w.write_text_aware(s),
            Node::Var(k) => {
                let v = scope
                    .lookup_var(k)
                    .unwrap_or_else(|| panic!("c_tmpl: unknown variable '{}'", k));
                v.write_to(w);
            }
            Node::Slot { name, extra_indent, standalone } => {
                let cb = scope
                    .lookup_slot(name)
                    .unwrap_or_else(|| panic!("c_tmpl: unknown slot '{}'", name));
                if *standalone {
                    let mut child = CWriter::with_indent(w.buf, w.indent + *extra_indent);
                    cb(&mut child);
                    w.at_line_start = child.at_line_start;
                } else {
                    cb(w);
                }
            }
            Node::If { key, negate, then_nodes, else_nodes } => {
                let cond = scope
                    .lookup_var(key)
                    .unwrap_or_else(|| panic!("c_tmpl: unknown condition '{}'", key))
                    .is_truthy();
                let take_then = if *negate { !cond } else { cond };
                if take_then {
                    render_nodes(then_nodes, w, scope);
                } else {
                    render_nodes(else_nodes, w, scope);
                }
            }
            Node::Each { key, body } => {
                let items = match scope.lookup_var(key) {
                    Some(LookupVal::Ref(TmplVal::List(v))) => v,
                    Some(_) => panic!("c_tmpl: '#each {}' expects a List value", key),
                    None => panic!("c_tmpl: unknown list '{}'", key),
                };
                let len = items.len();
                for (i, item) in items.iter().enumerate() {
                    let child = Scope {
                        ctx: item,
                        parent: Some(scope),
                        loop_meta: Some((i, i == 0, i + 1 == len)),
                    };
                    render_nodes(body, w, &child);
                }
            }
        }
    }
}

/// Define a lazily parsed, statically cached `Template` accessor function.
#[macro_export]
macro_rules! c_template {
    ($vis:vis fn $name:ident() = $src:expr;) => {
        $vis fn $name() -> &'static $crate::c_tmpl::Template {
            static CACHE: std::sync::OnceLock<$crate::c_tmpl::Template> = std::sync::OnceLock::new();
            CACHE.get_or_init(|| $crate::c_tmpl::Template::parse($src))
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_c_braces_and_nested_if_cleanly() {
        let tmpl = Template::parse(
            r#"
            static tsv {{fname}}(tsv* args, int nargs) {
              (void)nargs;
              {{#if has_nvals}}
              tsv _cv = {{alloc}}_vn(sizeof({{fname}}_frame), {{fname}}_resume, {{nvals}}u);
              {{#else}}
              tsv _cv = {{alloc}}_v(sizeof({{fname}}_frame), {{fname}}_resume);
              {{/if}}
              return _cv;
            }
            "#,
        );
        let ctx = TmplCtx::new()
            .str("fname", "ts_f1")
            .str("alloc", "ts_coro_alloc")
            .bool("has_nvals", true)
            .usize("nvals", 3);
        let got = tmpl.render_to_string(&ctx);
        assert_eq!(
            got,
            "static tsv ts_f1(tsv* args, int nargs) {\n  (void)nargs;\n  tsv _cv = ts_coro_alloc_vn(sizeof(ts_f1_frame), ts_f1_resume, 3u);\n  return _cv;\n}\n"
        );
    }

    #[test]
    fn standalone_slot_indents_and_omits_blank_line_when_empty() {
        let tmpl = Template::parse(
            r#"
            if ({{cond}}) {
              {{> check}}
              x->f = {{rhs}};
              {{> barrier}}
            }
            "#,
        );
        let mut out = String::new();
        {
            let mut w = CWriter::with_indent(&mut out, 2);
            let ctx = TmplCtx::new()
                .str("cond", "ok")
                .str("rhs", "v1")
                .slot("check", |_| {})
                .slot("barrier", |cw| cw.line("ts_write_barrier(x, v1);"));
            w.render(&tmpl, &ctx);
        }
        assert_eq!(
            out,
            "  if (ok) {\n    x->f = v1;\n    ts_write_barrier(x, v1);\n  }\n"
        );
    }

    #[test]
    fn preprocessor_directives_stay_at_col_zero() {
        let tmpl = Template::parse(
            r#"
            {{#if flag}}
            #define FOO 1
            {{/if}}
            int x = 0;
            "#,
        );
        let mut out = String::new();
        {
            let mut w = CWriter::with_indent(&mut out, 4);
            w.render(&tmpl, &TmplCtx::new().bool("flag", true));
        }
        assert_eq!(out, "#define FOO 1\n    int x = 0;\n");
    }

    #[test]
    fn each_loop_and_meta_vars() {
        let tmpl = Template::parse(
            r#"
            {{#each items}}
            {{#unless @first}}else {{/unless}}if (k == {{k}}) { return {{v}}; }
            {{/each}}
            "#,
        );
        let items = vec![
            TmplCtx::new().u32("k", 1).u32("v", 10),
            TmplCtx::new().u32("k", 2).u32("v", 20),
        ];
        let got = tmpl.render_to_string(&TmplCtx::new().list("items", items));
        assert_eq!(
            got,
            "if (k == 1) { return 10; }\nelse if (k == 2) { return 20; }\n"
        );
    }

    #[test]
    fn cwriter_blocks_and_structs() {
        let mut out = String::new();
        {
            let mut w = CWriter::new(&mut out);
            w.struct_def("ts_cls_1", |w| {
                w.line("ts_compact_head header;");
                w.line("tsv f0;");
            });
            w.fn_def("static void init(void)", |w| {
                w.if_block("ok", |w| w.line("x = 1;"));
                w.else_block(|w| w.line("x = 2;"));
            });
        }
        assert_eq!(
            out,
            "struct ts_cls_1 {\n  ts_compact_head header;\n  tsv f0;\n};\nstatic void init(void) {\n  if (ok) {\n    x = 1;\n  }\n  else {\n    x = 2;\n  }\n}\n"
        );
    }
}
