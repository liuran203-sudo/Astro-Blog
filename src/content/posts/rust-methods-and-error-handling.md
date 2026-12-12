---
title: "Rust 的方法与错误管理"
date: 2026-12-24T10:00:00+08:00
description: "先把方法的接收者讲清楚，再把 Option、Result、panic、自定义错误和 anyhow/thiserror 串成一套可执行的错误处理方式。"
cover: "https://img.liuranblog.top/file/post_13.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "错误处理", "Option", "Result"]
series: ["Rust语言初步"]
reprint: false
---

前一篇把泛型、trait 和迭代器过了一遍。这一篇处理两件经常一起出现的事：方法怎么定义和调用，以及错误怎么表达、传播和收尾。

方法这一侧先看 `impl` 的接收者，后面把重心放到 `Option` 和 `Result` 的组合方法上。Rust 的错误处理大部分时间都在和这两个枚举打交道。

## 方法从接收者开始

方法定义在 `impl` 块里，第一个参数决定它是哪种方法。

```rust
#[derive(Debug)]
struct Counter {
    value: u32,
}

impl Counter {
    fn new() -> Self {
        Self { value: 0 }
    }

    fn value(&self) -> u32 {
        self.value
    }

    fn add(&mut self, amount: u32) {
        self.value += amount;
    }

    fn into_value(self) -> u32 {
        self.value
    }
}

fn main() {
    let mut counter = Counter::new();
    counter.add(3);
    println!("{}", counter.value());

    let value = counter.into_value();
    println!("{value}");
}
```

`&self` 借用当前值，适合读取；`&mut self` 可变借用，适合修改；`self` 拿走所有权，适合把结构体拆成内部数据。`new` 没有 `self` 参数，属于关联函数，用 `Counter::new()` 调用。

方法调用会自动处理借用和引用。`counter.add(3)` 等价于 `Counter::add(&mut counter, 3)`，但日常代码写前者。调用 `into_value` 之后，`counter` 的所有权被移走，后面不能再使用它。

方法链能连续调用，是因为每一步都返回一个可以继续调用方法的类型。错误处理里的 `map`、`and_then`、`unwrap_or` 能串起来，也是同一个道理。

## Option：可能没有值

`Option<T>` 有两个变体：`Some(T)` 和 `None`。Rust 用类型表达“这里可能没有值”，调用者必须先处理 `None`。

```rust
fn find_user(id: u32) -> Option<&'static str> {
    if id == 1 {
        Some("Ada")
    } else {
        None
    }
}

fn main() {
    let name = find_user(1)
        .map(|name| name.to_uppercase())
        .unwrap_or_else(|| String::from("匿名"));

    println!("{name}");

    let missing = find_user(99).map(|name| name.to_uppercase());
    println!("{missing:?}");
}
```

`map` 只处理 `Some` 里的值，`None` 会原样传下去。`unwrap_or_else` 在 `None` 时调用闭包生成默认值，闭包只在需要时执行。`unwrap_or` 接收一个现成的默认值，`unwrap_or_default` 用类型的 `Default` 实现。

`and_then` 适合下一步也可能返回 `Option` 的场景。`map` 会把结果再包一层 `Some`，`and_then` 会把嵌套的 `Option` 拍平：

```rust
fn parse_port(text: &str) -> Option<u16> {
    let value = text.trim().strip_prefix("port=")?;
    value.parse().ok()
}

fn main() {
    println!("{:?}", parse_port("port=8080"));
    println!("{:?}", parse_port("port=abc"));
    println!("{:?}", parse_port("8080"));
}
```

`strip_prefix` 返回 `Option<&str>`，`?` 在 `None` 时提前返回。`parse().ok()` 把 `Result` 转成 `Option`，解析失败就得到 `None`。整个函数没有 `match`，每一步的失败都会自动传递。

常用方法可以按用途记：

| 方法 | 作用 |
| --- | --- |
| `is_some` / `is_none` | 判断有没有值 |
| `map` | 转换 `Some` 里的值 |
| `and_then` | 串联另一个返回 `Option` 的操作 |
| `filter` | 值不满足条件时转成 `None` |
| `or` / `or_else` | 当前为 `None` 时提供备选值 |
| `unwrap_or` / `unwrap_or_else` | 提供默认值 |
| `as_ref` / `as_mut` | 借用内部值，避免移动 |
| `take` / `replace` | 从 `&mut Option` 中取走或替换值 |

![Rust Option 的两种分支：Some 携带值，None 表示没有值](https://rusttutorial.org/zh-cn/diagrams/option-match.svg)

*图：`Option` 把“有值”和“没有值”写进类型，`match` 和组合方法都必须覆盖这两个分支。*

`unwrap` 和 `expect` 也能取出值，`None` 时会直接 `panic`。正式代码里只在逻辑上已经确定是 `Some` 的地方使用，或者用 `expect` 写清楚这个假设。用户输入、文件内容、网络响应这类外部数据，优先用 `match`、`unwrap_or` 或 `?`。

## Result：可能失败

`Result<T, E>` 的两个变体都带数据：`Ok(T)` 表示成功，`Err(E)` 表示失败并携带原因。

```rust
#[derive(Debug)]
enum PortError {
    MissingPrefix,
    InvalidNumber(std::num::ParseIntError),
}

fn parse_port(text: &str) -> Result<u16, PortError> {
    let value = text
        .trim()
        .strip_prefix("port=")
        .ok_or(PortError::MissingPrefix)?;

    let port = value
        .parse::<u16>()
        .map_err(PortError::InvalidNumber)?;

    Ok(port)
}

fn main() {
    for line in ["port=8080", "8080", "port=abc"] {
        match parse_port(line) {
            Ok(port) => println!("端口：{port}"),
            Err(e) => println!("错误：{e:?}"),
        }
    }
}
```

`ok_or` 把 `Option` 转成 `Result`，`None` 时给出一个错误值。`map_err` 只改错误分支，把 `ParseIntError` 包装成 `PortError::InvalidNumber`。`?` 遇到 `Err` 会立即从当前函数返回，成功时把 `Ok` 里的值取出来。

`?` 的返回类型必须和当前函数的返回类型兼容。函数返回 `Result<T, E>`，`?` 才能提前返回 `Err`；函数返回 `Option<T>`，`?` 只能处理 `None`。错误类型不一致时，`?` 会调用 `From` 做转换，这也是自定义错误类型要实现的 trait。

`Result` 的常用方法和 `Option` 很像，区别在于多了一个错误分支：

| 方法 | 作用 |
| --- | --- |
| `is_ok` / `is_err` | 判断成功或失败 |
| `map` | 转换 `Ok` 里的值 |
| `map_err` | 转换 `Err` 里的错误 |
| `and_then` | 串联另一个返回 `Result` 的操作 |
| `or_else` | 当前失败时尝试另一个操作 |
| `unwrap_or` / `unwrap_or_else` | 失败时提供默认值 |
| `ok` / `err` | 转成 `Option`，丢掉另一半 |
| `unwrap` / `expect` | 失败时 panic，只适合确认不会失败的地方 |

![Rust 的 ? 运算符：成功取值，失败提前返回](https://rusttutorial.org/zh-cn/diagrams/question-mark.svg)

*图：`?` 在 `Ok` 时取出值继续执行，在 `Err` 时把错误返回给调用方。*

`main` 也可以返回 `Result`，这样顶层代码能直接用 `?`：

```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port: u16 = "8080".parse()?;
    println!("端口：{port}");
    Ok(())
}
```

`Box<dyn std::error::Error>` 能装下实现了标准 `Error` trait 的错误类型。小工具这样写够了，应用代码通常会换成 `anyhow::Result<()>`，日志和错误链会更完整。

## panic 与 Result 的边界

`panic!` 会立刻停止当前线程，打印消息和位置，默认开始栈展开；开启 `panic = "abort"` 时直接终止进程。数组越界、对 `None` 调用 `unwrap`、整数除以零，都会触发 panic。

```rust
fn average(values: &[i32]) -> i32 {
    assert!(!values.is_empty(), "average 至少需要一个数字");

    let total: i32 = values.iter().sum();
    total / values.len() as i32
}

fn main() {
    let values = [70, 80, 90];
    assert_eq!(average(&values), 80);
    println!("平均值：{}", average(&values));
}
```

`assert!` 检查条件，`assert_eq!` 比较两个值，失败时都会 panic。`expect("消息")` 和 `unwrap()` 一样取 `Option` 或 `Result` 里的值，失败时带上自定义消息。它们适合表达“代码正确时这里不可能失败”的假设。

`Result` 适合调用者可以处理的失败：用户输入无效、文件不存在、网络请求超时、配置项缺失。`panic!` 适合代码本身的 bug：数组索引算错、状态机进入了不可能的分支、内部不变量被破坏。

这个边界可以用一句话判断：失败来自程序外部，返回 `Result`；失败只可能来自代码内部的错误，用 `panic!` 或 `assert!`。库的公有 API 里尤其要谨慎，调用者通常不希望一个普通输入错误把整个进程带走。

## 自定义错误类型

小例子里用 `String` 当错误类型很方便，调用者能打印，但没法可靠地区分错误种类。函数能以多种方式失败时，用枚举给每种失败一个变体。

```rust
use std::error::Error;
use std::fmt;
use std::num::ParseIntError;

#[derive(Debug)]
enum ConfigError {
    MissingEquals,
    BadPort(ParseIntError),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::MissingEquals => write!(f, "配置行缺少等号"),
            ConfigError::BadPort(_) => write!(f, "端口无法解析为数字"),
        }
    }
}

impl Error for ConfigError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            ConfigError::MissingEquals => None,
            ConfigError::BadPort(e) => Some(e),
        }
    }
}

impl From<ParseIntError> for ConfigError {
    fn from(e: ParseIntError) -> Self {
        ConfigError::BadPort(e)
    }
}

fn parse_port(line: &str) -> Result<u16, ConfigError> {
    let (_, value) = line
        .split_once('=')
        .ok_or(ConfigError::MissingEquals)?;

    let port = value.trim().parse::<u16>()?;
    Ok(port)
}

fn main() {
    for line in ["port=8080", "port", "port=abc"] {
        match parse_port(line) {
            Ok(port) => println!("端口：{port}"),
            Err(e) => {
                println!("错误：{e}");
                if let Some(cause) = e.source() {
                    println!("原因：{cause}");
                }
            }
        }
    }
}
```

`Display` 负责给人看的消息，`Error::source` 返回底层原因，`From<ParseIntError>` 让 `?` 能自动把解析错误转成 `ConfigError::BadPort`。调用者可以 `match` 具体变体，也可以顺着 `source()` 打印整条错误链。

标准库的 `Error` trait 要求类型同时实现 `Debug` 和 `Display`，所以 `#[derive(Debug)]` 和手写 `Display` 都不能少。`source()` 默认返回 `None`，有底层错误时再覆盖。

手写这些实现很适合学习，项目里重复多了就该交给 `thiserror`。

## thiserror 与 anyhow

`thiserror` 负责定义错误类型。枚举仍然自己写，`Display`、`Error` 和 `From` 由派生宏生成。

```toml
[dependencies]
thiserror = "2"
```

```rust
use thiserror::Error;

#[derive(Debug, Error)]
enum ConfigError {
    #[error("配置行缺少等号")]
    MissingEquals,

    #[error("端口无法解析为数字")]
    BadPort(#[from] std::num::ParseIntError),
}
```

`#[error("...")]` 生成 `Display`，`#[from]` 生成 `From` 并把字段标记为错误原因。字段可以直接写 `{0}` 或 `{字段名}`，把内部数据放进消息。

`anyhow` 负责传播错误。`anyhow::Result<T>` 是 `Result<T, anyhow::Error>` 的简写，实现了 `std::error::Error + Send + Sync + 'static` 的错误都能装进去。

```toml
[dependencies]
anyhow = "1"
```

```rust
use anyhow::{Context, Result};

fn load_port(text: &str) -> Result<u16> {
    let value = text
        .trim()
        .strip_prefix("port=")
        .context("配置缺少 port=")?;

    let port = value.parse().context("端口无法解析")?;
    Ok(port)
}

fn main() -> Result<()> {
    let port = load_port("port=8080").context("加载配置失败")?;
    println!("端口：{port}");
    Ok(())
}
```

`Context` 给 `Result` 和 `Option` 加上下文。`.context("...")` 接收固定消息，`.with_context(|| ...)` 接收闭包，消息需要拼接时用它。错误一层层往上传，打印时用 `{:#}` 看一行错误链，用 `{:?}` 看完整报告。

`anyhow` 还提供几个宏：

```rust
use anyhow::{anyhow, bail, ensure, Result};

fn withdraw(balance: u32, amount: u32) -> Result<u32> {
    ensure!(amount > 0, "金额必须大于零");

    if amount > balance {
        bail!("余额不足：余额 {balance}，想取出 {amount}");
    }

    Ok(balance - amount)
}

fn find_user(id: u32) -> Result<&'static str> {
    match id {
        1 => Ok("Ada"),
        _ => Err(anyhow!("没有 ID 为 {id} 的用户")),
    }
}

fn main() {
    println!("{:?}", withdraw(100, 30));
    println!("{:?}", withdraw(100, 250));
    println!("{:?}", find_user(1));
    println!("{:?}", find_user(7));
}
```

`ensure!` 在条件为 false 时返回错误，`bail!` 直接返回错误，`anyhow!` 只创建错误值。三者的消息都支持 `format!` 风格插值。

![anyhow 的错误链：外层上下文逐层包住底层原因](https://rusttutorial.org/zh-cn/diagrams/anyhow-chain.svg)

*图：`context` 给错误加一层说明，底层原因仍然保留在链里，`{:#}` 和 `{:?}` 能看到不同详细程度。*

库和应用的分工可以记成一句话：库的公有 API 用 `thiserror` 返回精确枚举，应用顶层用 `anyhow` 加 context 并打印。库返回 `anyhow::Result` 会让调用者失去按变体处理错误的能力，只适合示例、测试和内部工具。

## 组合示例：读取配置并启动

下面把自定义错误、`?`、`anyhow` 上下文和一个简单的配置解析放在一起。

```rust
mod config {
    use thiserror::Error;

    #[derive(Debug, Error)]
    pub enum ConfigError {
        #[error("配置行缺少等号")]
        MissingEquals,

        #[error("端口无法解析为数字")]
        BadPort(#[from] std::num::ParseIntError),
    }

    pub fn parse_port(line: &str) -> Result<u16, ConfigError> {
        let (_, value) = line
            .split_once('=')
            .ok_or(ConfigError::MissingEquals)?;

        let port = value.trim().parse::<u16>()?;
        Ok(port)
    }
}

use anyhow::{Context, Result};
use config::ConfigError;

fn start(line: &str) -> Result<u16> {
    let port = config::parse_port(line).context("读取端口配置失败")?;
    Ok(port)
}

fn main() -> Result<()> {
    let port = start("port=8080").context("服务启动失败")?;
    println!("监听端口：{port}");

    if let Err(e) = start("port=abc") {
        println!("{e:#}");
        if let Some(cause) = e.downcast_ref::<ConfigError>() {
            println!("底层错误：{cause}");
        }
    }

    Ok(())
}
```

`config` 模块返回 `ConfigError`，调用者可以精确匹配。`start` 用 `anyhow` 加一层上下文，`main` 继续往上加。`downcast_ref` 能在包了上下文之后找回原始错误类型，需要针对具体错误做处理时很有用。

这段代码里，`?` 负责传播，`context` 负责补充场景，`Display` 负责最终展示。三层职责分开，错误信息不会只剩下一个孤零零的“失败”。

## 选择表

| 场景 | 用法 |
| --- | --- |
| 值可能不存在 | `Option<T>` |
| 操作可能失败，调用者能处理 | `Result<T, E>` |
| 代码内部 bug、不可恢复状态 | `panic!`、`assert!` |
| 库的公有 API | `thiserror` 定义的枚举 |
| 应用入口、脚本、测试 | `anyhow::Result` + `context` |
| 快速原型 | `Box<dyn Error>` 或 `anyhow` |
| 需要保留错误种类 | 自定义枚举，不用 `String` |
| 需要打印完整错误链 | `{:#}` 或 `{:?}` |

## 常见坑

- `map` 会把返回值重新包进 `Some` 或 `Ok`，下一步本身返回 `Option` 或 `Result` 时用 `and_then`。
- `unwrap` 在 `None` 或 `Err` 时会 panic，正式代码里优先用 `unwrap_or`、`?` 或 `expect` 加清楚的消息。
- `?` 只能用在返回 `Result` 或 `Option` 的函数里，闭包里的 `?` 要求闭包本身返回对应类型。
- 错误类型不一致时，`?` 依赖 `From` 做转换；只实现 `Into` 不够。
- `unwrap_or_default` 会丢掉错误，只在默认值确实是合理结果时使用。
- `anyhow` 的 `{}` 只打印最外层消息，完整错误链用 `{:#}` 或 `{:?}`。
- 库的公有 API 返回 `anyhow::Result`，调用者很难按错误种类处理。
- `thiserror` 的 `#[from]` 已经记录了原因，消息里再写 `{0}` 会让错误链重复同一段文字。
- `assert!` 和 `assert_eq!` 在 release 构建里也会执行，别把开销大的检查放进去。
- `main` 返回 `Result` 时，错误会打到 `stderr` 并以非零状态码退出，适合命令行工具。

## 收尾

方法让类型拥有清楚的操作入口，`Option` 和 `Result` 的组合方法让错误处理保持线性。能恢复的失败交给 `Result`，代码内部的 bug 交给 `panic!`，库用 `thiserror` 定义错误，应用用 `anyhow` 补充上下文。

写错误处理时，先把失败分类，再决定返回类型。把所有错误都塞进 `String`，调用者只能比较文本；把所有错误都 `unwrap`，程序会在最不合适的地方停下。类型和组合方法用对了，错误路径会和正常路径一样清楚。

## 相关链接

- [Rust 官方文档](https://rust-lang.org/zh-CN/learn/)
