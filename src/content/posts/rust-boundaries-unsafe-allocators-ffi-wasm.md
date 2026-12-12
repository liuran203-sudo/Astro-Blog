---
title: "边界与扩展：Unsafe、分配器、FFI 与 Wasm"
date: 2027-01-14T10:00:00+08:00
description: "从安全抽象的契约讲到全局分配器、C 互操作、类型驱动设计模式和 WebAssembly，把 Rust 接到系统与浏览器的边界上。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "unsafe", "FFI", "WebAssembly", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

前面已经讲过 `unsafe` 的五类操作、裸指针和最简单的 FFI。真正写库或接系统时，问题会落到更具体的地方：这个 `unsafe` 的前提由谁保证，FFI 的结构体布局和字符串所有权怎么对齐，分配器失败时怎么处理，Wasm 在边界上复制了多少数据。

这一篇把这些边界放在一起。设计模式部分处理的是同一件事的另一面：怎样用类型和 API 让调用者更难写错。

## Unsafe 的边界设计

`unsafe` 不会关闭借用检查，也不会让类型系统失效。它只是允许几类编译器无法证明安全的操作，安全责任转移到写代码的人身上。

一个可靠的 `unsafe` 抽象通常包含三部分：

1. 明确的前置条件：指针必须非空、对齐、有效，索引必须在范围内，生命周期必须覆盖使用期。
2. 内部不变量：进入 `unsafe` 块之前，所有条件已经检查过；块内不再依赖调用者的善意。
3. 失败模式：条件不满足时返回 `Option`、`Result` 或直接拒绝，不让调用者进入未定义行为。

安全函数的签名不应该带 `unsafe`，除非它确实要求调用者额外承诺。把 `unsafe` 藏在普通函数里，前提是函数自己完成了检查：

```rust
fn first_or_zero(numbers: &[i32]) -> i32 {
    if numbers.is_empty() {
        return 0;
    }

    // SAFETY: 上面的检查保证索引 0 在范围内。
    unsafe { *numbers.get_unchecked(0) }
}

fn main() {
    println!("{}", first_or_zero(&[7, 8, 9]));
    println!("{}", first_or_zero(&[]));
}
```

每个 `unsafe` 块上方写 `// SAFETY:`，说明为什么规则成立。公开的 `unsafe fn` 在文档里写 `# Safety`，把调用者需要保证的条件逐条列出来。

Miri 能检查越界、悬垂指针、未初始化读取和部分别名违规。它覆盖不了所有 FFI 和真实并发行为，但比只跑普通测试多一层保障。写底层代码时，先用安全抽象，确实需要 `unsafe` 时再把它压到最小。

## 自定义分配器

分配器只处理两件事：按 `Layout` 给出一块内存，以及把这块内存还回去。稳定 Rust 里可以直接替换全局分配器，方式是实现 `GlobalAlloc` 并加上 `#[global_allocator]`：

```rust
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};

static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);

struct Counting;

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

fn main() {
    let before = ALLOCATIONS.load(Ordering::Relaxed);
    let name = String::from("Ferris");
    let after = ALLOCATIONS.load(Ordering::Relaxed);

    println!("{name} {before} {after}");
}
```

`GlobalAlloc` 的 `alloc` 和 `dealloc` 都是 `unsafe` 方法。分配器必须返回有效、对齐、足够大的内存；`dealloc` 必须收到与分配时相同的指针和布局。分配器内部不能再触发普通分配，否则可能递归。计数用原子变量，不能用会分配内存的 `String` 或 `Vec`。

`Allocator` trait 和 `Vec::new_in`、`Box::new_in` 允许把分配器绑定到单个容器。截至本文写作时，这套 API 仍属于 nightly 的 `allocator_api`，不适合直接出现在稳定库的公共接口里。稳定代码需要按容器控制分配时，先封装成自己的类型，或者使用已经封装好的 crate。

需要处理分配失败时，用 `try_reserve` 把“内存不够”变成 `Result`；直接 `push` 失败会走分配错误处理，通常会终止程序。生产环境里自己写分配器的情况很少，`mimalloc`、`tikv-jemallocator` 这类 crate 已经提供了成熟的全局分配器，接入方式同样是 `#[global_allocator]` 加一个 `static`。

## FFI：字符串、布局和所有权

`extern "C"` 声明了 ABI，`unsafe` 表示 Rust 编译器无法验证对方的实际行为。最简单的整数调用前面已经出现过，真正容易出错的是字符串和结构体。

C 字符串以 NUL 字节结尾，不保存长度；Rust 的 `&str` 保存长度，还可以包含 `0` 字节。把 Rust 文本交给 C 时，用 `CString` 构建一个以 NUL 结尾、拥有所有权的副本：

```rust
use std::ffi::{c_char, CString};

unsafe extern "C" {
    fn strlen(s: *const c_char) -> usize;
}

fn c_len(text: &str) -> Option<usize> {
    let c_text = CString::new(text).ok()?;

    // SAFETY: c_text 以 NUL 结尾，并且在调用期间一直存活。
    Some(unsafe { strlen(c_text.as_ptr()) })
}

fn main() {
    println!("{:?}", c_len("hello"));
    println!("{:?}", c_len("你好"));
    println!("{:?}", c_len("a\0b"));
}
```

`CString::new` 遇到文本内部的 NUL 字节会返回 `Err`，因为 C 会把它当成字符串结尾。`c_len("你好")` 得到 6，不是 2：C 的 `strlen` 数的是 UTF-8 字节。

反方向拿到 C 的 `char *` 时，用 `CStr::from_ptr` 构造借用视图。C 字符串不保证是 UTF-8；`to_str()` 返回 `Result`，`to_string_lossy()` 会把非法字节替换成替换字符。指针来自 C 时，还要确认它在使用期间没有被释放。

跨语言共享结构体必须加 `#[repr(C)]`。Rust 默认可以重排字段，C 按声明顺序排列并插入填充；布局不一致时，C 会读到错误字节，而且不会报错。枚举跨边界时也要显式选择表示，常见写法是 `#[repr(C)]` 或 `#[repr(C, u8)]`。

```rust
#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}

fn main() {
    let point = Point { x: 3, y: 7 };
    println!("{}", point.x + point.y);
}
```

Rust 调 C 的函数、C 调 Rust 的函数，参数和返回值都应该使用 C 能理解的基础类型或 `#[repr(C)]` 类型。不要直接传 `String`、`Vec`、`Box<T>` 让 C 猜布局；要么传指针加长度，要么传 `CString`，并写清楚谁负责释放。

Rust 的 panic 不能穿过 C 栈帧。`extern "C"` 函数里如果可能 panic，在边界处用 `catch_unwind` 拦住，或者让 panic 直接终止进程。C 回调 Rust 时也一样：回调函数不要向外展开，错误通过返回值或输出参数传递。

构建可以被 C 链接的库时，在 `Cargo.toml` 里声明 `cdylib`：

```toml
[lib]
crate-type = ["cdylib"]
```

`cargo build --release` 会生成 `.so`、`.dylib` 或 `.dll`。C 侧需要对应的头文件，可以用 `cbindgen` 生成；Rust 侧调用现成 C 库时，可以用 `bindgen` 从 header 生成声明，再用 `cc` 在 `build.rs` 里编译 C 源码。PyO3 和 napi-rs 则把同样的边界包装成 Python 或 Node.js 扩展。

## 类型驱动的设计模式

Rust 里的设计模式更多落在类型和所有权上。Newtype 用一个小结构体区分含义相同但单位不同的值；Builder 用链式方法收集可选参数，在 `build()` 里统一验证；RAII 用 `Drop` 保证清理；枚举适合封闭状态集合。

Typestate 更进一步，把状态写进泛型参数，让错误的调用顺序直接编译失败：

```rust
use std::marker::PhantomData;

struct NoUrl;
struct HasUrl;

struct Request<State> {
    url: String,
    _state: PhantomData<State>,
}

impl Request<NoUrl> {
    fn new() -> Self {
        Self {
            url: String::new(),
            _state: PhantomData,
        }
    }

    fn url(self, url: &str) -> Request<HasUrl> {
        Request {
            url: url.to_string(),
            _state: PhantomData,
        }
    }
}

impl Request<HasUrl> {
    fn send(&self) -> String {
        format!("GET {}", self.url)
    }
}

fn main() {
    let request = Request::new().url("https://example.com");
    println!("{}", request.send());
}
```

`Request<NoUrl>` 没有 `send` 方法，只有设置 URL 之后才会变成 `Request<HasUrl>`。`PhantomData<State>` 是零大小字段，只用来标记类型，没有运行时开销。

Typestate 适合状态少、顺序固定的流程，比如建立连接、握手、认证。状态一多，类型组合会迅速膨胀；开放状态集合用枚举或 trait 对象更合适。模式的选择标准是让非法状态尽量无法表示，同时别把 API 做得比问题本身更复杂。

## WebAssembly：把 Rust 放到浏览器里

WebAssembly 是一种二进制目标，不是替代 JavaScript 的运行时。页面仍然由 JavaScript 驱动，计算密集的部分可以编译成 Wasm 交给浏览器执行。

先把 Wasm 目标和工具装上：

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
```

Wasm 模块是一个库，不是带 `main` 的程序。`Cargo.toml` 需要 `cdylib`，`wasm-bindgen` 负责生成 Rust 和 JavaScript 之间的胶水代码：

```toml
[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
wasm-bindgen = "0.2"
```

在 `src/lib.rs` 里用 `#[wasm_bindgen]` 标记要暴露的函数：

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn add(a: i32, b: i32) -> i32 {
    a + b
}

#[wasm_bindgen]
pub fn brighten(pixels: &mut [u8], amount: u8) {
    for pixel in pixels.iter_mut() {
        *pixel = pixel.saturating_add(amount);
    }
}
```

核心逻辑仍然写成普通 Rust 函数，在本地用 `cargo test` 验证：

```rust
fn brighten(pixels: &mut [u8], amount: u8) {
    for pixel in pixels.iter_mut() {
        *pixel = pixel.saturating_add(amount);
    }
}

fn main() {
    let mut pixels = [10, 100, 250];
    brighten(&mut pixels, 20);
    println!("{pixels:?}");
}
```

`250 + 20` 会停在 `255`，不会绕回小数字。颜色处理通常需要这种行为，`saturating_add` 比直接加法更合适。

构建命令：

```bash
wasm-pack build --target web
```

生成目录默认叫 `pkg/`。假设 crate 名是 `hello-wasm`，入口文件就是 `pkg/hello_wasm.js`，里面带着 `.wasm`、JavaScript 胶水代码和 TypeScript 类型声明。页面里先初始化模块，再调用函数：

```javascript
import init, { add, brighten } from "./pkg/hello_wasm.js";

await init();

const pixels = new Uint8Array([10, 100, 250]);
brighten(pixels, 20);

console.log(add(2, 3), pixels);
```

Wasm 和 JavaScript 各有自己的内存。`i32`、`u32`、`f64`、`bool` 传递很便宜；`&mut [u8]` 会在调用前后复制数据；字符串和复杂对象需要序列化或额外的胶水代码。边界调用的次数越少、每次处理的数据越多，整体开销越小。

发布时用 release 构建，让 `wasm-pack` 运行 `wasm-opt`，并在服务器上开启压缩。`opt-level = "z"`、`lto = true`、`codegen-units = 1` 可能让文件更小，也可能因为代码形态变化而变大，实际项目要测量。

Wasm 页面不能直接双击 `index.html` 打开。浏览器不会从 `file://` 加载模块，需要用本地 HTTP 服务器提供 `pkg/` 和页面。先 `await init()`，再调用导出的函数；初始化之前调用会拿到未定义的胶水对象。

## 边界检查清单

- `unsafe` 块只做编译器无法验证的最小操作，前置条件在进入之前检查完。
- 每个 `unsafe` 块写 `SAFETY` 注释，公开的 `unsafe fn` 写 `# Safety` 文档。
- 分配器的 `alloc` 和 `dealloc` 必须使用同一份 `Layout`，内部不能触发普通分配。
- `GlobalAlloc` 是稳定接口；`Allocator` 和 `Vec::new_in` 按当前版本确认稳定状态。
- FFI 字符串用 `CString` / `CStr`，结构体用 `#[repr(C)]`，所有权和释放责任写清楚。
- panic 不要穿过 C 栈帧；在 FFI 边界用 `catch_unwind` 或终止进程。
- Typestate 适合小规模、顺序固定的流程；状态多时用枚举或 trait 对象。
- Wasm 只暴露薄包装，核心逻辑保持普通 Rust，边界调用尽量粗粒度。

底层代码的难点很少在语法，更多在契约：谁保证指针有效，谁负责释放，布局是否一致，失败时能不能安全退出。把这些契约写在类型、文档和测试里，边界才真正可控。

## 相关链接

- [Rust 官方文档：The Rustonomicon](https://doc.rust-lang.org/nomicon/)
