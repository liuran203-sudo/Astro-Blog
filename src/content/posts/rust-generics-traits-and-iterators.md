---
title: "泛型、Trait 与迭代器的编译期边界"
date: 2028-01-16T10:00:00+08:00
description: "从单态化、trait 一致性、孤儿规则、dyn 兼容、impl Trait、const 泛型与 PhantomData，到 Iterator 协议、耗尽、successors 和发散函数，补上泛型与迭代器在编译期的边界。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "泛型", "trait", "迭代器", "补充"]
series: ["Rust相关补充"]
reprint: false
---

入门篇《Rust 的特征与泛型》已经讲过 `largest<T>`、`Pair<T>`、`Summary` 和 `Countdown` 的基本写法。这一篇不重复那些示例，专门看编译器在背后做的判断：泛型怎样生成代码，trait 实现为什么会被拒绝，`dyn` 到底要求什么，`impl Trait` 和泛型差在哪里，const 泛型与 `PhantomData` 的边界，以及迭代器协议如何影响性能和正确性。

这些规则单独看都不长，放在一起却很容易出现“语法没错，编译不过”或者“编译过了，语义不对”的情况。下面按泛型、trait、动态分发、转换、const 泛型、迭代器的顺序展开。

## 泛型在编译期生成具体代码

泛型函数写一次，编译器按实际使用的类型生成多份具体版本，这个过程叫单态化。运行时没有“泛型函数”这一层，`sum_all::<i32>` 和 `sum_all::<f64>` 都是类型确定的普通函数。

```rust
use std::ops::Add;

fn sum_all<T>(values: &[T]) -> T
where
    T: Copy + Default + Add<Output = T>,
{
    let mut total = T::default();

    for &value in values {
        total = total + value;
    }

    total
}

fn main() {
    let integers = [1, 2, 3, 4];
    let floats = [1.5, 2.5, 3.0];

    println!("{}", sum_all(&integers));
    println!("{}", sum_all(&floats));
}
```

`T: Copy + Default + Add<Output = T>` 把函数体需要的能力写清楚：`T::default()` 需要 `Default`，`for &value` 需要 `Copy`，`total + value` 需要 `Add`，并且结果仍然是 `T`。

约束不是越多越好。只写函数体真正用到的那几个，调用方才有更多类型可以传。反过来，约束漏了，编译器会在函数体里报 `E0277`，错误位置通常比在签名上补约束更绕。

单态化的代价是代码体积。一个泛型函数被十种类型调用，产物里就有十份实现。业务代码通常感觉不到；如果一个底层函数被大量类型组合调用，编译时间和二进制体积会一起上涨，这时候可以考虑把部分逻辑改成 `dyn Trait`，或者把不依赖类型参数的代码抽到普通函数里。

### `Sized` 与 `?Sized`

类型参数默认带 `Sized` 约束，也就是编译期大小已知。`str`、`[T]`、`dyn Trait` 的大小不固定，不能直接按值传递，但可以通过引用使用：

```rust
use std::fmt::Debug;

fn show<T: ?Sized + Debug>(value: &T) {
    println!("{value:?}");
}

fn main() {
    show("hello");
    show(&[1, 2, 3][..]);
}
```

`?Sized` 表示“不要求 `Sized`”，不是“要求不是 `Sized`”。`T = str` 和 `T = [i32]` 都能满足 `?Sized + Debug`，函数接收的是 `&T`。

标准库里大量函数使用这个形状，例如 `Box<T>` 的 `T: ?Sized`，所以 `Box<str>`、`Box<[u8]>`、`Box<dyn Trait>` 都合法。

### 泛型参数、`impl Trait` 与 turbofish

函数参数写 `impl Trait`，本质上是匿名泛型参数：

```rust
fn print_all(values: impl IntoIterator<Item = i32>) {
    for value in values {
        println!("{value}");
    }
}

fn main() {
    print_all(vec![1, 2, 3]);
    print_all([4, 5, 6]);
}
```

它和 `fn print_all<I: IntoIterator<Item = i32>>(values: I)` 几乎等价。区别在调用方能否显式指定类型参数：泛型版本可以写 `print_all::<Vec<i32>>(...)`，`impl Trait` 版本不能。把参数从泛型改成 `impl Trait`，对调用方可能是破坏性变更。

返回位置的 `impl Trait` 是另一回事，后面和 `dyn Trait` 一起看。

## Trait：契约、关联类型与一致性

trait 定义一组行为。类型实现 trait，就承诺提供这些方法。默认方法可以调用 trait 里的其他方法，也可以要求 `Self: Sized` 把自己排除在 trait 对象之外。

```rust
trait Summary {
    fn title(&self) -> String;

    fn preview(&self) -> String {
        let title = self.title();
        format!("{title}...")
    }

    fn into_string(self) -> String
    where
        Self: Sized,
    {
        self.title()
    }
}
```

`into_string` 按值接收 `self`，会移动调用方，不能作为 `dyn Summary` 的方法调用。`where Self: Sized` 把它标成“只在具体类型上可用”，trait 对象仍然可以存在，只是没有这个方法。

### 关联类型与泛型参数

trait 可以用关联类型，也可以带类型参数，两者解决的重复不一样：

```rust
trait Container {
    type Item;

    fn get(&self, index: usize) -> Option<&Self::Item>;
}

trait Convert<T> {
    fn convert(&self) -> T;
}
```

`Container` 的每个实现只能选定一个 `Item`，调用方写 `C::Item` 就能拿到具体类型。`Convert<T>` 的同一个类型可以对多个 `T` 分别实现，调用时需要写 `Convert<String>`、`Convert<u32>`。

| 写法 | 每个实现能选几个 | 典型用途 |
| --- | --- | --- |
| 关联类型 `type Item` | 一个 | 容器、迭代器、输出类型 |
| 泛型参数 `trait Convert<T>` | 多个 | 同一类型转换到多种目标类型 |

`Iterator` 用的是关联类型 `Item`，因为一个迭代器只产出一种元素。`From<T>` 用的是泛型参数，因为一个类型可以从多种来源转换。

### 超级 trait

超级 trait（supertrait）表示“实现这个 trait 之前，必须先实现另一个 trait”：

```rust
use std::fmt::{Debug, Display};

trait Pretty: Display + Debug {
    fn pretty(&self) -> String {
        format!("{self}")
    }
}

#[derive(Debug)]
struct Tag(&'static str);

impl Display for Tag {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "#{}", self.0)
    }
}

impl Pretty for Tag {}

fn main() {
    let tag = Tag("rust");
    println!("{} {:?} {}", tag.pretty(), tag, tag);
}
```

`Pretty: Display + Debug` 让 `pretty` 的默认方法可以直接对 `self` 使用 `{}` 和 `{:?}`。标准库里 `Copy: Clone`、`Eq: PartialEq`、`Ord: Eq + PartialOrd` 都是同样的关系。

超级 trait 也会影响 `dyn` 兼容性：如果父 trait 不是 dyn 兼容的，子 trait 也不能做成 trait 对象。

### 孤儿规则与一致性

trait 实现必须满足孤儿规则（orphan rule）：trait 或实现类型至少有一个定义在当前 crate。这样可以避免两个第三方 crate 给同一个外部类型实现同一个外部 trait，导致依赖一升级就冲突。

下面这个实现不合法，因为 `Display` 和 `Vec<u8>` 都来自标准库：

```rust
// error[E0117]: only traits defined in the current crate can be implemented
// for types defined outside of the crate
impl std::fmt::Display for Vec<u8> {
    fn fmt(&self, _f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        Ok(())
    }
}
```

需要给外部类型加行为时，用本地新类型包一层：

```rust
use std::fmt;

struct Bytes(Vec<u8>);

impl fmt::Display for Bytes {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} bytes", self.0.len())
    }
}

fn main() {
    println!("{}", Bytes(vec![1, 2, 3]));
}
```

`Bytes` 是本地类型，`impl Display for Bytes` 合法。调用方需要显式构造 `Bytes`，这也是 newtype 模式的代价。

一致性（coherence）还要求实现不能重叠。下面两个实现会冲突，因为 `i32` 也满足 `T: Display`：

```rust
trait Local {}

impl<T: std::fmt::Display> Local for T {}
impl Local for i32 {} // error[E0119]: conflicting implementations
```

Rust 稳定版没有 specialization，不能写“默认实现 + 特殊类型覆盖”。需要按类型分派时，用枚举、trait 对象，或者给不同类型实现不同的本地 trait。

## `dyn` 兼容与 `impl Trait`

`dyn Trait` 是 trait 对象，值的大小不固定，通常放在 `Box`、`Rc`、`Arc` 或引用后面。调用方法时通过 vtable 找到具体实现，属于动态分发。

```rust
trait Shape {
    fn area(&self) -> f64;
}

struct Circle {
    radius: f64,
}

struct Square {
    side: f64,
}

impl Shape for Circle {
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.radius * self.radius
    }
}

impl Shape for Square {
    fn area(&self) -> f64 {
        self.side * self.side
    }
}

fn total_area(shapes: &[Box<dyn Shape>]) -> f64 {
    shapes.iter().map(|shape| shape.area()).sum()
}

fn main() {
    let shapes: Vec<Box<dyn Shape>> = vec![
        Box::new(Circle { radius: 1.0 }),
        Box::new(Square { side: 2.0 }),
    ];

    println!("{:.2}", total_area(&shapes));
}
```

`Box<dyn Shape>` 的大小固定，里面保存数据指针和 vtable 指针。`Vec<Box<dyn Shape>>` 能混放不同具体类型。

### dyn 兼容的硬条件

trait 要能作为 `dyn Trait` 使用，必须满足 dyn 兼容（以前叫 object safety）。常见条件：

- 所有超级 trait 也必须 dyn 兼容；
- 不能要求 `Self: Sized`；
- 不能有关联常量；
- 关联类型必须在 `dyn Trait<Assoc = ...>` 里指定；
- 方法不能带自己的类型参数，生命周期参数可以；
- 方法不能按值返回 `Self`，也不能把 `Self` 放在参数位置（接收者除外）；
- 方法不能返回 `impl Trait`，也不能是 `async fn`；
- 不满足这些条件的方法，可以用 `where Self: Sized` 排除在 vtable 之外。

`Clone` 是典型反例：

```rust
trait Cloneable {
    fn duplicate(&self) -> Self;
}
```

`duplicate` 返回 `Self`，具体类型在运行时才知道，vtable 无法生成固定大小的返回值，所以 `dyn Cloneable` 不合法。`Clone` 本身也不能直接做 trait 对象；需要克隆 trait 对象时，通常单独写一个 `fn clone_box(&self) -> Box<dyn Trait>` 方法。

泛型方法也不能进 vtable：

```rust
trait Factory {
    fn make<T>(&self) -> T;
}
```

`T` 的每个具体类型都需要一份单态化实现，trait 对象只有一张 vtable，无法容纳无限多的类型参数。把方法改成返回关联类型，或者把泛型参数移到 trait 上，才能进入动态分发。

`Iterator` 是 dyn 兼容的，因为它的关联类型可以在 trait 对象里指定：

```rust
fn sum_numbers(values: Box<dyn Iterator<Item = u32>>) -> u32 {
    values.sum()
}
```

`dyn Iterator<Item = u32>` 只暴露 `next` 等迭代器方法，具体迭代器类型被擦除。

### `impl Trait` 的两种位置

参数位置的 `impl Trait` 是匿名泛型，返回位置的 `impl Trait` 是抽象返回类型。后者由函数选择具体类型，调用方只能使用 trait 约束里的方法。

```rust
fn evens(values: &[i32]) -> impl Iterator<Item = i32> + '_ {
    values.iter().copied().filter(|n| *n % 2 == 0)
}

fn main() {
    let numbers = [1, 2, 3, 4, 5, 6];
    let result: Vec<i32> = evens(&numbers).collect();
    println!("{result:?}");
}
```

返回位置的 `impl Trait` 不需要把迭代器的完整类型写出来，也不会堆分配。`+ '_` 表示返回值捕获了输入的生命周期；省略它，编译器会要求返回值不借用参数。

每个分支必须返回同一个具体类型：

```rust
fn label(flag: bool) -> impl std::fmt::Display {
    if flag {
        1u32
    } else {
        "one"
    }
}
```

`u32` 和 `&str` 是不同具体类型，即使都实现 `Display`，也不能用同一个 `impl Display` 返回。需要按运行时条件返回不同类型时，用 `Box<dyn Display>`：

```rust
fn label(flag: bool) -> Box<dyn std::fmt::Display> {
    if flag {
        Box::new(1u32)
    } else {
        Box::new("one")
    }
}
```

`impl Trait` 也不能直接作为结构体字段类型。字段需要固定大小，要么写具体类型，要么用泛型参数，要么用 `Box<dyn Trait>`。

| 写法 | 分发方式 | 返回类型 | 能否混放不同类型 |
| --- | --- | --- | --- |
| `fn f<T: Trait>(x: T)` | 静态 | 具体类型 | 每个类型一份代码 |
| `fn f(x: impl Trait)` | 静态 | 匿名泛型 | 每个类型一份代码 |
| `fn f() -> impl Trait` | 静态 | 一个隐藏的具体类型 | 不能按分支变化 |
| `Box<dyn Trait>` | 动态 | 固定大小 | 可以 |

## 转换、格式化与比较 trait

### `From`、`Into`、`TryFrom`、`FromStr`

`From` 表示一定成功的转换。实现 `From<A> for B` 后，标准库自动提供 `Into<B> for A`，调用方可以写 `.into()`。

```rust
#[derive(Debug)]
struct Celsius(f64);

#[derive(Debug)]
struct Fahrenheit(f64);

impl From<Celsius> for Fahrenheit {
    fn from(value: Celsius) -> Self {
        Fahrenheit(value.0 * 9.0 / 5.0 + 32.0)
    }
}

fn main() {
    let boiling = Fahrenheit::from(Celsius(100.0));
    let body: Fahrenheit = Celsius(37.0).into();
    println!("{boiling:?} {body:?}");
}
```

只实现 `From`，不要手写 `Into`。手写两份容易出现行为不一致，标准库的 blanket impl 已经覆盖了反向转换。

可能失败的转换用 `TryFrom` / `TryInto`，返回 `Result`：

```rust
#[derive(Debug)]
struct Percentage(u8);

#[derive(Debug)]
struct OutOfRange(i32);

impl TryFrom<i32> for Percentage {
    type Error = OutOfRange;

    fn try_from(value: i32) -> Result<Self, Self::Error> {
        if (0..=100).contains(&value) {
            Ok(Percentage(value as u8))
        } else {
            Err(OutOfRange(value))
        }
    }
}

fn main() {
    println!("{:?}", Percentage::try_from(80));
    println!("{:?}", Percentage::try_from(120));
}
```

`TryFrom` 的关联错误类型叫 `Error`，`FromStr` 的叫 `Err`，这是标准库的历史命名差异。实现 `FromStr` 后，字符串就能用 `.parse::<T>()`：

```rust
use std::fmt;
use std::str::FromStr;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Version {
    major: u8,
    minor: u8,
}

#[derive(Debug)]
struct ParseVersionError;

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}", self.major, self.minor)
    }
}

impl FromStr for Version {
    type Err = ParseVersionError;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        let (major, minor) = text.split_once('.').ok_or(ParseVersionError)?;

        Ok(Self {
            major: major.parse().map_err(|_| ParseVersionError)?,
            minor: minor.parse().map_err(|_| ParseVersionError)?,
        })
    }
}

fn main() {
    let version: Version = "1.21".parse().unwrap();
    println!("{version} {version:?}");
}
```

`Version` 是本地类型，`impl Display for Version` 和 `impl FromStr for Version` 都不受孤儿规则影响。`FromStr` 的错误类型只需要满足调用方的约束；如果要在 `?` 链里使用，通常还要实现 `std::error::Error`。

`AsRef` 用于廉价地借用成另一种视图，不会创建新值。函数参数写 `impl AsRef<Path>`、`impl AsRef<str>`，调用方可以传 `&str`、`String`、`PathBuf` 等类型：

```rust
fn word_count(text: impl AsRef<str>) -> usize {
    text.as_ref().split_whitespace().count()
}

fn main() {
    let note = String::from("buy milk and eggs");
    println!("{}", word_count("hello rust"));
    println!("{}", word_count(&note));
    println!("{}", word_count(note));
}
```

`AsRef` 适合接收输入，不负责把值变成拥有所有权的类型。需要拥有字符串时用 `impl Into<String>`；需要键等价查询时用 `Borrow`。

`Borrow` 和 `AsRef` 都能从一种类型借到另一种类型，目的不同。`HashMap<String, i32>` 能用 `&str` 查询，是因为 `String: Borrow<str>`，并且 `String` 和 `str` 的 `Hash`、`Eq` 结果一致。`AsRef` 没有这层键等价保证，不要拿它替代 `Borrow` 做哈希表查询。

`Deref` 也不是转换 trait。`String` 解引用到 `str`，`Box<T>` 解引用到 `T`，主要用于方法解析和智能指针。给业务类型实现 `Deref` 来“继承”父类型的方法，通常会让 API 边界变得模糊。

### `Display`、`Debug` 与派生 trait

`Debug` 面向开发者，`Display` 面向用户。`Debug` 可以派生，`Display` 必须手写：

```rust
use std::fmt;

#[derive(Debug)]
struct Money(i64);

impl fmt::Display for Money {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "¥{}.{:02}", self.0 / 100, self.0 % 100)
    }
}

fn main() {
    let price = Money(12345);
    println!("{price}");
    println!("{price:?}");
}
```

`Display` 的实现里用 `write!` 写入 `Formatter`，返回 `fmt::Result`。`Formatter` 还带有宽度、精度、对齐等格式参数，需要支持 `{:>10}` 这类写法时，用 `f.width()`、`f.pad()` 处理。

`#[derive]` 能生成一组标准 trait 的实现，但生成结果有语义约束：

| trait | 派生后的行为 | 注意 |
| --- | --- | --- |
| `Debug` | 输出字段名和值 | 不保证格式稳定 |
| `Clone` | 逐字段克隆 | 堆数据会深拷贝 |
| `Copy` | 逐位复制 | 不能和 `Drop` 共存 |
| `PartialEq` / `Eq` | 逐字段比较 | 浮点字段不能 `Eq` |
| `PartialOrd` / `Ord` | 按字段声明顺序比较 | 字段顺序会改变排序 |
| `Hash` | 逐字段写入哈希 | 必须和 `Eq` 保持一致 |
| `Default` | 逐字段取默认值 | 每个字段都要 `Default` |

派生 `Ord` 时，字段顺序就是比较顺序。`struct Version { major, minor }` 先比 `major`，相等再比 `minor`；把字段顺序换成 `minor, major`，排序规则就变了。需要其他顺序时手写 `Ord`。

`PartialEq` 和 `Eq` 的区别在浮点数：`f64` 满足 `PartialEq`，不满足 `Eq`，因为 `NaN != NaN`。包含 `f64` 的结构体只能派生 `PartialEq`、`PartialOrd`；需要全序排序时用 `total_cmp`，不要对 `partial_cmp` 直接 `unwrap`。

`Hash` 必须和 `Eq` 一致：两个值相等，哈希值也必须相等。手写 `Hash` 时只哈希参与 `Eq` 的字段，否则 `HashMap` 会出现“明明相等却查不到”的问题。

### `std::ops` 与 `std::cmp`

运算符重载通过 `std::ops` 里的 trait 完成。`Add<Rhs = Self>` 的 `Rhs` 默认是 `Self`，`Output` 是关联类型：

```rust
use std::ops::Add;

#[derive(Debug, Copy, Clone)]
struct Meters(f64);

impl Add for Meters {
    type Output = Meters;

    fn add(self, rhs: Self) -> Self::Output {
        Meters(self.0 + rhs.0)
    }
}

fn main() {
    let total = Meters(1.5) + Meters(2.0);
    println!("{total:?}");
}
```

`Index` 返回引用，`Deref` 返回目标类型的引用，两者都不应该用来做“隐式类型转换”。`Index` 的 `Output` 是关联类型，`Deref` 的 `Target` 也是关联类型，写错会让方法解析和借用检查一起变复杂。

`std::cmp` 提供 `PartialEq`、`Eq`、`PartialOrd`、`Ord` 和 `Reverse`。`BinaryHeap` 默认是最大堆，放 `Reverse<T>` 就变成最小堆。排序比较器必须满足全序；浮点数用 `total_cmp`，不要用 `partial_cmp().unwrap()` 处理可能出现的 `NaN`。

## const 泛型与 `PhantomData`

### const 泛型参数

const 泛型参数把值放进类型。数组长度是最常见的用法：

```rust
struct Buffer<const N: usize> {
    data: [u8; N],
}

impl<const N: usize> Buffer<N> {
    fn new() -> Self {
        Self { data: [0; N] }
    }

    fn len(&self) -> usize {
        N
    }
}

fn main() {
    let buffer = Buffer::<16>::new();
    println!("{}", buffer.len());
}
```

`Buffer<16>` 和 `Buffer<32>` 是不同类型，长度在编译期确定，运行时没有额外字段。稳定版 const 泛型只支持整数、`bool` 和 `char` 作为参数类型，`&str`、浮点数不能直接做 const 参数。

const 参数在类型和数组重复表达式里必须是独立路径，不能写成 `[u8; N + 1]`。函数体里可以写 `let doubled = N * 2;`，类型位置里的算术表达式仍受限制。

`const fn` 可以在编译期求值，也可以在运行时调用：

```rust
const fn clamp_u8(value: u8, min: u8, max: u8) -> u8 {
    if value < min {
        min
    } else if value > max {
        max
    } else {
        value
    }
}

const LIMIT: u8 = clamp_u8(200, 0, 100);

fn main() {
    println!("{LIMIT}");
}
```

`const fn` 里不能堆分配，不能调用普通 trait 方法，不能使用所有运行时能力。它适合做纯计算、位运算、数组长度和编译期常量；复杂逻辑放进普通函数，别为了“编译期”把代码写得难读。

### `PhantomData` 的三种常见形状

`PhantomData<T>` 是零大小类型，用来告诉编译器“这个类型逻辑上拥有 `T`”，即使结构体里没有 `T` 字段。

```rust
use std::marker::PhantomData;

struct User;
struct Order;

struct Id<T> {
    value: u32,
    _marker: PhantomData<T>,
}

impl<T> Id<T> {
    fn new(value: u32) -> Self {
        Self {
            value,
            _marker: PhantomData,
        }
    }
}

fn cancel_order(id: &Id<Order>) {
    println!("取消订单 #{}", id.value);
}

fn main() {
    let user_id: Id<User> = Id::new(7);
    let order_id: Id<Order> = Id::new(7);

    cancel_order(&order_id);
    println!("user={} bytes={}", user_id.value, std::mem::size_of::<Id<User>>());
}
```

`Id<User>` 和 `Id<Order>` 是不同类型，把 `user_id` 传给 `cancel_order` 会编译失败。`PhantomData<T>` 不占空间，`Id<User>` 的大小仍然是一个 `u32`。

`PhantomData` 的不同写法会影响方差和 drop check：

| 写法 | 表达的关系 | 方差/所有权 |
| --- | --- | --- |
| `PhantomData<T>` | 逻辑上拥有 `T` | 跟随 `T` 的方差；dropck 可能把 `T` 当作会被析构 |
| `PhantomData<fn() -> T>` | 只产出 `T`，不拥有 | 对 `T` 协变，不触发 `T` 的 drop check |
| `PhantomData<fn(T)>` | 只消费 `T`，不拥有 | 对 `T` 逆变 |
| `PhantomData<Cell<T>>` | 共享可变 | 对 `T` 不变 |

需要“类型标签”但不想让 dropck 认为拥有 `T` 时，用 `PhantomData<fn() -> T>`。需要表示“会消费 `T`”时，用 `PhantomData<fn(T)>`。需要内部可变性时，用 `PhantomData<Cell<T>>` 让方差变成不变。`PhantomData` 的 drop check 细节可能随编译器演进，写 unsafe 代码前先看标准库文档和 Nomicon。

## 迭代器：协议、耗尽与性能

`Iterator` 的核心只有两项：关联类型 `Item` 和 `next` 方法。其余 `map`、`filter`、`take`、`sum`、`collect` 都是默认方法，底层反复调用 `next`。

```rust
pub trait Iterator {
    type Item;

    fn next(&mut self) -> Option<Self::Item>;

    fn size_hint(&self) -> (usize, Option<usize>) {
        (0, None)
    }
}
```

`size_hint` 返回元素个数的下界和上界。`collect` 用它预分配空间；默认的 `(0, None)` 表示什么都不知道。实现自定义迭代器时，能给出准确范围就给出，性能会好很多。

### 自定义迭代器与 `Option::take`

下面这个迭代器只产出一次元素，用 `Option::take` 把内部值取走：

```rust
use std::iter::FusedIterator;

struct Once<T>(Option<T>);

impl<T> Iterator for Once<T> {
    type Item = T;

    fn next(&mut self) -> Option<T> {
        self.0.take()
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        let len = self.0.is_some() as usize;
        (len, Some(len))
    }
}

impl<T> ExactSizeIterator for Once<T> {}
impl<T> FusedIterator for Once<T> {}

fn main() {
    let value = Once(Some(String::from("hello")));
    let collected: Vec<String> = value.collect();
    println!("{collected:?}");
}
```

`Option::take` 把 `Some(value)` 换成 `None`，同时返回原来的值。第二次调用 `next` 时内部已经是 `None`，迭代器结束。

`FusedIterator` 是一个承诺：返回 `None` 之后，后续调用仍然返回 `None`。很多适配器依赖这个性质做优化，自己实现迭代器时如果满足，就实现这个标记 trait。

`ExactSizeIterator` 要求 `size_hint` 的上下界相等，并且 `len()` 返回准确值。`Once` 的 `size_hint` 是 `(1, Some(1))` 或 `(0, Some(0))`，所以可以直接实现。

### `successors` 与状态迭代

`std::iter::successors` 从一个初始值开始，反复调用闭包计算下一个值。闭包返回 `None` 时迭代结束：

```rust
use std::iter::successors;

fn main() {
    let powers = successors(Some(1u64), |n| (*n).checked_mul(2));
    let first: Vec<u64> = powers.take(10).collect();
    println!("{first:?}");

    let fib = successors(Some((0u64, 1u64)), |&(a, b)| {
        b.checked_add(a).map(|next| (b, next))
    })
    .map(|(a, _)| a);

    let first: Vec<u64> = fib.take(10).collect();
    println!("{first:?}");
}
```

`successors` 的闭包签名是 `FnMut(&T) -> Option<T>`。用 `checked_mul`、`checked_add` 让序列在溢出时自然结束，比手写 `loop` 加 `break` 更清楚。

`successors` 产生的迭代器是 `FusedIterator`：一旦闭包返回 `None`，后续不会再次调用闭包。

### `mem::take`、`mem::replace` 与 `Option`

迭代器状态经常需要“取走当前值，再放入下一个值”。`std::mem::take` 和 `mem::replace` 可以避免克隆：

```rust
fn main() {
    let mut pending = Some(String::from("hello"));

    let current = pending.take();
    let previous = std::mem::replace(&mut pending, Some(String::from("world")));

    println!("current={current:?} previous={previous:?} pending={pending:?}");
}
```

`mem::take` 要求类型实现 `Default`。`Option<T>` 的默认值是 `None`，所以 `pending.take()` 等价于把 `Some` 换成 `None` 并返回旧值。`mem::replace` 不要求 `Default`，可以放入任意新值。

`Option` 还提供 `as_ref`、`as_mut`、`ok_or`、`and_then` 等方法。需要把“可能没有值”转成“可能失败”时，用 `ok_or` 变成 `Result`；需要在 `Option` 链上继续计算时，用 `and_then`，不要层层嵌套 `match`。

### 切片上的迭代

切片本身不实现 `Iterator`，但 `iter()`、`windows()`、`chunks()` 都返回迭代器：

```rust
fn main() {
    let values = [1, 2, 3, 4, 5];

    for pair in values.windows(2) {
        println!("{pair:?}");
    }

    for chunk in values.chunks(2) {
        println!("{chunk:?}");
    }
}
```

`windows(2)` 产出长度为 2 的滑动窗口，`chunks(2)` 产出不重叠的分块。`windows(0)` 会 panic，长度参数要先检查。

需要同时修改切片的前后两段时，用 `split_at_mut`；需要按条件拆分时，用 `split`、`splitn`、`rsplit`。这些方法都返回借用切片，不会复制底层数据。

### 迭代器性能

迭代器是零成本抽象。`values.iter().filter(...).map(...).sum()` 通常编译成和手写循环接近的机器码，中间不会为每个适配器分配一个集合。

影响性能的常见点：

- `collect` 会分配新容器；不需要收集时直接 `for` 循环或 `sum`；
- `filter` 之后 `size_hint` 可能不准确，`collect` 可能多次扩容；
- 已知大小时用 `Vec::with_capacity`，或者让 `size_hint` 给出准确下界；
- 链式调用过多时，编译器通常能内联，但复杂闭包和动态分发会打断优化；
- `Box<dyn Iterator>` 会引入动态分发，热路径里先测量再决定是否使用。

`Iterator` 的适配器是惰性的。`map`、`filter` 只搭建流水线，`collect`、`sum`、`for` 这些消费者开始取值时，`next` 才逐个执行。

### 发散函数与 `!`

发散函数返回 `!`，表示永远不会正常返回。`panic!`、`loop {}`、`std::process::exit`、`unreachable!` 都是这种类型：

```rust
fn fail(message: &str) -> ! {
    panic!("{message}");
}

fn main() {
    let value = match "42".parse::<u32>() {
        Ok(number) => number,
        Err(_) => fail("不是数字"),
    };

    println!("{value}");
}
```

`!` 可以强制转换成任何类型，所以 `Err(_) => fail(...)` 可以直接放在需要 `u32` 的 `match` 分支里。`loop {}` 没有 `break` 时类型也是 `!`；需要“这里不可能发生”时用 `unreachable!`，但它仍然是 panic，不是编译期证明。

## 组合示例：可插拔数列

下面用 trait 对象、`successors` 和迭代器适配器做一个可插拔数列生成器：

```rust
trait Series {
    fn name(&self) -> &str;
    fn iter(&self) -> Box<dyn Iterator<Item = u64> + '_>;
}

struct Fibonacci;

impl Series for Fibonacci {
    fn name(&self) -> &str {
        "fib"
    }

    fn iter(&self) -> Box<dyn Iterator<Item = u64> + '_> {
        Box::new(
            std::iter::successors(Some((0u64, 1u64)), |&(a, b)| {
                b.checked_add(a).map(|next| (b, next))
            })
            .map(|(a, _)| a),
        )
    }
}

struct PowersOfTwo;

impl Series for PowersOfTwo {
    fn name(&self) -> &str {
        "pow2"
    }

    fn iter(&self) -> Box<dyn Iterator<Item = u64> + '_> {
        Box::new(std::iter::successors(Some(1u64), |n| (*n).checked_mul(2)))
    }
}

fn main() {
    let series: Vec<Box<dyn Series>> = vec![
        Box::new(Fibonacci),
        Box::new(PowersOfTwo),
    ];

    for item in &series {
        let values: Vec<u64> = item.iter().take(8).collect();
        println!("{}: {values:?}", item.name());
    }
}
```

`Series` 是 dyn 兼容的：`name` 只借用 `self`，`iter` 返回 `Box<dyn Iterator>`，没有泛型方法、关联常量或按值 `Self`。`Vec<Box<dyn Series>>` 混放两种生成器，调用 `iter` 时才通过 vtable 找到具体实现。

`Fibonacci` 用 `(a, b)` 作为状态，`checked_add` 在溢出时返回 `None`，`successors` 自动结束。`PowersOfTwo` 用 `checked_mul` 做同样的事。外层 `take(8)` 只取前八项，`collect` 负责把结果放进 `Vec`。

## 常见编译错误

**`E0277`：trait bound not satisfied**

泛型参数缺少函数体需要的能力。检查 `T` 上有没有 `Copy`、`Debug`、`Add`、`Hash` 等约束；不要用 `unwrap` 或 `as` 绕过类型问题。

**`E0117`：only traits defined in the current crate can be implemented for types defined outside the crate**

违反孤儿规则。给外部类型加行为时，用本地 newtype 包一层，或者把 trait 定义在本地。

**`E0038`：the trait cannot be made into an object**

trait 不是 dyn 兼容的。检查有没有泛型方法、返回 `Self` 的方法、关联常量、`Self: Sized` 超级 trait，或者未指定的关联类型。

**`E0308`：mismatched types**

`impl Trait` 的不同分支返回了不同具体类型，或者泛型函数的返回值被推断成了另一种类型。统一成一个具体类型，或者改成 `Box<dyn Trait>`。

**`E0283` / `E0282`：type annotations needed**

类型推断不出具体类型。给变量写类型标注，或者在调用处用 turbofish 指定 `::<T>`。

**`E0369`：binary operation cannot be applied**

类型没有实现对应的运算符 trait，例如 `Add`、`Sub`、`PartialOrd`。给类型实现 trait，或者改用普通方法。

**`E0599`：no method named ... found**

方法来自某个 trait，但 trait 不在作用域里。把 `Iterator`、`Read`、`Write`、`RngExt` 等 trait 引入当前模块。

## 检查清单

- [ ] 泛型约束只写函数体真正需要的能力；
- [ ] 知道单态化会为每个具体类型生成一份代码；
- [ ] 需要接收 `str`、`[T]`、`dyn Trait` 时，考虑 `?Sized`；
- [ ] trait 实现满足孤儿规则，跨 crate 时用本地 newtype；
- [ ] 没有两个会重叠的 trait 实现；
- [ ] `dyn Trait` 的方法没有泛型参数、没有按值 `Self`、没有关联常量；
- [ ] 关联类型在 `dyn Trait<Assoc = ...>` 里指定；
- [ ] `impl Trait` 返回类型的所有分支是同一个具体类型；
- [ ] `impl Trait` 参数和泛型参数的调用方差异已经确认；
- [ ] 转换优先实现 `From`、`TryFrom`、`FromStr`，不手写重复的 `Into`；
- [ ] `AsRef` 用于借用输入，`Borrow` 用于键等价查询；
- [ ] `Display` 和 `Debug` 的受众分开，派生 trait 的语义契约没有破坏；
- [ ] `Hash` 和 `Eq` 保持一致，`Ord` 和 `PartialOrd` 不矛盾；
- [ ] const 泛型参数只使用稳定支持的类型；
- [ ] const 参数在类型位置保持独立路径，复杂计算放进函数体；
- [ ] `PhantomData` 的方差和 drop check 影响已经确认；
- [ ] 自定义迭代器的 `size_hint` 尽量准确；
- [ ] 满足条件时实现 `FusedIterator`、`ExactSizeIterator`；
- [ ] 用 `mem::take`、`mem::replace` 避免不必要的克隆；
- [ ] 迭代器链没有多余的 `collect`，热路径经过测量再决定是否用 `dyn`；
- [ ] 发散函数和 `!` 用在确实不会正常返回的位置。

泛型、trait 和迭代器看起来是三个主题，实际都在回答同一个问题：编译器能在编译期确定多少信息。泛型把类型留到调用处，trait 把行为写成约束，迭代器把状态机写进 `next`。信息越早确定，运行时代价越小；需要运行时灵活性时，再用 `dyn` 和 `Box` 把类型信息擦除。

## 相关链接

- [Rust Reference：Generic parameters](https://doc.rust-lang.org/reference/items/generics.html)
