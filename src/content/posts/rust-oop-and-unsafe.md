---
title: "Rust 的面向对象与不安全"
date: 2026-12-30T10:00:00+08:00
description: "用结构体、trait 和 trait 对象实现面向对象设计，再进入 unsafe 的边界：裸指针、不安全函数、FFI、可变静态变量和 union。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "面向对象", "unsafe", "内存安全"]
series: ["Rust语言初步"]
reprint: false
---

上一篇把所有权、借用、生命周期和 Cargo 串起来。这一篇处理两个经常被放在一起问的话题：Rust 怎么做面向对象，以及 `unsafe` 到底放宽了哪些检查。

## 对象：数据和行为放在一起

面向对象最常见的定义是“对象把数据和对数据的操作放在一起”。Rust 的结构体保存字段，`impl` 块提供方法，这已经满足数据与行为的组合。

```rust
struct Cart {
    items: Vec<String>,
}

impl Cart {
    fn new() -> Self {
        Self { items: Vec::new() }
    }

    fn add(&mut self, name: &str) {
        self.items.push(String::from(name));
    }

    fn len(&self) -> usize {
        self.items.len()
    }
}

fn main() {
    let mut cart = Cart::new();
    cart.add("键盘");
    cart.add("显示器");

    println!("{} 件商品", cart.len());
}
```

`Cart` 有数据，也有操作数据的方法。Rust 不把这些类型叫对象，代码组织方式与常见的类很接近。

## 封装：字段私有，方法公开

封装要求外部代码只能通过公开 API 修改内部状态。Rust 用可见性完成这件事：结构体可以公开，字段默认私有。

```rust
pub struct AveragedCollection {
    list: Vec<i32>,
    average: f64,
}

impl AveragedCollection {
    pub fn new() -> Self {
        Self {
            list: Vec::new(),
            average: 0.0,
        }
    }

    pub fn add(&mut self, value: i32) {
        self.list.push(value);
        self.update_average();
    }

    pub fn remove(&mut self) -> Option<i32> {
        let value = self.list.pop();
        if value.is_some() {
            self.update_average();
        }
        value
    }

    pub fn average(&self) -> f64 {
        self.average
    }

    fn update_average(&mut self) {
        if self.list.is_empty() {
            self.average = 0.0;
        } else {
            let total: i32 = self.list.iter().sum();
            self.average = total as f64 / self.list.len() as f64;
        }
    }
}

fn main() {
    let mut collection = AveragedCollection::new();
    collection.add(10);
    collection.add(20);

    println!("{:.2}", collection.average());

    let _ = collection.remove();
    println!("{:.2}", collection.average());
}
```

`list` 和 `average` 是私有字段，外部只能调用 `add`、`remove` 和 `average`。`add` 与 `remove` 内部会同步更新平均值，缓存不会和列表脱节。

如果字段公开，调用者可以直接 `list.push`，`average` 就会过期。封装的价值在这里：修改内部数据结构时，只要公开方法的签名不变，调用方不用跟着改。

## 继承的替代：默认方法和组合

Rust 没有结构体继承，也没有“子类覆盖父类字段”的机制。共享行为通常放在 trait 的默认方法里：

```rust
trait Notifier {
    fn send(&self, message: &str) -> String;

    fn send_twice(&self, message: &str) -> String {
        format!("{}\n{}", self.send(message), self.send(message))
    }
}

struct Email {
    address: String,
}

impl Notifier for Email {
    fn send(&self, message: &str) -> String {
        format!("发邮件给 {}：{}", self.address, message)
    }
}

fn main() {
    let email = Email {
        address: String::from("ana@example.com"),
    };

    println!("{}", email.send_twice("构建完成"));
}
```

`send_twice` 是默认实现，任何实现 `Notifier` 的类型都能直接使用。具体类型可以覆盖它，也可以保留默认版本。这里复用的是行为，字段仍然由各自的结构体管理。

共享数据时用组合。一个 `Button` 需要样式、标签和点击处理，可以把 `Style` 作为字段放进去，也可以把点击行为交给 trait。Rust 的倾向是拆成小类型，再通过字段或 trait 约束组合，避免继承树把无关能力一起带下来。

| 面向对象概念 | Rust 里的做法 |
| --- | --- |
| 数据与行为 | 结构体字段 + `impl` 方法 |
| 封装 | 私有字段 + 公开方法 |
| 继承 | trait 默认方法、组合、泛型约束 |
| 多态 | 泛型静态分发、trait 对象动态分发 |

## 多态：泛型和 trait 对象

Rust 的多态有两条路。泛型在编译期确定具体类型，trait 对象在运行时确定具体类型。

先看 trait 对象。下面的 `Screen` 可以同时保存按钮和下拉框：

```rust
trait Draw {
    fn draw(&self) -> String;
}

struct Button {
    label: String,
}

struct SelectBox {
    options: Vec<String>,
}

impl Draw for Button {
    fn draw(&self) -> String {
        format!("按钮：{}", self.label)
    }
}

impl Draw for SelectBox {
    fn draw(&self) -> String {
        format!("下拉框：{} 个选项", self.options.len())
    }
}

struct Screen {
    components: Vec<Box<dyn Draw>>,
}

impl Screen {
    fn run(&self) {
        for component in &self.components {
            println!("{}", component.draw());
        }
    }
}

fn render(item: &dyn Draw) -> String {
    item.draw()
}

fn main() {
    let screen = Screen {
        components: vec![
            Box::new(Button {
                label: String::from("OK"),
            }),
            Box::new(SelectBox {
                options: vec![String::from("A"), String::from("B")],
            }),
        ],
    };

    screen.run();

    let button = Button {
        label: String::from("Cancel"),
    };
    println!("{}", render(&button));
}
```

`Vec<Box<dyn Draw>>` 里的元素类型可以不同，只要它们都实现了 `Draw`。`Box` 拥有值，`&dyn Draw` 只借用值。调用 `component.draw()` 时，具体执行哪个实现由运行时决定。

如果写成 `Screen<T: Draw>`，一个 `Screen` 只能装同一种 `T`。同构集合用泛型更合适，编译器会为每个具体类型生成专用代码，方法调用可以直接内联。异构集合需要 `dyn`，代价是一次虚表查找。

| 方式 | 类型确定时机 | 典型写法 | 主要代价 |
| --- | --- | --- | --- |
| 泛型 / `impl Trait` | 编译期 | `fn render<T: Draw>(item: &T)` | 单态化后代码体积变大 |
| trait 对象 | 运行期 | `fn render(item: &dyn Draw)` | 虚表查找，失去部分内联机会 |

![Rust trait 对象：数据指针加虚表指针，运行时查找方法](https://rusttutorial.org/zh-cn/diagrams/trait-object-vtable.svg)

*图：`Box<dyn Draw>` 保存数据指针和虚表指针，虚表里是对应具体类型的 `draw` 实现。*

## 对象安全

只有满足 dyn 兼容规则的 trait 才能变成 trait 对象。这套规则旧文档里也叫对象安全，最常见的两条限制是方法不能返回 `Self`，方法不能带自己的泛型参数。

`Clone` 就不能直接写成 `dyn Clone`：

```rust
pub trait Clone {
    fn clone(&self) -> Self;
}
```

`clone` 返回 `Self`，而 trait 对象已经忘记具体类型，编译器不知道要返回多大的值。需要保留 `Self` 方法时，可以给方法加 `where Self: Sized`：

```rust
trait Shape {
    fn area(&self) -> f64;

    fn duplicate(&self) -> Self
    where
        Self: Sized;
}
```

`dyn Shape` 仍然可以使用，`duplicate` 只存在于具体类型上。调用者拿到 trait 对象时，不能调用这个方法；拿到具体类型时才可以。

| trait 方法 | 能否进入虚表 |
| --- | --- |
| `fn area(&self) -> f64` | 可以 |
| `fn clone(&self) -> Self` | 不可以，返回 `Self` |
| `fn parse<T>(&self, value: T)` | 不可以，带泛型参数 |
| `fn duplicate(&self) -> Self where Self: Sized` | 不进入虚表，但 trait 仍可做对象 |

## 不安全 Rust 的边界

`unsafe` 不会关闭借用检查器，也不会让类型系统失效。它只开放五类额外操作：

| 操作 | 常见场景 |
| --- | --- |
| 解引用裸指针 | FFI、底层数据结构、借用检查器无法表达的分割 |
| 调用不安全函数或方法 | 标准库底层、操作系统接口 |
| 读写可变静态变量 | 全局状态、嵌入式寄存器 |
| 实现不安全 trait | 手写 `Send`、`Sync`，外部类型封装 |
| 访问 `union` 字段 | 与 C 的联合体交互、位级布局 |

`unsafe` 块应该尽量小，旁边写清楚它依赖的前提。标准库大量使用这种结构：内部有 `unsafe`，对外暴露安全函数。调用者不需要理解指针细节，只需要遵守公开的安全契约。

## 裸指针

引用由编译器保证有效，裸指针没有这个保证。裸指针写作 `*const T` 和 `*mut T`，可以为空、可以悬垂、可以同时存在多个可变指针。

```rust
fn main() {
    let mut value = 42;
    let pointer = &mut value as *mut i32;

    unsafe {
        *pointer += 1;
        println!("{}", *pointer);
    }

    println!("{value}");
}
```

创建裸指针可以在安全代码里完成，解引用必须放进 `unsafe` 块。编译器不会检查指针是否为空、是否对齐、是否指向已经释放的内存。

裸指针不参与自动清理，也不受借用规则约束。它能绕过借用检查器表达“这两个可变切片互不重叠”这类关系，代价是正确性由写代码的人负责。

## 不安全函数与安全抽象

不安全函数在签名前加 `unsafe`，表示调用者必须满足一些编译器无法验证的条件。文档里通常用 `# Safety` 写清楚这些条件。

```rust
/// # Safety
/// `pointer` 必须指向一个有效、已初始化的 `i32`。
unsafe fn read(pointer: *const i32) -> i32 {
    unsafe { *pointer }
}

fn main() {
    let value = 7;
    let result = unsafe { read(&value) };
    println!("{result}");
}
```

调用 `read` 的人要保证指针有效。函数体里的解引用同样放进 `unsafe` 块；Rust 2024 的 `unsafe_op_in_unsafe_fn` 默认警告，`unsafe fn` 内部也不会再隐式获得一整块 unsafe 权限。

安全抽象把不安全代码包在安全函数里。标准库的 `split_at_mut` 就是典型例子：

```rust
use std::slice;

fn split_at_mut(values: &mut [i32], mid: usize) -> (&mut [i32], &mut [i32]) {
    let len = values.len();
    assert!(mid <= len);

    let pointer = values.as_mut_ptr();

    unsafe {
        // SAFETY: mid <= len，两个区间不重叠，pointer 来自有效切片。
        (
            slice::from_raw_parts_mut(pointer, mid),
            slice::from_raw_parts_mut(pointer.add(mid), len - mid),
        )
    }
}

fn main() {
    let mut values = vec![1, 2, 3, 4, 5, 6];
    let (left, right) = split_at_mut(&mut values, 3);

    assert_eq!(left, &mut [1, 2, 3]);
    assert_eq!(right, &mut [4, 5, 6]);
}
```

`split_at_mut` 的签名是安全的，调用者不需要写 `unsafe`。安全性来自函数内部的断言和指针来源：`mid <= len` 保证两个区间都在切片内，`pointer` 来自 `values`，两个切片不重叠。

如果去掉 `assert!`，`mid > len` 时会构造越界切片，后续使用就是未定义行为。安全抽象的责任在于把所有前提检查完，再让 `unsafe` 出现在受控范围内。

## FFI：和 C 代码互相调用

Rust 通过 `extern` 调用其他语言的函数。C ABI 写作 `"C"`，extern 块里的函数默认按不安全函数处理。

```rust
unsafe extern "C" {
    fn abs(input: i32) -> i32;
}

fn main() {
    let value = unsafe { abs(-3) };
    println!("{value}");
}
```

Rust 2024 要求 `extern` 块本身标记为 `unsafe`。签名写错、ABI 不匹配、参数生命周期不一致，都可能让调用变成未定义行为。调用方在 `unsafe` 块里承担这部分责任。

反向导出 Rust 函数时，需要指定 ABI，并关闭名称修饰：

```rust
#[unsafe(no_mangle)]
pub extern "C" fn call_from_c() {
    println!("called from C");
}
```

`#[unsafe(no_mangle)]` 让符号名保持不变，C 代码才能按这个名字链接。符号名冲突会影响整个链接过程，这个属性在 Rust 2024 里也必须写成 `unsafe(...)` 形式。

## 可变静态变量

静态变量的地址固定，生命周期是 `'static`。不可变静态变量可以安全读取；`static mut` 的读写都要求 `unsafe`。

```rust
static mut COUNTER: u32 = 0;

fn main() {
    unsafe {
        COUNTER = COUNTER + 1;
        let value = COUNTER;
        println!("{value}");
    }
}
```

这段代码只适合单线程演示。两个线程同时读写 `COUNTER` 会产生数据竞争。Rust 2024 的 `static_mut_refs` 默认拒绝直接创建 `&COUNTER` 或 `&mut COUNTER`，因为引用一旦存在，就必须满足别名和可变性规则。

全局计数器可以换成原子类型：

```rust
use std::sync::atomic::{AtomicU32, Ordering};

static COUNTER: AtomicU32 = AtomicU32::new(0);

fn main() {
    COUNTER.fetch_add(3, Ordering::Relaxed);
    println!("{}", COUNTER.load(Ordering::Relaxed));
}
```

复杂状态用 `Mutex`、`RwLock` 或 `OnceLock`。全局可变状态越少，越容易证明 `unsafe` 代码的别名关系。

## 不安全 trait 与 union

`Send` 和 `Sync` 是 unsafe trait。编译器能为完全由 `Send`、`Sync` 类型组成的类型自动实现它们；包含裸指针的包装类型需要手写：

```rust
struct RawBuffer(*mut u8);

// SAFETY: RawBuffer 独占这块缓冲区，移动它不会产生并发访问。
unsafe impl Send for RawBuffer {}
```

`unsafe impl` 是在向编译器承诺类型满足 trait 的不变式。`Send` 表示值可以移动到另一个线程，`Sync` 表示多个线程可以共享引用。承诺错了，数据竞争会在运行时出现。

自定义 unsafe trait 的写法相同：

```rust
unsafe trait Trusted {}

struct Handle;

unsafe impl Trusted for Handle {}
```

`union` 的字段共享同一段存储，同一时刻只有一个字段有效。访问字段需要 `unsafe`，因为编译器无法知道当前活跃的是哪个字段。

```rust
#[repr(C)]
union IntOrFloat {
    int: u32,
    float: f32,
}

fn main() {
    let value = IntOrFloat { int: 0x3f80_0000 };

    unsafe {
        println!("{}", value.float);
    }
}
```

`0x3f80_0000` 按 IEEE 754 解释是 `1.0f32`。写入 `int` 后读取 `float` 属于类型双关，只有确认位模式有效时才成立。`union` 主要用于 C 互操作和底层布局，日常业务类型用枚举更安全。

## 检查清单

写 `unsafe` 前，把下面几项逐条确认：

| 检查项 | 需要确认的内容 |
| --- | --- |
| 指针 | 非空、对齐、指向已分配且未释放的内存 |
| 生命周期 | 引用不会超过它指向的值 |
| 别名 | 可变引用独占，读写不重叠 |
| 初始化 | 读取的值已经写入，`union` 的活跃字段正确 |
| FFI | 签名、ABI、所有权和释放责任与对方一致 |
| 线程 | 手写 `Send`、`Sync` 的不变式在所有线程成立 |
| panic | 展开路径不会留下半初始化状态或破坏不变量 |

每个 `unsafe` 块旁边写一条 `SAFETY` 注释，说明为什么这些条件成立。注释要写出推理过程，方便下一个人复查。

有条件时用 Miri 跑测试：

```bash
cargo +nightly miri test
```

Miri 能发现越界、悬垂指针、未初始化读取和部分别名违规。它覆盖不了所有 FFI 和并发行为，仍然比只跑普通测试多一层保障。

## 收尾

Rust 的面向对象落在结构体、`impl` 和 trait 上：字段私有实现封装，默认方法和组合替代继承，泛型与 trait 对象分别承担静态和动态多态。`unsafe` 则把五类底层操作集中到显式块里，借用检查器仍然工作，安全责任转移到写代码的人。

面向对象设计先问行为能不能拆成 trait，数据能不能用组合表达。需要 `unsafe` 时，把范围压到最小，用安全函数包住，写清楚指针、生命周期、别名和线程方面的前提。代码能通过编译只是起点，安全契约成立才算完成。

## 相关链接

- [Rust 官方文档](https://doc.rust-lang.org/book/)
