---
title: "Rust 的测试与调试"
date: 2027-01-02T10:00:00+08:00
description: "从单元测试、集成测试和文档测试讲到 cargo test、断言、should_panic 与 dbg!，把 Rust 项目放进一套可重复的验证流程。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "测试", "调试", "Cargo"]
series: ["Rust语言初步"]
reprint: false
---

前面几篇把语法、类型、所有权、错误处理和项目组织铺开了。代码开始变多之后，下一步需要一套能反复执行的验证方式：怎么确认改动没有破坏旧行为，出错时怎么定位。

这一篇把 Rust 的测试和调试工具串起来。测试覆盖单元测试、集成测试和文档测试，调试部分用 `dbg!`、panic 回溯和 clippy 处理常见问题。

## 测试是普通函数

Rust 的测试没有单独的测试语言。测试函数带 `#[test]` 属性，用 `assert!`、`assert_eq!` 这类宏检查结果，`cargo test` 负责编译和运行。

先建一个库项目，package 名为 `port_parser`，把下面的 `parse_port` 放进 `src/lib.rs`。这样单元测试、集成测试和文档测试都能围绕同一个公开 API 展开。

```bash
cargo new port_parser --lib
cd port_parser
```

先看一个可以被测试的函数：

```rust
pub fn parse_port(input: &str) -> Result<u16, String> {
    let port: u16 = input
        .trim()
        .parse()
        .map_err(|_| String::from("端口必须是数字"))?;

    if port == 0 {
        return Err(String::from("端口不能为零"));
    }

    Ok(port)
}
```

这个函数接受字符串，返回 `Result<u16, String>`。正常输入返回端口号，空字符串、非数字、0 和越界值都返回错误。

## 第一个单元测试

单元测试通常和被测代码放在同一个文件里，用 `#[cfg(test)]` 包住测试模块：

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_port() {
        assert_eq!(parse_port("8080"), Ok(8080));
    }

    #[test]
    fn rejects_zero_port() {
        assert!(parse_port("0").is_err());
    }

    #[test]
    fn rejects_non_numeric_port() {
        let error = parse_port("abc").unwrap_err();
        assert!(error.contains("数字"));
    }
}
```

`#[cfg(test)]` 让整个模块只在测试构建里编译，正式二进制不会带上测试代码。`use super::*` 把父模块里的 `parse_port` 引入测试作用域。

`#[test]` 标记测试函数。测试函数不带参数，返回 `()` 或实现了 `Debug` 的错误类型。`assert_eq!` 比较两个值，失败时同时打印左边和右边的结果；`assert!` 只检查布尔条件。

测试名称描述行为，比 `test1`、`test2` 有用。失败输出会直接指出哪个测试、哪一行、期望值和实际值。

## 断言与 panic

`assert!`、`assert_eq!`、`assert_ne!` 失败时会 panic。测试框架捕获 panic，把这个测试标记为失败，其他测试继续运行。

需要验证某段代码会 panic 时，用 `#[should_panic]`：

```rust
fn divide(a: i32, b: i32) -> i32 {
    assert_ne!(b, 0, "除数不能为零");
    a / b
}

#[test]
#[should_panic(expected = "除数不能为零")]
fn divide_by_zero_panics() {
    let _ = divide(10, 0);
}
```

`expected` 是 panic 消息的子串。不写 `expected` 时，任何 panic 都会让测试通过，容易把真正的错误隐藏掉。

测试也可以返回 `Result`，直接用 `?`：

```rust
#[test]
fn parses_port_with_result() -> Result<(), String> {
    let port = parse_port("8080")?;
    assert_eq!(port, 8080);
    Ok(())
}
```

测试返回 `Err` 时失败，返回 `Ok(())` 时通过。错误类型需要实现 `Debug`，`String` 满足这个条件。

## 集成测试

单元测试放在 `src` 里，能访问私有函数。集成测试放在 `tests/` 目录，编译成独立的 crate，只能调用库的公开 API。

假设 package 名是 `port_parser`，`src/lib.rs` 暴露了 `parse_port`，集成测试可以写成：

```rust
// tests/port.rs
use port_parser::parse_port;

#[test]
fn parses_port_from_public_api() {
    assert_eq!(parse_port("8080").unwrap(), 8080);
}

#[test]
fn rejects_invalid_port_from_public_api() {
    assert!(parse_port("70000").is_err());
}
```

`tests/` 下的每个文件都是一个独立测试 crate。它们像外部用户一样使用你的库，适合验证公开行为、模块边界和真实调用方式。

集成测试看不到私有函数。需要测试内部实现时，把测试放回 `src` 的 `#[cfg(test)]` 模块。需要验证公开契约时，放 `tests/`。

## 文档测试

文档注释里的代码块会被 `cargo test` 编译和执行，这类测试叫文档测试：

```rust
/// 解析端口号。
///
/// ```
/// let port = port_parser::parse_port("8080").unwrap();
/// assert_eq!(port, 8080);
/// ```
pub fn parse_port(input: &str) -> Result<u16, String> {
    let port: u16 = input
        .trim()
        .parse()
        .map_err(|_| String::from("端口必须是数字"))?;

    if port == 0 {
        return Err(String::from("端口不能为零"));
    }

    Ok(port)
}
```

文档测试的好处是示例不会过期。公开 API 改了签名，文档里的代码会跟着编译失败。

代码块可以加标记控制行为：

| 标记 | 行为 |
| --- | --- |
| 无标记 | 编译并运行 |
| `no_run` | 编译，不运行 |
| `ignore` | 跳过 |
| `should_panic` | 期望 panic |
| `compile_fail` | 期望编译失败 |

涉及网络、文件系统或耗时的示例用 `no_run`；故意展示错误的示例用 `compile_fail`。

## cargo test 常用命令

| 命令 | 作用 |
| --- | --- |
| `cargo test` | 运行单元测试、集成测试和文档测试 |
| `cargo test parses` | 只运行名称包含 `parses` 的测试 |
| `cargo test --lib` | 只运行库的单元测试 |
| `cargo test --test port` | 只运行 `tests/port.rs` |
| `cargo test --doc` | 只运行文档测试 |
| `cargo test -- --nocapture` | 显示测试里的 `println!` 输出 |
| `cargo test -- --test-threads=1` | 串行运行测试 |
| `cargo test -- --ignored` | 运行被标记为忽略的测试 |

测试默认并行执行。多个测试同时读写同一个文件、同一个数据库或同一个全局状态时，结果会互相干扰。需要串行时用 `--test-threads=1`，更稳妥的做法是给每个测试独立的临时目录。

慢测试可以加 `#[ignore]`：

```rust
#[test]
#[ignore = "需要外部数据库"]
fn imports_large_dataset() {
    // 只在显式运行 --ignored 时执行
}
```

日常 `cargo test` 跳过它，需要时再单独运行。

## 调试：dbg! 和回溯

`dbg!` 把表达式、文件名和行号一起打印到标准错误，然后返回表达式的值：

```rust
fn main() {
    let values = vec![10, 20, 30];

    let doubled: Vec<i32> = values
        .iter()
        .map(|value| value * 2)
        .collect();

    dbg!(&doubled);
    println!("{doubled:?}");
}
```

输出会带上 `src/main.rs:8` 这样的位置，比手写 `println!` 更容易定位。`dbg!` 适合临时观察，提交前删掉，或者换成正式的日志。

panic 发生时，默认只打印消息和位置。打开回溯：

```bash
RUST_BACKTRACE=1 cargo run
```

PowerShell 里写成：

```powershell
$env:RUST_BACKTRACE=1; cargo run
```

`RUST_BACKTRACE=full` 会打印完整调用栈。回溯里先看自己代码的栈帧，标准库和第三方库的帧通常放在后面。

测试里的 `println!` 默认被捕获，失败时才显示。想在测试通过时也看到输出，加 `-- --nocapture`。

## 静态检查

测试验证运行时行为，编译器和 clippy 负责另一层检查：

```bash
cargo fmt --check
cargo clippy --all-targets --all-features
cargo test
```

`cargo fmt --check` 只检查格式，不改文件；`cargo clippy` 检查常见写法问题、可疑的借用和多余分配；`cargo test` 跑行为测试。三者放进提交前流程，能挡住大部分低级问题。

需要逐步调试时，可以用 `rust-gdb`、`rust-lldb`，或者在 VS Code 里配合 CodeLLDB。日常定位问题，`dbg!`、panic 回溯和测试失败输出已经够用。

## 常见坑

- 测试函数带参数会编译失败。需要参数化时用循环或表驱动测试，不要给 `#[test]` 函数加参数。
- 集成测试访问私有函数会失败。私有实现放单元测试，公开 API 放集成测试。
- 测试默认并行，共享同一个文件会产生随机失败。用唯一临时路径，或者串行运行。
- `assert_eq!` 要求类型实现 `Debug` 和 `PartialEq`。自定义结构体记得派生 `Debug`。
- `#[should_panic]` 不写 `expected` 会接受任何 panic，可能把无关错误当成通过。
- `dbg!` 留在生产代码里会污染标准错误。调试结束就删掉，正式输出用日志。
- 文档测试也是测试。示例里的 `unwrap`、路径和 API 名称都要能编译。
- 测试通过不代表逻辑正确，断言写错也会让测试失去意义。测试要覆盖正常值、边界值和错误分支。

## 收尾

单元测试验证私有实现，集成测试验证公开 API，文档测试保证示例不过期。`cargo test` 把三者放进同一条命令，`dbg!`、panic 回溯和 clippy 负责定位与静态检查。

写 Rust 项目时，先把核心函数拆成可测试的纯逻辑，再用测试固定输入输出。文件、网络和命令行入口放在薄薄的外层，测试只碰内层。测试覆盖到位之后，后面的重构才有安全的落点。

## 相关链接

- [Rust 官方文档：测试](https://doc.rust-lang.org/book/ch11-00-testing.html)
