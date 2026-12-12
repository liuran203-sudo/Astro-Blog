---
title: "构建配置、变量与基础类型"
date: 2028-01-04T10:00:00+08:00
description: "补齐 Cargo 构建 profile、计时报告和 Rust 1.90 的链接器变化，并整理变量绑定、常量、整数、字符、字符串与运算符的边界。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "Cargo", "构建", "补充"]
series: ["Rust相关补充"]
reprint: false
---

入门篇已经把变量、基础类型、运算符和字符串过了一遍，包管理篇也讲过 Cargo 项目结构。这一篇补三块内容：构建 profile 如何影响编译速度和产物，`let` 绑定还有哪些模式，整数、字符、字符串和运算符在边界上的行为。

## 构建 profile 决定什么

Cargo 内置四个 profile：`dev`、`release`、`test`、`bench`。不指定时，Cargo 根据命令自动选择。

| profile | 默认场景 | `opt-level` | `debug` | `overflow-checks` | `incremental` |
| --- | --- | --- | --- | --- | --- |
| `dev` | `cargo build`、`run`、`check` | 0 | 完整 | 开启 | 开启 |
| `release` | `cargo build --release` | 3 | 关闭 | 关闭 | 关闭 |
| `test` | `cargo test` | 继承 `dev` | 继承 | 继承 | 继承 |
| `bench` | `cargo bench` | 继承 `release` | 继承 | 继承 | 继承 |

`dev` 的 `codegen-units` 默认是 256，`release` 默认是 16。`codegen-units` 越多，代码生成越能并行，编译通常更快；数量太少会增加编译时间，换取更好的运行时优化空间。`lto` 默认关闭，打开后会增加链接时间。

profile 设置只在 workspace 根目录的 `Cargo.toml` 里生效。依赖 crate 里的 `[profile]` 会被忽略，所以项目要统一在根清单里配置。

调试信息是开发构建里很重的一块。只保留回溯需要的行号，可以明显减少代码生成和链接的工作量：

```toml
[profile.dev]
debug = "line-tables-only"

[profile.dev.package."*"]
debug = false

[profile.debugging]
inherits = "dev"
debug = true
```

普通开发用默认的 `dev`，需要完整变量信息时用 `cargo build --profile debugging`。`line-tables-only` 仍能给出文件名和行号，只是看不到局部变量的完整值。

发布构建常见的取舍是 `lto` 和 `codegen-units`：

```toml
[profile.release]
lto = "thin"
codegen-units = 1
```

`thin` LTO 比 `fat` 快，优化效果接近；`codegen-units = 1` 让优化器看到更多代码，但编译更慢。两者都在用构建时间换运行性能，不适合直接塞进日常开发配置。

CI 需要更快的发布构建时，可以单独留一个 profile：

```toml
[profile.release-fast]
inherits = "release"
lto = false
codegen-units = 16
```

然后用 `cargo build --profile release-fast` 构建。产物目录是 `target/release-fast`，不会覆盖正常的 `release` 产物。

修改 profile 会改变构建指纹，第一次切换通常要重新编译。比较优化效果时，先做一次冷构建，再做一次增量构建，分开看结果。

## 用 --timings 找构建瓶颈

构建慢时先测量，不要凭感觉把所有优化开关都打开。Cargo 的 `--timings` 会生成一份 HTML 报告：

```bash
cargo build --timings
```

报告写在 `target/cargo-timings/cargo-timing.html`，同目录还会保留带时间戳的副本。

报告里有几类信息：

- `unit` 图：每个编译单元占用的时间，以及它解锁了哪些下游单元。
- 并发图：等待 CPU、等待依赖和正在运行的单元数量，背景是 CPU 使用率。
- 明细表：每个单元的总时间、代码生成时间和启用的 feature。

先看最慢的依赖、被重复编译的版本和耗时的构建脚本。一个 crate 卡住大量下游时，优先处理它比盲目调高并行度更有效。删除未使用的依赖和 feature、拆分过大的 crate，也属于同一类优化。

`cargo check` 只做类型检查，适合改代码后的快速反馈；`cargo build --timings` 才包含代码生成和链接。两者要分开测，不能用 `cargo check` 的时间代表完整构建。

Rust 1.90 起，`x86_64-unknown-linux-gnu` 默认使用 LLD 链接器。大二进制、调试信息较多的产物和增量重建的链接阶段会更快。遇到链接器兼容问题时，可以在 `.cargo/config.toml` 里退回原来的链接器：

```toml
[target.x86_64-unknown-linux-gnu]
rustflags = ["-Clinker-features=-lld"]
```

这个默认值只针对该 Linux target，不会改变 Windows 和 macOS 的默认链接器。官方构建性能指南里还提到 Cranelift 后端和并行前端，两者都需要 nightly 和 `-Z` 参数，适合实验，不适合作为普通项目的固定配置。

## let 是模式绑定

`let` 左侧不只能是变量名。元组、数组、结构体和枚举都可以出现在模式里：

```rust
fn main() {
    let pair = (3, 7);
    let (x, y) = pair;
    let [first, second] = [10, 20];

    println!("{x} {y} {first} {second}");
}
```

普通 `let` 要求模式不可反驳，也就是所有值都能匹配。`let Some(value) = ...` 单独写不行，因为 `None` 无法匹配。需要提前退出时用 `let-else`：

```rust
fn main() {
    let Some(value) = Some(3) else {
        return;
    };

    println!("{value}");
}
```

`let-else` 的 `else` 块必须发散：`return`、`break`、`continue` 或 `panic!`。它适合在函数开头拆开 `Option`、`Result`，把错误路径放在最近的位置。

`_` 表示完全忽略一个值，值会在语句结束时立刻丢弃。`_name` 仍然会绑定变量，只是告诉编译器“我知道现在不用它”，不会触发未使用变量警告。

遮蔽和 `mut` 解决的是不同问题：

```rust
fn main() {
    let value = 5;
    let value = value * 2;

    {
        let value = "inner";
        println!("{value}");
    }

    println!("{value}");
}
```

第二个 `value` 是新的绑定，类型可以从整数变成字符串。内层代码块结束后，外层 `value` 仍然有效。`mut` 修改的是同一个变量，不能改变类型；遮蔽可以换类型，也会创建新的生命周期。

## const、static 和编译期求值

`const` 必须在声明时写类型，不能加 `mut`。它的值在编译期求值，通常直接内联到使用位置，不保证有固定地址：

```rust
const LIMIT: usize = 8;
static APP_NAME: &str = "demo";

const fn square(x: i32) -> i32 {
    x * x
}

const SQUARE: i32 = square(4);

fn main() {
    let buffer = [0u8; LIMIT];
    println!("{APP_NAME} {} {}", buffer.len(), SQUARE);
}
```

`const` 可以用在数组长度、常量表达式和其他需要编译期值的位置。`const fn` 只能调用允许在常量上下文里执行的代码，堆分配、I/O 和大多数运行时操作都不行。

`static` 有固定地址，整个程序只有一个实例。共享的 `static` 必须满足 `Sync`；`static mut` 的读写需要 `unsafe`，不适合拿来当普通全局变量。需要全局可变状态时，优先考虑 `Mutex`、`OnceLock` 或把状态显式传进函数。

## 整数的边界

入门篇已经写过二进制、八进制和十六进制。这里补后缀和溢出策略：

```rust
fn main() {
    let decimal = 1_000_000u32;
    let hex = 0xFFu8;
    let octal = 0o77;
    let binary = 0b1010_1010;
    let byte = b'A';

    println!("{decimal} {hex} {octal} {binary} {byte}");
}
```

没有类型约束时，整数默认是 `i32`；集合索引和长度使用 `usize`；`b'A'` 是 `u8` 字节字面量。后缀可以明确写出类型，避免推断结果和预期不一致。

整数溢出在 debug 构建默认 panic，在 release 构建默认绕回。依赖具体数值的代码应该显式选择行为：

```rust
fn main() {
    let max = u8::MAX;

    println!("{}", max.wrapping_add(1));
    println!("{:?}", max.checked_add(1));
    println!("{}", max.saturating_add(1));

    let (value, overflowed) = max.overflowing_add(1);
    println!("{value} {overflowed}");
}
```

`wrapping_add` 绕回，`checked_add` 返回 `Option`，`saturating_add` 停在边界，`overflowing_add` 同时返回值和一个溢出标志。处理外部输入、计数器和协议字段时，这组方法的语义比依赖 release 模式更清楚。

Rust 1.90 还稳定了无符号整数的 `checked_sub_signed`、`wrapping_sub_signed`、`saturating_sub_signed` 和 `overflowing_sub_signed`。它们接受有符号的减数，减负数相当于加上对应的正数：

```rust
fn main() {
    let added = 10u8.checked_sub_signed(-5);
    let underflowed = 0u8.checked_sub_signed(1);

    println!("{added:?} {underflowed:?}");
}
```

需要跨符号做减法时，这组方法能省掉一次手写转换，也保留了溢出检查。

## char、String 和 UTF-8

`char` 是一个 Unicode 标量值，在内存里固定占 4 个字节。它不是 UTF-8 字节，也不是字符串里的一个字节：

```rust
fn main() {
    let crab = '🦀';
    let letter = 'A';

    println!("{crab} {}", crab.len_utf8());
    println!("{}", letter.to_ascii_lowercase());
    println!("{:?}", '\n');
    println!("{:?}", char::from_u32(0x1F980));
}
```

`len_utf8` 返回这个字符编码成 UTF-8 后的字节数，螃蟹是 4 个字节，`A` 是 1 个字节。`char::from_u32` 返回 `Option<char>`，因为不是每个 `u32` 都是合法的 Unicode 标量值。

`String` 在栈上保存指针、长度和容量，真正的 UTF-8 字节放在堆上。长度按字节计算，字符数和字节数经常不同：

```rust
fn main() {
    let mut text = String::with_capacity(8);
    text.push_str("你好");
    text.push('R');

    println!("len={} cap={}", text.len(), text.capacity());

    for (index, ch) in text.char_indices() {
        println!("{index}: {ch}");
    }

    let slice = text.get(0..3);
    println!("{slice:?}");
}
```

`len` 是字节数，`chars().count()` 才是字符数。`&text[0..3]` 只在 0 和 3 都是字符边界时才合法；切在 UTF-8 字符中间会 panic。`get` 返回 `Option<&str>`，越界或落在非边界位置时给 `None`。

需要遍历字节用 `bytes()`，需要遍历字符用 `chars()`，需要同时拿到字节位置用 `char_indices()`。从 `Vec<u8>` 构造字符串时，`String::from_utf8` 会校验 UTF-8；`from_utf8_lossy` 会把非法序列替换成替换字符。

## 运算符优先级与短路

`&&` 和 `||` 是短路布尔运算符，返回 `bool`，不会返回操作数本身。Rust 也没有把 `0`、空字符串当成假值的规则：

```rust
fn observe(label: &str, value: bool) -> bool {
    println!("{label}");
    value
}

fn main() {
    let left = observe("a", false) && observe("b", true);
    let right = observe("c", true) || observe("d", false);
    let both = observe("e", false) & observe("f", true);

    println!("{left} {right} {both}");
}
```

`&&` 左边为 `false` 时不会执行右边，`||` 左边为 `true` 时不会执行右边。`&` 和 `|` 对两个布尔值都求值，适合确实需要两边副作用的场景，但日常条件判断通常用 `&&` 和 `||`。

运算符优先级从高到低大致如下：

| 优先级 | 运算符 |
| --- | --- |
| 高 | 方法调用、字段访问、索引、`?` |
| | 一元 `-`、`!`、`*`、`&`、`&mut` |
| | `as` |
| | `*`、`/`、`%` |
| | `+`、`-` |
| | `<<`、`>>` |
| | `&` |
| | `^` |
| | `|` |
| | `==`、`!=`、`<`、`>`、`<=`、`>=` |
| | `&&` |
| | `||` |
| | `..`、`..=` |
| 低 | `=`、`+=`、`-=`、`*=`、`/=`、`%=` 等赋值 |

`as` 的优先级高于算术运算。`1 + 2 as f64` 会先算 `2 as f64`，`1` 再按 `f64` 推断；如果上下文不能统一类型，编译器才会报类型不匹配。范围运算符的优先级很低，`0..n + 1` 等价于 `0..(n + 1)`。拿不准时加括号，括号不会带来运行时开销。

## 检查清单

- 开发构建先保证反馈速度，发布构建再考虑 LTO、`codegen-units` 和 `strip`。
- 构建慢时用 `cargo build --timings` 找慢依赖、重复版本和关键路径。
- Rust 1.90 的 LLD 默认值只影响 `x86_64-unknown-linux-gnu`。
- `let` 支持解构和 `let-else`；`mut` 修改同一个绑定，遮蔽创建新绑定。
- `const` 在编译期求值，`static` 有固定地址；全局可变状态不要直接用 `static mut`。
- 整数溢出行为可以通过 `checked_`、`wrapping_`、`saturating_` 和 `overflowing_` 明确表达。
- `char` 是 Unicode 标量值，`String` 的长度按 UTF-8 字节计算，切片要落在字符边界上。
- `&&` 和 `||` 会短路，`&` 和 `|` 会求值两边；条件判断优先用前一组。

构建配置和语言细节看起来属于两个层面，实际都会影响同一件事：代码在开发和发布时表现是否可预测。先把 profile 和测量方法固定下来，再处理类型边界，排查问题会容易很多。

## 相关链接

- [Rust 官方文档：优化构建性能](https://doc.rust-lang.org/cargo/guide/build-performance.html)
