---
title: "程序结构、注释与格式化输出"
date: 2028-01-01T10:00:00+08:00
description: "补齐入门系列没有展开的部分：源文件与 crate 的关系、语句和表达式边界、rustdoc 文档注释，以及 Display、Debug 和格式说明符。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "rustdoc", "格式化", "补充"]
series: ["Rust相关补充"]
reprint: false
---

入门第二篇已经用过 `main`、`println!`、`//` 和 `{}`；包管理那一篇讲过 package、crate 和 module；测试那一篇提过文档测试。这些内容分散在不同文章里，细节没有完全展开。

这一篇只处理补充点：源文件如何组成 crate，语句和表达式在边界上的区别，注释如何变成 rustdoc 页面，格式化输出如何控制宽度、精度和自定义类型。所有权、错误处理和 Cargo 依赖不在这里重复。

## 入口、crate 根和源文件

`src/main.rs` 是二进制 crate 的根，必须有 `main`。`src/lib.rs` 是库 crate 的根，不需要 `main`。一个 package 可以同时有这两个文件，也可以把额外的二进制放在 `src/bin/` 下。

| 文件 | 角色 |
| --- | --- |
| `src/main.rs` | 二进制 crate 根，程序入口 |
| `src/lib.rs` | 库 crate 根，对外提供 API |
| `src/bin/tool.rs` | 额外的二进制 crate |
| `src/text.rs` | 由 `mod text;` 声明的模块文件 |

`main` 的签名可以不带参数，也可以返回实现了 `Termination` 的类型。返回 `Result` 时，`?` 能把错误直接交给运行时处理：

```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let value: i32 = "42".parse()?;
    println!("value = {value}");
    Ok(())
}
```

这段代码失败时会打印错误并返回非零退出码。入口函数的返回类型不是固定模板，命令行工具和需要传播错误的程序常用 `Result`。

模块和路径的完整规则在包管理那篇已经展开。这里只强调一点：`mod` 是声明，不是加载文件。`src/lib.rs` 里写了 `mod text;`，编译器才会去找 `src/text.rs` 或 `src/text/mod.rs`。

## 语句和表达式的边界

Rust 以表达式为中心。大部分会产生值的结构都是表达式，可以嵌套在另一个表达式里。语句负责把求值过程按顺序排开。

`let` 是语句，不产生值。赋值、函数调用和带分号的表达式也可以作为语句。去掉分号之后，很多结构会变成表达式：

```rust
fn main() {
    let x = if true { 1 } else { 2 };
    let y = loop { break 3; };
    let z = match x {
        1 => "one",
        _ => "other",
    };

    let block = {
        let doubled = x * 2;
        doubled + 1
    };

    println!("{x} {y} {z} {block}");
}
```

`if`、`match`、`loop` 和代码块都能产生值。代码块最后一行不加分号，它的值就是整个块的值。加上分号后，块的值变成 `()`。

函数体也是代码块。函数声明了返回类型，最后一行就必须给出对应类型的表达式；提前结束时用 `return`。

有些表达式的类型是 `!`，表示它们不会正常返回：

```rust
fn fail() -> i32 {
    panic!("不会返回")
}

fn main() {
    let value = if true { 1 } else { fail() };
    println!("{value}");
}
```

`panic!`、`return`、`break` 和 `continue` 都属于这类发散表达式。它们可以出现在需要其他类型的位置，因为控制流不会继续往下走。

## 注释的几种形式

普通注释有两种：

```rust
// 行注释

/*
块注释
可以跨行
*/
```

Rust 的块注释允许嵌套。`/* /* */ */` 是合法的，注释在最后一个 `*/` 结束。普通注释在编译器眼里等同于空白，不影响程序行为。

文档注释是另一种东西。它会被编译成 `#[doc]` 属性，交给 rustdoc 生成页面：

| 写法 | 作用位置 |
| --- | --- |
| `///` | 后面的 item |
| `//!` | 当前模块或 crate |
| `/** ... */` | 后面的 item |
| `/*! ... */` | 当前模块或 crate |

`///` 必须正好三个斜杠。`////` 只是普通注释。`//!` 通常放在 `lib.rs` 或模块文件的开头，用来说明这个 crate 或模块本身。

```rust
//! 一个小型文本工具库。
//!
//! 这个 crate 只提供字符串清理相关的函数。

/// 把连续空白压缩成一个空格。
///
/// # Examples
///
/// ```
/// use text_tools::squeeze;
/// assert_eq!(squeeze("a   b"), "a b");
/// ```
pub fn squeeze(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}
```

这个代码块假设 crate 名是 `text_tools`。文档注释里的 Markdown 会被 rustdoc 解析，代码块会被 `cargo test` 当作文档测试编译。

## rustdoc：把注释变成文档

`cargo doc` 读取 crate 的文档注释，生成 HTML。常用命令：

```bash
cargo doc --open
cargo doc --no-deps
cargo test --doc
```

`--open` 生成后直接打开浏览器，`--no-deps` 只给当前 crate 生成文档。`cargo test --doc` 只运行文档测试。

公共 API 的文档通常按这个顺序写：

1. 一句话说明它做什么
2. 更详细的行为和边界
3. 可运行的示例
4. `# Panics`、`# Errors`、`# Safety` 等章节

`# Panics` 说明什么输入会 panic，`# Errors` 说明什么情况返回 `Err`，`# Safety` 留给 `unsafe` 函数。章节标题用 Markdown 一级标题写在文档注释里，rustdoc 会把它渲染成固定区块。

```rust
/// 从键值对文本里读取端口。
///
/// 输入必须形如 `port=8080`。
///
/// # Errors
///
/// 缺少 `port=` 前缀、值不是数字、端口为零时返回错误。
///
/// # Examples
///
/// ```
/// let port = parse_port("port=8080").unwrap();
/// assert_eq!(port, 8080);
/// ```
pub fn parse_port(input: &str) -> Result<u16, String> {
    let value = input
        .strip_prefix("port=")
        .ok_or_else(|| String::from("缺少 port= 前缀"))?;

    let port: u16 = value
        .parse()
        .map_err(|_| String::from("端口必须是数字"))?;

    if port == 0 {
        return Err(String::from("端口不能为零"));
    }

    Ok(port)
}
```

文档里的类型名、函数名可以用反引号包住。需要链接到其他 item 时，用 intra-doc link：

```rust
/// 解析端口，规则见 [`parse_port`]。
pub fn parse_port_or_default(input: &str) -> u16 {
    parse_port(input).unwrap_or(8080)
}
```

`[`parse_port`]` 会被 rustdoc 解析成指向同 crate 中该函数的链接。路径写错时，`cargo doc` 通常会给出警告。

不想出现在文档里的公共 item 可以加 `#[doc(hidden)]`。这个属性只影响文档展示，不会改变可见性，也不会阻止外部调用。真正的内部 API 应该用 `pub(crate)` 或更窄的可见性。

`cargo test` 会编译并运行文档示例。示例需要网络、文件或外部服务时，用 `no_run`；故意展示编译错误的示例用 `compile_fail`。文档示例长期留在代码旁边，签名变化后很容易被发现。

## Display 和 Debug

`{}` 使用 `Display`，`{:?}` 使用 `Debug`。`Debug` 面向调试，通常直接派生；`Display` 面向用户，需要为类型写一个稳定的文本表示。

```rust
use std::fmt;

#[derive(Debug)]
struct Point {
    x: f64,
    y: f64,
}

impl fmt::Display for Point {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "({:.1}, {:.1})", self.x, self.y)
    }
}

fn main() {
    let point = Point { x: 1.234, y: 5.678 };

    println!("{point}");
    println!("{point:?}");
    println!("{point:#?}");
}
```

`#[derive(Debug)]` 让 `{:?}` 和 `{:#?}` 可用。`#?` 会展开结构体字段并加上缩进，排查嵌套数据时很方便。

`Display` 的实现不自动继承格式参数。上面的 `fmt` 方法没有处理宽度和对齐，所以 `{point:>20}` 不会按照预期补空格。需要支持这些参数时，在 `fmt` 里读取 `f.width()`、`f.precision()`，再调用 `f.pad` 或 `f.pad_integral`。

```rust
impl fmt::Display for Point {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = format!("({:.1}, {:.1})", self.x, self.y);
        f.pad(&text)
    }
}
```

`f.pad` 会按格式化参数补齐。自定义 `Display` 要决定哪些参数有意义，不能假设调用者只用 `{}`。

## 格式说明符

格式字符串里的冒号后面可以跟一组参数。常用的组合如下：

| 写法 | 效果 |
| --- | --- |
| `{:?}` | `Debug` 格式 |
| `{:#?}` | 带缩进的 `Debug` 格式 |
| `{:>8}` | 右对齐，最小宽度 8 |
| `{:<8}` | 左对齐，最小宽度 8 |
| `{:^8}` | 居中对齐，最小宽度 8 |
| `{:08}` | 用零补齐到 8 位 |
| `{:+.2}` | 强制显示符号，保留两位小数 |
| `{:#x}` | 带 `0x` 前缀的十六进制 |
| `{:e}` | 科学计数法 |

```rust
fn main() {
    println!("|{:>8}|", "hi");
    println!("|{:<8}|", "hi");
    println!("|{:^8}|", "hi");
    println!("{:08}", 42);
    println!("{:+.2}", 3.14159);
    println!("{:#x}", 255);

    let width = 6;
    println!("|{:>width$}|", "hi");
    println!("|{:.*}|", 2, 3.14159);
}
```

宽度和精度都可以从参数里取。`{:>width$}` 引用名为 `width` 的参数，`{:.*}` 先读取精度，再读取要格式化的值。

位置参数和命名参数可以混用：

```rust
fn main() {
    println!("{1} {0}", "a", "b");
    println!("{name}: {score:.1}", name = "Ferris", score = 9.55);
    println!("{{literal braces}}");
}
```

显式位置参数不会推进 `{}` 的计数。格式字符串必须是字面量，编译器需要在编译期检查占位符和参数数量。`{{` 和 `}}` 用来输出字面量花括号。

## println!、format! 和 write!

`println!` 写 stdout 并追加换行，`print!` 不追加换行，`eprintln!` 写 stderr。日志和错误提示走 stderr，程序结果走 stdout，管道和重定向才不会混在一起。

`format!` 返回 `String`，适合先拼好文本再交给日志、文件或网络：

```rust
use std::fmt::Write;

fn main() {
    let name = "Rust";
    let message = format!("Hello, {name}!");
    println!("{message}");

    let mut buffer = String::new();
    write!(&mut buffer, "{name}: {}", 2026).unwrap();
    println!("{buffer}");

    eprintln!("这条写到 stderr");
}
```

`write!` 直接把内容写进实现了 `fmt::Write` 或 `io::Write` 的目标，避免先创建一个临时 `String`。`String` 实现了 `fmt::Write`，所以上面的写法不需要额外分配中间结果。

`format_args!` 创建一个只借用栈上数据的格式化参数对象，通常交给 `write!` 或日志宏使用。它不适合作为返回值长期保存，因为借用关系只在当前表达式内有效。

## 把文档和格式化放在一起

下面这个类型既提供用户可读的 `Display`，也提供调试用的 `Debug`。文档注释说明输出格式，示例跟着类型走：

````rust
use std::fmt;

/// 一条带单位的长度。
///
/// # Examples
///
/// ```
/// use measure::Length;
/// let length = Length::meters(1.5);
/// assert_eq!(length.to_string(), "1.50 m");
/// ```
#[derive(Debug)]
pub struct Length {
    meters: f64,
}

impl Length {
    pub fn meters(value: f64) -> Self {
        Self { meters: value }
    }
}

impl fmt::Display for Length {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.2} m", self.meters)
    }
}
````

`Debug` 输出 `Length { meters: 1.5 }`，`Display` 输出 `1.50 m`。两个 trait 服务不同读者，不需要强行统一。

## 检查清单

- `src/main.rs` 和 `src/lib.rs` 的角色不同，`mod` 只声明模块，不负责加载任意文件。
- 去掉分号会让代码块、`if`、`match` 和循环变成表达式；加上分号通常得到 `()`。
- `///` 和 `//!` 是文档注释，分别写给后面的 item 和当前模块。
- 公共 API 写摘要、行为、示例和错误/ panic 章节，示例用 `cargo test --doc` 验证。
- `Display` 面向用户，`Debug` 面向调试；自定义 `Display` 要主动处理宽度和精度。
- 格式字符串在编译期检查，宽度、精度、对齐和进制可以组合使用。
- 正常结果写 stdout，诊断信息写 stderr；需要复用文本时用 `format!`。

这些细节不影响所有权规则，却决定了代码是否好读、文档是否可用、输出是否稳定。写库时先把公共接口的文档补上，写命令行工具时先把 stdout 和 stderr 分开，后面的维护会轻松很多。

## 相关链接

- [Rust 官方文档：std::fmt](https://doc.rust-lang.org/std/fmt/)
