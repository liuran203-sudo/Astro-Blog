---
title: "编写实用程序与编译错误"
date: 2027-02-28T10:00:00+08:00
description: "用一个多模块的日志统计工具串起模块拆分、Cargo 依赖与 feature、JSON 输出、环境变量和子进程，再系统读一遍常见编译错误。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "命令行工具", "模块", "Cargo", "错误处理", "编译错误"]
series: ["Rust语言初步"]
reprint: false
---

上一篇的任务清单 CLI 把文件读写、参数解析和测试串了一遍，但所有代码都放在 `main.rs`。真实工具会长出多个模块、第三方依赖、可选 feature 和更复杂的错误边界。

这一篇做一个 `logstat`：读取日志文件或标准输入，统计 `INFO`、`WARN`、`ERROR` 的数量，按数量排序输出，支持 JSON。规模不大，但足以把模块、Cargo 和编译器错误放在同一个项目里。

## 项目目标与目录

`logstat` 的输入是一行一条日志：

```text
2026-12-01T10:00:00Z INFO started
2026-12-01T10:00:01Z WARN retrying
2026-12-01T10:00:02Z ERROR failed
```

输出默认是文本：

```text
total: 3
ERROR 1
WARN  1
INFO  1
```

加 `--json` 输出结构化结果，`--top N` 限制显示的行数。目录按职责拆开：

```text
logstat/
├── Cargo.toml
└── src/
    ├── main.rs
    ├── cli.rs
    ├── stats.rs
    └── report.rs
```

`main.rs` 负责流程和退出码，`cli.rs` 只解析参数，`stats.rs` 只做统计，`report.rs` 只负责输出。模块边界按“变化原因”划分，不按代码行数划分。

## Cargo.toml：依赖与 feature

```toml
[package]
name = "logstat"
version = "0.1.0"
edition = "2024"

[dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = "1"

[features]
default = ["color"]
color = []
```

`serde` 提供 `Serialize`，`serde_json` 把结构体写成 JSON。`color` 是一个空 feature，只用来控制是否输出 ANSI 颜色。

feature 默认开启，`cargo run --no-default-features` 会关掉它。代码里用 `cfg` 分支：

```rust
#[cfg(feature = "color")]
fn paint(level: Level, text: &str) -> String {
    let code = match level {
        Level::Error => "31",
        Level::Warn => "33",
        Level::Info => "32",
    };
    format!("\x1b[{code}m{text}\x1b[0m")
}

#[cfg(not(feature = "color"))]
fn paint(_level: Level, text: &str) -> String {
    text.to_string()
}
```

Cargo feature 应该是可叠加的：打开一个 feature 只增加能力，不破坏已有代码。不要用 feature 表达互斥的运行时后端，那会让依赖组合变得不可预测。

## cli.rs：手写参数解析

标准库的 `std::env::args` 足够处理小型工具。参数解析器只依赖一个字符串迭代器，测试时不用启动进程：

```rust
use std::path::PathBuf;

pub const USAGE: &str = "usage: logstat [--json] [--top N] [FILE]";

#[derive(Debug, PartialEq)]
pub struct Args {
    pub path: Option<PathBuf>,
    pub json: bool,
    pub top: usize,
    pub help: bool,
}

pub fn parse<I>(args: I) -> Result<Args, String>
where
    I: IntoIterator<Item = String>,
{
    let mut path = None;
    let mut json = false;
    let mut top = 10;
    let mut help = false;
    let mut iter = args.into_iter();

    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--json" => json = true,
            "--help" | "-h" => help = true,
            "--top" => {
                let value = iter.next().ok_or("--top requires a value")?;
                top = value
                    .parse()
                    .map_err(|_| "--top must be a positive number")?;
            }
            _ if arg.starts_with('-') => return Err(format!("unknown option: {arg}")),
            _ => {
                if path.is_some() {
                    return Err("only one input file is supported".to_string());
                }
                path = Some(PathBuf::from(arg));
            }
        }
    }

    if top == 0 {
        return Err("--top must be greater than zero".to_string());
    }

    Ok(Args { path, json, top, help })
}
```

几个边界：

- `--top` 后面没有值，返回错误。
- `--top 0` 没有意义，直接拒绝。
- 只接受一个输入文件，多余的参数报错。
- 未知的 `-` 开头参数报错，不会被当成文件名。
- `--help` 只设置标志，由 `main` 决定怎么打印。

测试直接喂字符串：

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_flags_and_path() {
        let args = parse(["--json", "--top", "3", "app.log"].map(String::from)).unwrap();

        assert_eq!(args.path, Some(PathBuf::from("app.log")));
        assert!(args.json);
        assert_eq!(args.top, 3);
    }

    #[test]
    fn rejects_zero_top() {
        assert!(parse(["--top", "0"].map(String::from)).is_err());
    }
}
```

## stats.rs：统计与序列化

统计层不关心参数和输出格式，只接收行文本：

```rust
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{self, BufRead, BufReader};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warn,
    Info,
}

impl Level {
    pub fn as_str(self) -> &'static str {
        match self {
            Level::Error => "ERROR",
            Level::Warn => "WARN",
            Level::Info => "INFO",
        }
    }

    fn parse(token: &str) -> Option<Self> {
        match token {
            "ERROR" => Some(Level::Error),
            "WARN" => Some(Level::Warn),
            "INFO" => Some(Level::Info),
            _ => None,
        }
    }
}

#[derive(Debug, Default, Serialize)]
pub struct Stats {
    pub total: usize,
    pub levels: BTreeMap<Level, usize>,
}

impl Stats {
    pub fn record(&mut self, line: &str) {
        self.total += 1;

        if let Some(level) = line.split_whitespace().find_map(Level::parse) {
            *self.levels.entry(level).or_insert(0) += 1;
        }
    }

    pub fn top(&self, n: usize) -> Vec<(Level, usize)> {
        let mut entries: Vec<_> = self.levels.iter().map(|(level, count)| (*level, *count)).collect();

        entries.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        entries.truncate(n);
        entries
    }
}
```

`Level` 的声明顺序是 `Error`、`Warn`、`Info`，派生出的 `Ord` 也按这个顺序。数量相同时，错误级别排在前面。

`BTreeMap` 让 JSON 的键顺序稳定，测试和 diff 不会因为 `HashMap` 的随机顺序变化。

读取文件或标准输入：

```rust
pub fn read(path: Option<&Path>) -> io::Result<Stats> {
    match path {
        Some(path) => read_from(BufReader::new(File::open(path)?)),
        None => read_from(BufReader::new(io::stdin())),
    }
}

fn read_from<R: BufRead>(reader: R) -> io::Result<Stats> {
    let mut stats = Stats::default();

    for line in reader.lines() {
        stats.record(&line?);
    }

    Ok(stats)
}
```

`read_from` 接 `BufRead`，测试时可以传 `Cursor`，不需要真的文件：

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn counts_levels() {
        let input = Cursor::new("INFO started\nWARN retry\nERROR failed\n");
        let stats = read_from(input).unwrap();

        assert_eq!(stats.total, 3);
        assert_eq!(stats.levels.get(&Level::Error), Some(&1));
    }
}
```

## report.rs：文本与 JSON

```rust
use crate::stats::{Level, Stats};

pub fn text(stats: &Stats, top: usize) -> String {
    let mut output = format!("total: {}\n", stats.total);

    for (level, count) in stats.top(top) {
        let line = format!("{:<5} {}", level.as_str(), count);
        output.push_str(&paint(level, &line));
        output.push('\n');
    }

    output.trim_end().to_string()
}

pub fn json(stats: &Stats) -> Result<String, serde_json::Error> {
    serde_json::to_string_pretty(stats)
}
```

`paint` 的两个版本放在同一个模块里，feature 关闭时签名保持一致，调用方不需要 `cfg`。

`serde_json::to_string_pretty` 返回 `Result`，不要直接 `unwrap`。输出失败属于工具错误，应该交给 `main` 统一处理。

## main.rs：流程、环境变量与退出码

```rust
mod cli;
mod report;
mod stats;

use std::error::Error;
use std::fmt;
use std::io;
use std::path::PathBuf;
use std::process::ExitCode;

type AppResult<T> = Result<T, AppError>;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("logstat: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> AppResult<()> {
    let args = cli::parse(std::env::args().skip(1)).map_err(AppError::Cli)?;

    if args.help {
        println!("{}", cli::USAGE);
        return Ok(());
    }

    let path = args
        .path
        .or_else(|| std::env::var_os("LOGSTAT_PATH").map(PathBuf::from));

    let stats = stats::read(path.as_deref())?;
    let output = if args.json {
        report::json(&stats)?
    } else {
        report::text(&stats, args.top)
    };

    println!("{output}");
    Ok(())
}
```

`std::env::var_os` 返回 `OsString`，适合路径。`var` 返回 `String`，遇到非 UTF-8 会失败；路径优先用 `var_os`。

错误类型把三类失败分开：

```rust
#[derive(Debug)]
enum AppError {
    Cli(String),
    Io(io::Error),
    Json(serde_json::Error),
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AppError::Cli(message) => write!(f, "{message}"),
            AppError::Io(error) => write!(f, "I/O error: {error}"),
            AppError::Json(error) => write!(f, "JSON error: {error}"),
        }
    }
}

impl Error for AppError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            AppError::Cli(_) => None,
            AppError::Io(error) => Some(error),
            AppError::Json(error) => Some(error),
        }
    }
}

impl From<io::Error> for AppError {
    fn from(error: io::Error) -> Self {
        AppError::Io(error)
    }
}

impl From<serde_json::Error> for AppError {
    fn from(error: serde_json::Error) -> Self {
        AppError::Json(error)
    }
}
```

`main` 只负责把错误写到 stderr 并返回非零退出码。库代码不调用 `process::exit`，测试和复用都更容易。

## 调用外部命令

需要调用 `git`、`rg` 这类工具时，用 `std::process::Command`，不要拼 shell 字符串：

```rust
use std::process::Command;

fn git_version() -> std::io::Result<String> {
    let output = Command::new("git").arg("--version").output()?;

    if !output.status.success() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::Other,
            String::from_utf8_lossy(&output.stderr).into_owned(),
        ));
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}
```

`Command::new("git").arg("--version")` 不经过 shell，参数不会被空格或分号拆分。需要检查 `status.success()`，不能只看有没有输出。

外部命令的边界：

- 不要把用户输入直接拼进 shell 命令。
- 明确设置工作目录和环境变量，不要继承不需要的敏感变量。
- 捕获 stdout 和 stderr，失败时保留 stderr。
- 设置超时或使用异步进程，避免工具卡死。
- 外部命令不存在时返回 `NotFound`，给出可操作的错误信息。

## 读编译错误：先看第一个

`cargo check` 只做类型检查，不生成机器码，比 `cargo build` 快。日常改代码先用它：

```bash
cargo check
cargo check --all-targets
```

编译器输出通常长这样：

```text
error[E0382]: borrow of moved value: `data`
 --> src/main.rs:4:15
  |
2 |     let data = String::from("log");
  |         ---- move occurs because `data` has type `String`
3 |     let moved = data;
  |                 ---- value moved here
4 |     println!("{data}");
  |               ^^^^ value borrowed here after move
  |
help: clone the value to avoid moving it
```

阅读顺序：

1. 先看错误码和第一行，不要从最下面的 `note` 开始。
2. 看 `-->` 指出的文件和行号。
3. 看 `|` 标记的移动、借用或类型不一致位置。
4. 看 `help:` 和 `note:`，它们通常给出最小修法。
5. 修完第一个错误再重新编译，后面的错误可能只是连锁反应。

常见错误码：

| 错误码 | 含义 | 常见修法 |
| --- | --- | --- |
| E0382 | 使用了已经移动的值 | `clone`、借用、调整所有权顺序 |
| E0502 | 可变借用和不可变借用冲突 | 缩短借用范围、`split_at_mut`、先拷贝 |
| E0499 | 同一作用域出现两个可变借用 | 一次只保留一个可变借用 |
| E0308 | 类型不匹配 | 统一分支类型、显式转换、检查返回类型 |
| E0599 | 方法或关联函数不存在 | 导入 trait、检查 feature、检查类型 |
| E0277 | trait bound 不满足 | 添加约束、派生 trait、换用合适类型 |
| E0433 | 找不到 crate 或模块 | 检查 `Cargo.toml`、`use` 路径和 feature |

### E0382：移动之后又使用

```rust
fn main() {
    let data = String::from("log");
    let moved = data;
    println!("{data}");
}
```

`String` 没有 `Copy`，赋值把所有权移给 `moved`。需要保留原值时用 `data.clone()`，或者把 `println!` 移到移动之前，或者让函数接收 `&str`。

### E0502：借用冲突

```rust
fn main() {
    let mut rows = vec![1, 2, 3];
    let first = &rows[0];
    rows.push(4);
    println!("{first}");
}
```

`first` 还借着 `rows`，`push` 需要可变借用。把 `first` 的使用移到 `push` 之前，或者先复制 `let first = rows[0];`。

### E0499：两个可变借用

```rust
fn main() {
    let mut text = String::from("a");
    let a = &mut text;
    let b = &mut text;
    a.push('b');
    b.push('c');
}
```

同一时刻只能有一个可变借用。把两次修改拆成先后两个作用域，或者用 `split_at_mut` 把不同部分分开。

### E0308：分支类型不一致

```rust
fn main() {
    let value: i32 = if true { 1 } else { "two" };
}
```

`if` 两个分支必须返回同一类型。把 `"two"` 改成数字，或者把整个表达式改成 `Result`/枚举，显式表达两种结果。

### E0599：方法不存在

```rust
use std::fs::File;

fn main() {
    let file = File::open("app.log").unwrap();
    for line in file.lines() {
        println!("{line:?}");
    }
}
```

`lines` 来自 `BufRead`，需要 `use std::io::BufRead;`，并且 `File` 要先包一层 `BufReader`。错误信息里的 “trait `BufRead` is required” 就是提示。

### E0277：trait bound 不满足

```rust
fn print_all<T>(items: Vec<T>) {
    for item in items {
        println!("{item}");
    }
}
```

`println!` 需要 `T: std::fmt::Display`。加上约束：

```rust
fn print_all<T: std::fmt::Display>(items: Vec<T>) {
    for item in items {
        println!("{item}");
    }
}
```

### E0433：找不到 crate

```rust
fn main() {
    let value: serde_json::Value = serde_json::json!({ "ok": true });
    println!("{value}");
}
```

`Cargo.toml` 没有 `serde_json` 时，编译器报 E0433。先加依赖，再检查 `use` 路径；feature 关闭时也会出现类似错误。

## 把工具跑起来

```bash
cargo run -- app.log
cargo run -- --json --top 3 app.log
cat app.log | cargo run --
LOGSTAT_PATH=app.log cargo run -- --top 5
cargo run --no-default-features -- app.log
```

发布：

```bash
cargo build --release
cargo install --path .
```

`cargo install --path .` 把二进制装进 `~/.cargo/bin`，之后可以直接运行 `logstat`。发布前跑 `cargo test`、`cargo clippy -- -D warnings`，并确认 `Cargo.lock` 已提交。

## 检查清单

- 模块按职责拆：参数、统计、输出、流程各管一件事。
- 依赖只加需要的 crate，feature 保持可叠加。
- `--top` 这类数值参数要检查零值和非法输入。
- 文件读取用 `BufReader`，标准输入和文件走同一条 `BufRead` 路径。
- JSON 输出返回 `Result`，不要在库代码里 `unwrap`。
- 环境变量用 `var_os` 处理路径，缺省值要写清楚。
- 外部命令用 `Command` 和独立参数，检查退出状态和 stderr。
- 先跑 `cargo check`，从第一个错误开始修。
- 看到 E0382 先想所有权，看到 E0502/E0499 先想借用范围。
- E0599 先检查 trait 是否导入，E0433 先检查依赖和 feature。
- `main` 负责退出码，库函数负责返回错误。

实用程序和编译器错误是一体两面：模块、依赖和错误类型设计得好，编译错误会更少、更局部；读错误的能力足够，重构时才敢动边界。

## 相关链接

- [Rust 官方错误索引](https://doc.rust-lang.org/error_codes/)
