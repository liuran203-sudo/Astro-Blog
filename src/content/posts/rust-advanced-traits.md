---
title: "Trait 进阶：GAT、HRTB 与 dyn 兼容"
date: 2027-02-04T10:00:00+08:00
description: "从关联类型讲到 GAT、HRTB、trait 对象的 dyn 兼容规则，再补上 coherence、orphan rule 和 sealed trait 的库设计用法。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "trait", "GAT", "HRTB", "类型系统", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

Trait 的基础用法在初步系列已经写过。进阶项目里真正会卡住设计的，通常是三件事：关联类型能不能带生命周期，回调能不能接受任意生命周期，以及这个 trait 能不能变成 `dyn Trait`。

这三个问题分别对应 GAT、HRTB 和 dyn 兼容性。再往后，库作者还会遇到 coherence、orphan rule 和 sealed trait。

## GAT：让关联类型带上生命周期

`Iterator` 的 `Item` 是一个固定类型：

```rust
pub trait Iterator {
    type Item;
    fn next(&mut self) -> Option<Self::Item>;
}
```

这适合“每次拿出来的值不依赖迭代器本身”的场景。`Vec<i32>` 的迭代器可以返回 `i32`，也可以返回 `&i32`，因为 `&i32` 的生命周期由外层容器决定。

如果迭代器每次返回的是指向自己内部缓冲区的一段切片，`Item` 就没法写成固定类型。返回的引用生命周期绑在 `&mut self` 上，每次调用都可能不同。

GAT 允许关联类型带自己的泛型参数：

```rust
trait LendingIterator {
    type Item<'a>
    where
        Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
}
```

`Item<'a>` 表示“借用 `self` 活多久，返回的 Item 就活多久”。`where Self: 'a` 是编译器要求的约束：关联类型里可能含有指向 `Self` 的引用，`Self` 必须至少活得和 `'a` 一样长。

实现一个按空白切词的 lending iterator：

```rust
trait LendingIterator {
    type Item<'a>
    where
        Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
}

struct Words {
    data: String,
    pos: usize,
}

impl Words {
    fn new(data: &str) -> Self {
        Self {
            data: data.to_string(),
            pos: 0,
        }
    }
}

impl LendingIterator for Words {
    type Item<'a> = &'a str where Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>> {
        let bytes = self.data.as_bytes();

        while self.pos < bytes.len() && bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        if self.pos == bytes.len() {
            return None;
        }

        let start = self.pos;
        while self.pos < bytes.len() && !bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }

        Some(&self.data[start..self.pos])
    }
}

fn main() {
    let mut words = Words::new("alpha beta gamma");
    let mut out = Vec::new();

    while let Some(word) = words.next() {
        out.push(word.to_string());
    }

    assert_eq!(out, vec!["alpha", "beta", "gamma"]);
}
```

`next` 返回的 `&str` 借用 `self.data`，同时 `self.pos` 在推进。`bytes` 借用的是 `self.data`，`self.pos` 是另一个字段，借用检查器能按字段拆分，所以这段代码不需要 `unsafe`。

调用方不能把 `word` 留到下一次 `next()` 之后：

```rust
let mut words = Words::new("a b");
let first = words.next().unwrap();
let second = words.next().unwrap();
println!("{first} {second}");
```

这段会报错，因为 `first` 还借着 `words`，第二次 `next()` 需要可变借用。lending iterator 的“借出值不能跨下一次调用存活”由类型系统直接保证。

GAT 的代价是 dyn 兼容性。带泛型参数的关联类型不满足 trait object 的要求，`dyn LendingIterator` 不能直接成立。需要运行时多态时，通常按生命周期装箱，或者改成 enum 分发。

## HRTB：`for<'a>` 表示任意生命周期

HRTB 是 higher-ranked trait bound 的缩写。`for<'a> F: Fn(&'a str)` 的意思是：这个类型必须能接受任意生命周期的 `&str`，调用方给一个只活在当前函数里的字符串也能用。

看一个普通闭包无法满足的场景：

```rust
fn with_local<F>(f: F) -> String
where
    F: for<'a> Fn(&'a str) -> String,
{
    let local = String::from("local");
    f(&local)
}

fn main() {
    let out = with_local(|s| s.to_uppercase());
    assert_eq!(out, "LOCAL");
}
```

`local` 是函数内部的局部变量，`f` 必须在 `local` 的生命周期内可调用。`for<'a>` 把这件事写进了约束：不论 `'a` 具体是什么，`F` 都要能用。

返回引用的回调更需要 HRTB：

```rust
fn apply<'v, F>(value: &'v str, f: F) -> &'v str
where
    F: for<'a> Fn(&'a str) -> &'a str,
{
    f(value)
}

fn main() {
    assert_eq!(apply("rust", |s| s), "rust");
}
```

`apply` 的返回值生命周期来自 `value`。`f` 不能返回一个只属于某次调用的临时引用，它必须把输入的生命周期原样传出来。`for<'a> Fn(&'a str) -> &'a str` 就是在表达这个契约。

省略写法里，`Fn(&str) -> &str` 通常也会被理解为 HRTB，但返回引用时写清楚 `for<'a>` 更不容易产生歧义。

## dyn 兼容：trait 对象能调用哪些方法

`dyn Trait` 把具体类型擦掉，只保留一个指向值的指针和一张 vtable。vtable 里放的是可以在不知道具体类型的情况下调用的方法。

不是所有 trait 都能做成 trait object。Rust Reference 把条件叫 dyn compatibility，旧文档里叫 object safety。核心规则：

- 方法不能有类型参数，生命周期参数可以。
- 方法不能返回 `impl Trait`，也不能是 `async fn`。
- 不能有泛型关联类型。
- 不能有 associated const。
- 方法的 receiver 必须是 `&self`、`&mut self`、`Box<Self>`、`Rc<Self>`、`Arc<Self>` 或 `Pin` 包住的这些形式。
- supertrait 也必须是 dyn 兼容的。
- `where Self: Sized` 的方法会被排除在 vtable 外，trait 本身仍然可以 dyn 兼容。

```rust
trait Draw {
    fn draw(&self) -> String;

    fn describe(&self) -> String
    where
        Self: Sized,
    {
        format!("shape: {}", self.draw())
    }
}

struct Circle;

impl Draw for Circle {
    fn draw(&self) -> String {
        "circle".to_string()
    }
}

fn main() {
    let items: Vec<Box<dyn Draw>> = vec![Box::new(Circle)];
    assert_eq!(items[0].draw(), "circle");
    assert_eq!(Circle.describe(), "shape: circle");
}
```

`describe` 带 `where Self: Sized`，只能对具体类型调用，不能通过 `dyn Draw` 调用。`draw` 是普通 `&self` 方法，可以进 vtable。

泛型方法会破坏 dyn 兼容：

```rust
trait Parser {
    fn parse<T>(&self, input: &str) -> T;
}
```

`T` 在编译期为每个类型生成不同函数，vtable 里没法放一张无限大的函数表。需要这种接口时，把泛型移到 trait 上，或者返回 boxed trait object。

`Clone` 也是典型例子。它要求 `Self: Sized`，不能直接做 `dyn Clone`。需要克隆 trait object 时，库通常会手写一个 `clone_box` 方法：

```rust
trait CloneBox {
    fn clone_box(&self) -> Box<dyn CloneBox>;
}

impl<T> CloneBox for T
where
    T: Clone + 'static,
{
    fn clone_box(&self) -> Box<dyn CloneBox> {
        Box::new(self.clone())
    }
}
```

`clone_box` 返回 `Box<dyn CloneBox>`，vtable 里只放这个具体签名，不需要把 `Clone` 本身变成 trait object。

## coherence 与 orphan rule

Rust 的 trait 实现必须满足 coherence：同一个类型对同一个 trait 只能有一份实现，不能出现两个互相冲突的 impl。

orphan rule 进一步限制实现的位置：

- 本地 trait 可以为任意类型实现，包括 `String`、`Vec<T>` 这样的外部类型。
- 外部 trait 可以为本地类型实现，包括自己定义的结构体和枚举。
- 外部 trait 不能为外部类型实现，比如不能在当前 crate 里写 `impl Display for String`。

给外部类型加行为时，用 newtype 包一层：

```rust
use std::fmt;

struct Meters(f64);

impl fmt::Display for Meters {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.1}m", self.0)
    }
}

fn main() {
    assert_eq!(Meters(1.5).to_string(), "1.5m");
}
```

`Display` 是外部 trait，`Meters` 是本地类型，实现合法。想给 `String` 实现自己的 trait，则反过来：

```rust
trait Tag {
    fn tag(&self) -> &'static str;
}

impl Tag for String {
    fn tag(&self) -> &'static str {
        "string"
    }
}

fn main() {
    assert_eq!("hello".to_string().tag(), "string");
}
```

`Tag` 是本地 trait，`String` 是外部类型，也合法。

泛型 blanket impl 会占用一大片实现空间：

```rust
trait Describe {
    fn describe(&self) -> String;
}

impl<T> Describe for T {
    fn describe(&self) -> String {
        "something".to_string()
    }
}
```

这个 impl 覆盖所有 `T`，后面再想给某个具体类型写更专门的 `Describe` 就会冲突。需要按类型定制时，用 marker trait 收窄范围，或者不要写 blanket impl。

库作者还常用 sealed trait 阻止下游实现：

```rust
mod sealed {
    pub trait Sealed {}
}

pub trait Api: sealed::Sealed {
    fn run(&self) -> &'static str;
}

pub struct Client;

impl sealed::Sealed for Client {}

impl Api for Client {
    fn run(&self) -> &'static str {
        "ok"
    }
}

fn main() {
    assert_eq!(Client.run(), "ok");
}
```

`Api` 是公开 trait，但它的 supertrait `Sealed` 在私有模块里。下游 crate 看不到 `Sealed`，也就无法为自己的类型实现 `Api`。这适合做封闭扩展点：外部可以调用方法，不能新增实现。

## 关联类型还是泛型参数

`trait Parser` 可以写成两种形状：

```rust
trait Parser {
    type Output;
    fn parse(&self, input: &str) -> Self::Output;
}
```

或者：

```rust
trait Parser<T> {
    fn parse(&self, input: &str) -> T;
}
```

关联类型适合“一个类型只有一种输出”的关系。`Iterator::Item`、`Deref::Target` 都是这种设计。实现者写一次 `type Output = i32`，调用方不需要在每个地方重复写输出类型。

泛型参数适合“同一个类型可以有多套实现”的关系。`From<T>` 允许一个类型从多种输入转换，`AsRef<T>` 允许同一类型按多种目标借用。代价是调用时可能出现类型推断歧义，trait object 也要写 `dyn Parser<i32>`。

```rust
trait Parser {
    type Output;
    fn parse(&self, input: &str) -> Self::Output;
}

struct NumberParser;

impl Parser for NumberParser {
    type Output = i32;

    fn parse(&self, input: &str) -> Self::Output {
        input.parse().unwrap()
    }
}

struct CsvParser;

impl Parser for CsvParser {
    type Output = Vec<String>;

    fn parse(&self, input: &str) -> Self::Output {
        input.split(',').map(str::to_string).collect()
    }
}

fn main() {
    assert_eq!(NumberParser.parse("42"), 42);
    assert_eq!(
        CsvParser.parse("a,b"),
        vec!["a".to_string(), "b".to_string()]
    );
}
```

`Parser` 的每个实现只能选一个 `Output`。如果同一个类型需要同时支持“解析成数字”和“解析成 CSV”，就该把输出类型放到 trait 参数上，或者拆成两个 trait。

GAT 是关联类型的生命周期版本。它仍然遵守“一个实现选一个类型族”的关系，只是这个族会随生命周期变化。

## 检查清单

- 关联类型需要借用 `self` 时，用 GAT，并写上 `where Self: 'a`。
- GAT 让 trait 失去 dyn 兼容性，需要运行时多态时改用 enum 或按生命周期装箱。
- 回调要接受任意生命周期时，用 `for<'a> Fn(&'a T)`，不要只写一个具体生命周期。
- `dyn Trait` 只能调用 vtable 里的方法，泛型方法、`async fn`、`impl Trait` 返回值都不行。
- 想在 trait object 上保留某个方法，给它加 `where Self: Sized`，它就只对具体类型开放。
- 外部 trait 不能为外部类型实现，用 newtype 绕过 orphan rule。
- blanket impl 会占住所有类型，写之前先想好以后是否还要特化。
- 不希望下游实现某个 trait 时，用私有 supertrait 做 sealed trait。
- 一个类型只有一种输出时用关联类型，需要多套实现时用泛型参数。

Trait 的进阶设计，核心是控制“谁可以实现、能实现几次、能不能在运行时擦除类型”。GAT、HRTB 和 dyn 兼容分别管住这三件事。

## 相关链接

- [Rust Reference: Traits](https://doc.rust-lang.org/reference/items/traits.html)
