---
title: "Rust 的内存与包管理"
date: 2026-12-27T10:00:00+08:00
description: "从栈、堆、所有权、借用和生命周期讲到 Cargo 的包、依赖、模块与工作区，把内存规则和项目组织放进同一套实践里。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "内存管理", "Cargo", "生命周期"]
series: ["Rust语言初步"]
reprint: false
---

上一篇把 `Option`、`Result` 和错误传播收在一起。这一篇换到更底层：值放在哪里、谁能使用它、引用能活多久；后半部分把这些代码放进 Cargo 项目，讲包、crate、依赖和工作区。

## 栈、堆和作用域

程序运行时，固定大小的数据通常放在栈上，编译期无法确定大小的数据放在堆上。栈帧随函数调用创建和销毁，堆上的内存由分配器给出，需要有人负责释放。

Rust 把释放责任交给所有者。所有者离开作用域，值自动调用 `Drop`，堆上的缓冲区随之释放。

```rust
fn main() {
    let name = String::from("Ada");
    println!("{name}");
}
```

`String` 在栈上保存指针、长度和容量，真正的字符数据放在堆上。`name` 离开作用域时，`String` 的 `Drop` 释放堆缓冲区。没有垃圾回收器，也没有手写 `free`。

栈上的 `i32` 复制成本很低；堆上的 `String` 移动时只复制那三个字段，缓冲区不动。理解这一点，后面的移动、克隆和借用规则会顺很多。

## 所有权三条规则

所有权围绕三条规则展开：

1. 每个值都有一个所有者。
2. 同一时刻只能有一个所有者。
3. 所有者离开作用域，值被丢弃。

```rust
fn main() {
    let s1 = String::from("hello");
    let s2 = s1;

    println!("{s2}");
}
```

`let s2 = s1;` 把所有权从 `s1` 移到 `s2`，`s1` 随即失效。后面再使用 `s1`，编译器会报 `E0382: borrow of moved value`。

移动只转交所有权，不复制堆上的字节。这样同一块内存只有一个释放者，不会出现两次释放。

需要两份独立数据时，调用 `clone`：

```rust
fn main() {
    let s1 = String::from("hello");
    let s2 = s1.clone();

    println!("{s1} {s2}");

    let x = 5;
    let y = x;
    println!("{x} {y}");
}
```

`clone` 复制堆数据，两个 `String` 各自拥有自己的缓冲区。`i32` 这类实现了 `Copy` 的类型在赋值时按位复制，原变量仍然有效。

| 类型 | 赋值或传参时 | 说明 |
| --- | --- | --- |
| `i32`、`f64`、`bool`、`char` | 复制 | 实现了 `Copy` |
| `String`、`Vec<T>`、`Box<T>` | 移动 | 堆缓冲区不复制 |
| `&T` | 复制 | 引用本身可以复制 |
| `&mut T` | 移动 | 可变引用不实现 `Copy` |

把值传进函数也会移动：

```rust
fn add_suffix(mut text: String) -> String {
    text.push_str(" -- Rust");
    text
}

fn main() {
    let text = String::from("hello");
    let text = add_suffix(text);
    println!("{text}");
}
```

参数拿走所有权，返回值再把所有权交回来。调用之后原来的 `text` 已经失效，新的 `text` 接住返回值。借用的意义就在这里：函数可以使用值，所有权仍留在调用者手里。

![Rust 移动语义：所有权从 s1 转到 s2，堆缓冲区不复制](https://rusttutorial.org/zh-cn/diagrams/ownership-move.svg)

*图：移动只复制栈上的元数据，堆上的字符数据仍由同一个缓冲区保存。*

## 借用：使用但不拿走

在值前面加 `&`，得到只读引用。函数可以读取数据，所有权不转移。

```rust
fn length(text: &str) -> usize {
    text.len()
}

fn main() {
    let text = String::from("hello");
    let n = length(&text);

    println!("{n} {text}");
}
```

参数写成 `&str` 比 `&String` 更通用。`String` 可以自动解引用成 `&str`，字符串字面量也能直接传进来。

需要修改借来的值时，用 `&mut`：

```rust
fn append(text: &mut String) {
    text.push_str("!");
}

fn main() {
    let mut text = String::from("hello");
    append(&mut text);
    println!("{text}");
}
```

变量声明、函数参数和调用处都要出现 `mut` 或 `&mut`，三处缺一不可。

借用有两条规则：

- 任意多个只读引用 `&T`，或者
- 恰好一个可变引用 `&mut T`。

两种借用不能在同一段时间里重叠。编译器用这条规则排除数据竞争：有人写入时，不能有人同时读取；有人读取时，也不能有人同时写入。

```rust
fn main() {
    let mut text = String::from("hello");

    let first = &text;
    println!("{first}");

    let second = &mut text;
    second.push_str(" world");
    println!("{text}");
}
```

`first` 在 `println!` 处用完，借用到这里结束；`second` 随后才出现，两次借用没有重叠。Rust 的借用检查按实际使用位置计算，不要求等到右花括号。

把 `second` 的创建提前到 `println!("{first}")` 之前，编译器就会报 `E0502`。调整读写顺序，是解决借用冲突最常用的办法。

![Rust 借用规则：多个读者或一个写者，不能同时出现](https://rusttutorial.org/zh-cn/diagrams/borrowing-rules.svg)

*图：只读借用可以同时存在多个，可变借用只能有一个，读写不能交叉。*

借用检查全部发生在编译期。程序运行时没有引用计数检查，也没有额外的锁，性能开销来自代码本身，不来自这套规则。

## 生命周期：描述引用之间的关系

引用只在它指向的值仍然存在时有效。Rust 需要确保不会拿到指向已释放内存的引用，这类问题叫悬垂引用。

```rust
fn main() {
    let r;
    {
        let x = 5;
        r = &x;
    }
    println!("{r}");
}
```

`x` 在内部作用域结束时被丢弃，`r` 还要在外部使用，编译器会报 `E0597: borrowed value does not live long enough`。把 `x` 移到外层，引用就能覆盖 `println!` 的使用范围。

函数返回引用时，编译器有时无法判断返回值借自哪个参数，需要显式生命周期：

```rust
fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.len() >= b.len() {
        a
    } else {
        b
    }
}

fn main() {
    let s1 = String::from("hello");
    let s2 = String::from("hi");

    let result = longest(&s1, &s2);
    println!("{result}");
}
```

`'a` 不规定引用能活多久，它描述输入和输出之间的关系：返回值至少和两个参数中较短的那个活得一样久。调用处是否合法，由编译器按这个约定检查。

![Rust 生命周期：返回引用不能比它借用的数据活得更久](https://rusttutorial.org/zh-cn/diagrams/lifetime-outlive.svg)

*图：生命周期注解把输入和输出关联起来，编译器据此排除悬垂引用。*

结构体保存引用时也要标注生命周期：

```rust
struct Excerpt<'a> {
    text: &'a str,
}

fn main() {
    let book = String::from("Call me Ishmael. Some years ago...");
    let excerpt = Excerpt {
        text: &book[..15],
    };

    println!("{}", excerpt.text);
    println!("{}", book.len());
}
```

`Excerpt` 不能比 `book` 活得更久。把 `book` 放进内部作用域、在作用域外使用 `excerpt`，编译器会拒绝。结构体需要独立于来源数据时，把字段改成拥有所有权的 `String`，生命周期参数就消失了。

大量代码不需要手写生命周期，编译器会按省略规则推断：

| 场景 | 是否通常需要标注 |
| --- | --- |
| 一个引用参数，返回引用 | 不需要，输出沿用输入 |
| 方法带 `&self`，返回引用 | 不需要，输出沿用 `self` |
| 多个引用参数，返回引用 | 需要，编译器无法判断来源 |
| 结构体或枚举保存引用 | 需要，类型上要写生命周期 |
| 返回引用且指向函数内部的新值 | 无法通过标注修复，改返回拥有所有权的值 |

`'static` 表示引用在整个程序运行期间有效，字符串字面量就是 `'static`。编译器建议 `'static` 时，先确认数据真的能活这么久；多数情况下，这个建议指向的是悬垂引用或生命周期不匹配，直接加上 `'static` 只会把错误推到别处。

## 包、crate 和模块

内存部分处理值的生命周期，包管理处理代码的组织和依赖。Cargo 把这两件事接在项目层面。

三个名词先分清：

| 名词 | 边界 | 入口 |
| --- | --- | --- |
| package | 一个带 `Cargo.toml` 的 Cargo 项目 | 目录根部 |
| crate | 一次编译的单位 | `src/main.rs` 或 `src/lib.rs` |
| module | crate 内部的命名空间 | `mod` 声明 |

一个 package 至少包含一个 crate，最多包含一个库 crate，可以包含多个二进制 crate。`src/main.rs` 默认是二进制 crate 的根，`src/lib.rs` 是库 crate 的根。`src/bin/` 下的每个文件都会编译成独立的二进制。

模块负责把代码分组，控制可见性，避免所有东西堆在 crate 根。

## 创建和运行 Cargo 项目

```bash
cargo new hello_cargo
cd hello_cargo
cargo run
cargo check
cargo build --release
```

`cargo new` 生成 `Cargo.toml` 和 `src/main.rs`。`cargo run` 编译并运行调试构建；`cargo check` 只做类型检查，速度比完整构建快；`cargo build --release` 开启优化，产物放在 `target/release`。

典型结构如下：

```text
hello_cargo/
├── Cargo.toml
├── Cargo.lock
├── src/
│   ├── main.rs
│   ├── lib.rs
│   └── bin/
│       └── worker.rs
├── tests/
│   └── integration.rs
├── examples/
│   └── demo.rs
└── target/
```

`target/` 存放构建产物，应当写进 `.gitignore`。`Cargo.lock` 记录依赖的精确版本；二进制项目通常提交它，库项目一般不入库，让下游按自己的依赖图解析。

`src/lib.rs` 和 `src/main.rs` 可以同时存在。这样 package 既有可复用的库，也有直接运行的二进制；`src/main.rs` 可以通过 package 名引用同一个 package 的库 crate。

## Cargo.toml 与依赖

`Cargo.toml` 是清单文件，使用 TOML 格式：

```toml
[package]
name = "hello_cargo"
version = "0.1.0"
edition = "2024"

[dependencies]
regex = "1"
serde = { version = "1", features = ["derive"] }
```

`name` 是 package 名，`version` 遵循语义化版本，`edition` 决定使用的 Rust 版本特性。`[dependencies]` 下的每一项都是一个依赖。

版本号的写法有明确范围：

| 写法 | 允许范围 | 说明 |
| --- | --- | --- |
| `"1"` | `>=1.0.0, <2.0.0` | 默认使用 caret 语义 |
| `"1.2.3"` | `>=1.2.3, <2.0.0` | 允许兼容更新 |
| `"0.2.3"` | `>=0.2.3, <0.3.0` | 0.x 的次版本视为不兼容 |
| `"=1.2.3"` | 只允许 `1.2.3` | 精确锁定 |
| `"~1.2.3"` | `>=1.2.3, <1.3.0` | 只允许补丁更新 |
| `">=1.2, <1.5"` | 指定区间 | 多个条件用逗号分隔 |

不带 `^` 的 `"1.2.3"` 等价于 `"^1.2.3"`。0.x 版本要特别小心：`0.2` 到 `0.3` 可能包含破坏性改动，所以 `"0.2.3"` 不会自动升到 `0.3.0`。

用命令行添加依赖更省事：

```bash
cargo add regex
cargo add serde --features derive
cargo add tokio --features full
```

`cargo add` 会写入 `Cargo.toml` 并选择当前可用的兼容版本。它不会替你审查依赖质量，依赖的体积、许可证和维护状态仍然要自己看。

`Cargo.lock` 记录这次解析出的精确版本。`cargo update` 在 `Cargo.toml` 允许的范围内升级，并更新 lock 文件。需要固定到某个版本时，可以指定包：

```bash
cargo update -p regex --precise 1.11.1
```

`cargo tree` 查看依赖树，`cargo tree -d` 只显示重复依赖。依赖突然变多时，这两个命令比盯着 `Cargo.toml` 有效。

### feature 是加法

```toml
[dependencies]
serde = { version = "1", default-features = false, features = ["derive"] }
```

`default-features = false` 关闭默认特性，`features` 打开需要的部分。Cargo 的 feature 会沿着依赖图合并：不同的包打开同一个 feature，最终只启用一次。设计库时让 feature 保持可叠加，避免两个 feature 互斥。

## 模块、路径和可见性

一个最小的库结构：

```rust
// src/lib.rs
pub mod text;
pub use text::slugify;
```

```rust
// src/text.rs
pub fn slugify(input: &str) -> String {
    input.trim().to_lowercase().replace(' ', "-")
}
```

```rust
// src/main.rs
use hello_cargo::slugify;

fn main() {
    println!("{}", slugify("Hello Cargo"));
}
```

`pub mod text;` 把 `src/text.rs` 声明为公开模块，`pub use` 把 `slugify` 重导出到 crate 根，外部可以直接 `use hello_cargo::slugify`。`use` 只创建当前作用域的短路径，不会自动把名字暴露给外部；需要暴露时用 `pub use`。

可见性可以收窄：

| 写法 | 可见范围 |
| --- | --- |
| `pub` | 任何能访问该 crate 的代码 |
| `pub(crate)` | 当前 package |
| `pub(super)` | 父模块 |
| `pub(self)` | 当前模块 |
| `pub(in crate::api)` | 指定祖先模块 |

模块文件的位置要和模块树对应。`src/lib.rs` 里的 `mod text;` 找 `src/text.rs` 或 `src/text/mod.rs`；`src/text.rs` 里的 `mod parser;` 找 `src/text/parser.rs`。`mod` 的作用是声明模块，编译器只会把声明过的文件编进 crate。

## Workspace：多个 package 一起管

项目变大后，库、命令行工具和共享类型可以拆成多个 package，用一个 workspace 统一管理：

```toml
# 根目录 Cargo.toml
[workspace]
members = ["app", "store"]
resolver = "3"

[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
```

成员 package 的清单：

```toml
# app/Cargo.toml
[package]
name = "app"
version = "0.1.0"
edition = "2024"

[dependencies]
store = { path = "../store" }
serde = { workspace = true }
```

`members` 列出工作区成员，`workspace.dependencies` 集中管理依赖版本。成员用 `workspace = true` 继承版本和特性，避免每个 package 各写一份。

workspace 共享根目录的一份 `Cargo.lock` 和一个 `target/`。常用命令可以带上范围：

```bash
cargo check --workspace
cargo test --workspace
cargo build -p app
```

`-p` 只操作指定 package，`--workspace` 覆盖全部成员。虚拟工作区没有根 package 时，要在根清单里显式写 `resolver`，否则 Cargo 无法从 edition 推断解析器版本。

## 格式化、检查和发布

提交前跑一遍固定流程：

```bash
cargo fmt
cargo clippy --all-targets --all-features
cargo test --workspace
cargo doc --open
```

`cargo fmt` 统一格式，`cargo clippy` 检查常见写法问题，`cargo test` 跑单元测试和集成测试，`cargo doc` 生成本地文档。发布前再跑：

```bash
cargo package --list
cargo publish --dry-run
```

`cargo package --list` 看最终会打进包里的文件，`cargo publish --dry-run` 在没有真正上传的情况下走一遍发布检查。`description` 和 `license` 不填会直接阻止发布，`repository` 缺失会降低包的可信度。

## 常见坑

- 到处 `clone` 能绕开借用检查，也会把大块数据复制一遍。先考虑借用，只有需要独立副本时才克隆。
- 函数参数写成 `&String` 会限制调用者。只读字符串用 `&str`，可修改字符串用 `&mut String`。
- 返回函数内部创建的 `String` 的引用无法通过生命周期注解修复，直接返回 `String`。
- 生命周期注解只描述关系，不会延长任何值的寿命。加 `'static` 之前，先确认数据真的能活到程序结束。
- 结构体保存引用会把它和来源数据绑在一起。需要独立生命周期时，字段改成拥有所有权的类型。
- package、crate、module 是三个层级。一个 package 可以有多个二进制 crate，但最多一个库 crate。
- 二进制项目提交 `Cargo.lock`，`target/` 不入库。库项目让下游解析依赖，团队需要固定 CI 时可以提交 lock。
- `0.x` 版本的次版本升级可能不兼容，`"0.2.3"` 不会匹配 `0.3.0`。
- `cargo update` 会改 lock 文件，升级后要重新跑测试；`--precise` 能固定到指定版本。
- workspace 的 `Cargo.lock` 和 `target/` 在根目录，成员目录里不要各放一份。
- `use` 只做导入，`pub use` 才是重导出。外部看不到普通的 `use`。
- feature 应当可叠加，互斥 feature 会让依赖图里的组合变得不可预测。

## 收尾

所有权、借用和生命周期把内存安全放在编译期解决：移动保证单一释放者，借用排除读写重叠，生命周期排除悬垂引用。Cargo 把这些代码组织成 package、crate 和 workspace，用 manifest 描述依赖，用 lock 固定解析结果。

写 Rust 项目时，先把数据的所有权想清楚，再决定参数用 `&T`、`&mut T` 还是 `T`。项目结构稳定后，把共享依赖收进 workspace，把格式化、clippy 和测试放进固定流程。内存规则和包管理各自解决一层问题，合在一起才是可维护的 Rust 工程。

## 相关链接

- [Cargo 官方文档](https://doc.rust-lang.org/cargo/)
