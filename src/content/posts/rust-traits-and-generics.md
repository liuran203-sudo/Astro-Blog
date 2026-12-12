---
title: "Rust 的特征与泛型"
date: 2026-12-21T10:00:00+08:00
description: "泛型负责复用代码，trait 负责描述行为。把它们放在一起，能写出约束清楚、静态分发、按需动态分发的 Rust 代码。"
cover: "https://img.liuranblog.top/file/post_13.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "泛型", "trait", "迭代器"]
series: ["Rust语言初步"]
reprint: false
---

前一篇把常用类型和集合过了一遍。这一篇处理另一类重复：同样的逻辑要适配多种类型，或者多个类型需要共享同一组行为。

泛型把类型留成参数，trait（特征）把行为写成约定。两者组合之后，函数可以只写一次，调用方仍然拿到具体类型；需要把不同类型放进同一个列表时，再切换到 trait 对象。

## 泛型函数：写一次，适配多种类型

先看一个没有泛型的版本。找最大值，`i32` 写一遍，`f64` 再写一遍，函数体几乎一样。

```rust
fn largest_i32(numbers: &[i32]) -> i32 {
    let mut largest = numbers[0];
    for &n in numbers {
        if n > largest {
            largest = n;
        }
    }
    largest
}

fn largest_f64(numbers: &[f64]) -> f64 {
    let mut largest = numbers[0];
    for &n in numbers {
        if n > largest {
            largest = n;
        }
    }
    largest
}

fn main() {
    let integers = [10, 25, 3, 47, 8];
    let floats = [1.5, 2.8, 0.3];
    println!("{}", largest_i32(&integers));
    println!("{}", largest_f64(&floats));
}
```

把类型换成 `T`，再把 `T` 需要的能力写进约束：

```rust
fn largest<T: PartialOrd + Copy>(numbers: &[T]) -> T {
    let mut largest = numbers[0];
    for &n in numbers {
        if n > largest {
            largest = n;
        }
    }
    largest
}

fn main() {
    let integers = [10, 25, 3, 47, 8];
    let floats = [1.5, 2.8, 0.3];
    let letters = ['r', 'u', 's', 't'];

    println!("{}", largest(&integers));
    println!("{}", largest(&floats));
    println!("{}", largest(&letters));
}
```

`<T: PartialOrd + Copy>` 表示：`T` 可以是任意类型，前提是它能比较大小，而且能按位复制。循环里的 `>` 需要 `PartialOrd`，`let mut largest = numbers[0]` 和 `&n` 的复制需要 `Copy`。

这里假设切片非空。空切片上访问 `numbers[0]` 会直接 `panic`，实际函数可以改成返回 `Option<T>`。

泛型函数在编译时会按实际用到的类型生成专门版本，这个过程叫单态化。运行时没有“泛型函数”这一层，`largest::<i32>` 和 `largest::<f64>` 都是普通的、类型确定的函数。

![Rust 泛型的单态化：一个泛型函数，每用一种类型就生成一份](https://rusttutorial.org/zh-cn/diagrams/generics-copies.svg)

*图：泛型代码只在编译期存在；每多一种具体类型，产物里就多一份专门化代码。*

单态化的代价是代码体积。类型用得越多，生成的函数副本越多。大多数业务代码感觉不到这一点；如果某个泛型函数被几十种类型调用，编译时间和二进制体积会一起上涨，这时候可以考虑 trait 对象。

## 泛型结构体和方法

结构体也能带类型参数。下面这个 `Pair<T>` 两个字段类型相同：

```rust
#[derive(Debug)]
struct Pair<T> {
    first: T,
    second: T,
}

impl<T> Pair<T> {
    fn new(first: T, second: T) -> Self {
        Self { first, second }
    }

    fn swap(self) -> Pair<T> {
        Pair {
            first: self.second,
            second: self.first,
        }
    }
}

impl Pair<f64> {
    fn average(&self) -> f64 {
        (self.first + self.second) / 2.0
    }
}

fn main() {
    let words = Pair::new("左", "右").swap();
    println!("{} {}", words.first, words.second);

    let scores = Pair::new(7.0, 9.0);
    println!("{}", scores.average());
}
```

`impl<T> Pair<T>` 给所有 `Pair<T>` 加方法，`impl Pair<f64>` 只给 `Pair<f64>` 加方法。`average` 里用了 `+` 和 `/ 2.0`，这两个操作对 `Pair<&str>` 没有意义，所以它不应该出现在通用 `impl` 里。

两个字段类型可以不同，这时用两个类型参数：

```rust
#[derive(Debug)]
struct Pair<T, U> {
    first: T,
    second: U,
}

fn main() {
    let mixed = Pair {
        first: 42,
        second: "answer",
    };
    println!("{:?}", mixed);
}
```

标准库的 `Result<T, E>` 也是这个形状：成功值是 `T`，错误值是 `E`。`Option<T>` 只有一个类型参数，表示“可能有 `T`，也可能是 `None`”。

调用泛型方法时，类型通常能从参数推断出来。推断不出来时用 turbofish 指定：

```rust
fn main() {
    let empty = Vec::<String>::new();
    let parsed = "42".parse::<u32>();
    println!("{} {:?}", empty.len(), parsed);
}
```

`Vec::<String>::new()` 和 `parse::<u32>()` 里的 `::<...>` 就是 turbofish。它看起来有点吵，作用是消除类型歧义。

## trait：把行为写成约定

`trait` 定义一组方法签名。类型实现这个 trait，就承诺提供这些行为。

```rust
trait Summary {
    fn summarize(&self) -> String;

    fn preview(&self) -> String {
        let text = self.summarize();
        let mut chars = text.chars();
        let short: String = chars.by_ref().take(20).collect();
        if chars.next().is_some() {
            format!("{short}...")
        } else {
            short
        }
    }
}

struct Article {
    title: String,
    author: String,
}

struct Comment {
    user: String,
    body: String,
}

impl Summary for Article {
    fn summarize(&self) -> String {
        format!("《{}》，作者 {}", self.title, self.author)
    }
}

impl Summary for Comment {
    fn summarize(&self) -> String {
        format!("{}：{}", self.user, self.body)
    }
}

fn main() {
    let article = Article {
        title: String::from("Rust 的特征与泛型"),
        author: String::from("liuran"),
    };
    let comment = Comment {
        user: String::from("reader"),
        body: String::from("示例很清楚"),
    };

    println!("{}", article.summarize());
    println!("{}", comment.summarize());
    println!("{}", article.preview());
}
```

`Summary` 规定了 `summarize`，`preview` 有默认实现。`Article` 和 `Comment` 只需要实现 `summarize`，就自动获得 `preview`。默认方法里可以调用同一个 trait 的其他方法，`self.summarize()` 在运行时落到具体类型的实现上。

`preview` 按字符截取，不按字节切。中文字符串按字节切片很容易切在半个字符上，`chars()` 不会出现这个问题。

trait 实现有一条孤儿规则：trait 和类型至少要有一个定义在当前 crate 里。`Display` 和 `Vec` 都属于标准库，所以不能直接写 `impl Display for Vec<String>`。解决办法是用 newtype 把外部类型包一层，后面会讲到。

Rust 没有类继承。共享行为靠 trait，数据复用靠组合。一个类型可以实现多个 trait，每个 trait 只描述一组能力。

## trait 约束与 where

函数参数可以写成 `&impl Trait`，也可以写成泛型加约束。两种写法在简单场景下等价：

```rust
trait Summary {
    fn summarize(&self) -> String;
}

fn print_summary(item: &impl Summary) {
    println!("{}", item.summarize());
}

fn print_two<T: Summary>(a: &T, b: &T) {
    println!("{}", a.summarize());
    println!("{}", b.summarize());
}
```

`print_summary` 的参数类型是“某个实现了 `Summary` 的类型”，每次调用可以是不同类型。`print_two` 要求 `a` 和 `b` 是同一个 `T`。如果两个参数允许不同类型，就写两个泛型参数，或者都用 `impl Summary`。

多个约束用 `+` 连接。约束一多，函数签名会变得很长，`where` 子句能把它们挪到后面：

```rust
use std::fmt::{Debug, Display};

fn report<T, U>(label: T, a: U, b: U) -> String
where
    T: Display,
    U: Debug + PartialOrd,
{
    let bigger = if a > b { a } else { b };
    format!("{}：较大的是 {:?}", label, bigger)
}

fn main() {
    println!("{}", report("分数", 7, 12));
    println!("{}", report(String::from("名字"), "ann", "bob"));
}
```

`where` 对编译器没有额外含义，纯粹是把约束排版得更清楚。关联类型的约束也放在这里，例如 `C::Item: Debug`。

参数位置的 `impl Trait` 是泛型的简写，返回值位置的 `impl Trait` 含义不同：函数自己选一个具体类型，调用者只知道它实现了某个 trait。

```rust
fn evens_up_to(limit: u32) -> impl Iterator<Item = u32> {
    (0..=limit).filter(|n| n % 2 == 0)
}

fn main() {
    let values: Vec<u32> = evens_up_to(10).collect();
    println!("{values:?}");
}
```

`evens_up_to` 的真实返回类型是 `Filter<RangeInclusive<u32>, 闭包类型>`，闭包类型没有名字，手写不出来。`impl Iterator<Item = u32>` 把这个长类型藏起来，调用方仍然能链式调用迭代器方法。

返回值位置的 `impl Trait` 只能代表一个具体类型。`if` 两个分支返回不同迭代器时，编译器会拒绝，这时需要 `Box<dyn Iterator<Item = u32>>`。

## 常用 trait 与 derive

标准库里的 trait 很多，日常最常碰到的是下面这些：

| trait | 作用 | 通常怎么来 |
| --- | --- | --- |
| `Debug` | `{:?}` 打印，给开发者看 | `#[derive(Debug)]` |
| `Display` | `{}` 打印，给用户看 | 手写 `impl` |
| `Clone` | 显式复制，`.clone()` | `#[derive(Clone)]` |
| `Copy` | 赋值和传参时自动复制 | 简单类型派生 |
| `PartialEq` / `Eq` | `==`、`!=` | 派生，浮点类型只有 `PartialEq` |
| `PartialOrd` / `Ord` | `<`、`>`、排序 | 派生，字段顺序决定比较顺序 |
| `Hash` | 作为 `HashMap` 键或放进 `HashSet` | 派生 |
| `Default` | `::default()` 和 `..Default::default()` | 派生或手写 |
| `From` / `Into` | 类型转换 | 实现 `From`，自动获得 `Into` |
| `Iterator` | 产生一串值 | 实现 `next` 和 `Item` |
| `IntoIterator` | 能用于 `for` 循环 | 集合类型通常都实现 |

一个常见的派生组合：

```rust
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
struct Version {
    major: u32,
    minor: u32,
    patch: u32,
}

fn main() {
    let old = Version { major: 1, minor: 2, patch: 0 };
    let new = Version { major: 1, minor: 10, patch: 3 };
    println!("{}", old < new);

    let mut versions = vec![
        Version { major: 2, minor: 0, patch: 0 },
        new,
        old,
    ];
    versions.sort();
    println!("{:?}", versions);
}
```

派生出来的 `Ord` 按字段顺序比较：先比 `major`，相等再比 `minor`，接着比 `patch`。字段顺序写错，排序规则就错了。`PartialOrd` 和 `Ord` 都要求所有字段支持比较；含 `f64` 的结构体只能派生 `PartialOrd`。

`Display` 不能派生，因为 Rust 不知道你的类型应该展示成什么样。需要给用户看的文字就手写：

```rust
use std::fmt;

struct Temperature {
    celsius: f64,
}

impl fmt::Display for Temperature {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.1}°C", self.celsius)
    }
}

fn main() {
    let t = Temperature { celsius: 21.456 };
    println!("{}", t);
}
```

实现了 `Display`，就自动获得 `ToString`，可以调用 `.to_string()`。`Debug` 和 `Display` 是两套输出：`Debug` 面向开发调试，`Display` 面向最终用户。

`Copy` 只适用于能按位复制的简单类型。含 `String`、`Vec`、`Box` 的结构体不能 `Copy`，需要复制时用 `.clone()`。`Copy` 要求同时实现 `Clone`，派生时通常写 `#[derive(Clone, Copy)]`。

## 转换：From、Into、TryFrom、FromStr、AsRef

类型转换在 Rust 里由一组 trait 负责。直接写 `as` 只适合数字之间的快速转换，而且可能悄悄截断：

```rust
fn main() {
    let count: i32 = 300;
    let squeezed = count as u8;
    let checked = u8::try_from(count);
    println!("{squeezed} {checked:?}");
}
```

`300 as u8` 得到 44，值被截断了，编译器不会提醒。`u8::try_from(300)` 返回 `Err`，调用方必须处理。

`From` 表示一定能成功的转换。实现了 `From<A> for B`，标准库会自动提供 `Into<B> for A`：

```rust
struct Celsius(f64);
struct Fahrenheit(f64);

impl From<Celsius> for Fahrenheit {
    fn from(c: Celsius) -> Self {
        Fahrenheit(c.0 * 9.0 / 5.0 + 32.0)
    }
}

fn main() {
    let boiling = Fahrenheit::from(Celsius(100.0));
    let body: Fahrenheit = Celsius(37.0).into();
    println!("{} {:.1}", boiling.0, body.0);
}
```

实现 `From` 就够了，不要手写 `Into`。`?` 运算符在返回错误时会调用 `From::from`，把底层错误转换成函数声明的错误类型。给自定义错误实现 `From<ParseIntError>`，`parse()?` 就能直接用在返回 `Result<T, AppError>` 的函数里。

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
    println!("{:?}", Percentage::try_from(85));
    println!("{:?}", Percentage::try_from(150));
}
```

`TryFrom` 的错误类型叫 `Error`，`FromStr` 的错误类型叫 `Err`，这是标准库的历史命名差异。实现 `FromStr` 之后，字符串就能用 `.parse::<T>()`：

```rust
use std::str::FromStr;

#[derive(Debug)]
struct Size {
    width: u32,
    height: u32,
}

#[derive(Debug)]
struct SizeError;

impl FromStr for Size {
    type Err = SizeError;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        let (w, h) = text.split_once('x').ok_or(SizeError)?;
        let width = w.trim().parse().map_err(|_| SizeError)?;
        let height = h.trim().parse().map_err(|_| SizeError)?;
        Ok(Size { width, height })
    }
}

fn main() {
    println!("{:?}", "30x40".parse::<Size>());
    println!("{:?}", "30 by 40".parse::<Size>());
}
```

`AsRef` 用于廉价地借用成另一种视图，不创建新值。函数参数写成 `impl AsRef<str>`，就能同时接收 `&str`、`String`、`&String`：

```rust
fn word_count(text: impl AsRef<str>) -> usize {
    text.as_ref().split_whitespace().count()
}

fn main() {
    let note = String::from("buy milk and eggs");
    println!("{}", word_count("hello rust world"));
    println!("{}", word_count(&note));
    println!("{}", word_count(note));
}
```

`std::fs::read_to_string` 的参数是 `impl AsRef<Path>`，所以字符串、`String`、`PathBuf` 都能直接传。`AsRef` 适合接收输入，不负责把值变成拥有所有权的类型。

## trait 对象与动态分发

泛型在编译时确定具体类型，每个类型生成一份代码。需要在一个 `Vec` 里混放不同类型时，泛型帮不上忙，因为 `Vec<T>` 只能装一种 `T`。

```rust
trait Shape {
    fn name(&self) -> String;
    fn area(&self) -> f64;
}

struct Circle {
    radius: f64,
}

struct Square {
    side: f64,
}

impl Shape for Circle {
    fn name(&self) -> String {
        String::from("圆形")
    }

    fn area(&self) -> f64 {
        3.14159 * self.radius * self.radius
    }
}

impl Shape for Square {
    fn name(&self) -> String {
        String::from("正方形")
    }

    fn area(&self) -> f64 {
        self.side * self.side
    }
}

fn main() {
    let shapes: Vec<Box<dyn Shape>> = vec![
        Box::new(Circle { radius: 2.0 }),
        Box::new(Square { side: 3.0 }),
        Box::new(Circle { radius: 1.0 }),
    ];

    for shape in &shapes {
        println!("{} {:.2}", shape.name(), shape.area());
    }
}
```

`dyn Shape` 表示“某个实现了 `Shape` 的类型，具体类型运行时才知道”。`Box<dyn Shape>` 把值放到堆上，`Box` 本身大小固定，所以能放进 `Vec`。只借用、不拥有时用 `&dyn Shape`。

![Rust trait 对象：数据指针加 vtable 指针](https://rusttutorial.org/zh-cn/diagrams/trait-object-vtable.svg)

*图：`Box<dyn Shape>` 保存数据指针和 vtable 指针，调用方法时顺着 vtable 找到具体实现。*

泛型和 `impl Trait` 走静态分发，编译器直接跳到具体方法；`dyn Trait` 走动态分发，运行时通过 vtable 查一次方法地址。静态分发快，代码体积大；动态分发多一次间接调用，换来一个容器装多种类型。

选择上可以先用泛型。只有遇到“一个集合里混放不同类型”或者“返回类型由运行时数据决定”时，再换 `dyn`。

trait 对象有 dyn 兼容性限制。方法返回 `Self`，或者方法自己带泛型参数，通常不能做成 trait 对象。`Clone` 就是典型例子：`clone()` 返回 `Self`，所以不能写 `Box<dyn Clone>`。把这类方法标成 `where Self: Sized`，可以把它排除在 trait 对象之外。

## 关联类型与高级 trait

trait 里可以定义关联类型。每个实现选定一个具体类型，调用方不用再写类型参数：

```rust
trait Container {
    type Item;

    fn get(&self, index: usize) -> Option<&Self::Item>;
    fn size(&self) -> usize;

    fn first(&self) -> Option<&Self::Item> {
        self.get(0)
    }
}

struct Scores {
    values: Vec<u32>,
}

impl Container for Scores {
    type Item = u32;

    fn get(&self, index: usize) -> Option<&u32> {
        self.values.get(index)
    }

    fn size(&self) -> usize {
        self.values.len()
    }
}

fn describe<C: Container>(c: &C)
where
    C::Item: std::fmt::Debug,
{
    println!("{} {:?}", c.size(), c.first());
}

fn main() {
    let scores = Scores { values: vec![90, 72, 85] };
    describe(&scores);
}
```

`Iterator` 的 `type Item` 就是关联类型。每个迭代器只产出一种元素，关联类型正好表达“每个实现只有一个答案”。如果同一个类型可以用多种方式实现某个 trait，才用泛型参数，例如 `From<T>` 可以由多种源类型实现。

trait 可以要求实现者先实现另一个 trait，这叫 supertrait：

```rust
use std::fmt;

trait Pretty: fmt::Display {
    fn pretty(&self) -> String {
        format!("*** {} ***", self)
    }
}

struct Temperature {
    celsius: f64,
}

impl fmt::Display for Temperature {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.1}°C", self.celsius)
    }
}

impl Pretty for Temperature {}

fn main() {
    let t = Temperature { celsius: 21.456 };
    println!("{}", t.pretty());
}
```

`Pretty: Display` 表示实现 `Pretty` 之前必须先实现 `Display`。默认方法里能对 `self` 使用 `{}`，靠的就是这个约束。标准库里 `Copy: Clone`、`Eq: PartialEq` 也是同样的关系。

泛型参数可以有默认值，运算符重载就用到了这个特性：

```rust
use std::ops::Add;

#[derive(Debug, Clone, Copy)]
struct Meters(f64);

#[derive(Debug, Clone, Copy)]
struct Centimeters(f64);

impl Add for Meters {
    type Output = Meters;

    fn add(self, other: Meters) -> Meters {
        Meters(self.0 + other.0)
    }
}

impl Add<Centimeters> for Meters {
    type Output = Meters;

    fn add(self, other: Centimeters) -> Meters {
        Meters(self.0 + other.0 / 100.0)
    }
}

fn main() {
    let a = Meters(2.0);
    let b = Meters(3.5);
    let c = Centimeters(50.0);
    println!("{:?} {:?}", a + b, a + c);
}
```

`Add<Rhs = Self>` 里的 `Rhs = Self` 是默认类型参数。写 `impl Add for Meters` 时，右边默认也是 `Meters`；写 `impl Add<Centimeters> for Meters` 就覆盖默认值。`type Output` 是关联类型，表示相加结果的类型。

blanket 实现可以一次覆盖很多类型：

```rust
use std::fmt::Display;

trait Shout {
    fn shout(&self) -> String;
}

impl<T: Display> Shout for T {
    fn shout(&self) -> String {
        format!("{}!", self.to_string().to_uppercase())
    }
}

fn main() {
    println!("{}", "hello".shout());
    println!("{}", 42.shout());
}
```

`impl<T: Display> Shout for T` 给所有实现了 `Display` 的类型加上 `Shout`。标准库的 `ToString` 也是这样来的：实现了 `Display`，就自动有 `.to_string()`。

孤儿规则阻止你为外部类型实现外部 trait。newtype 可以绕开：

```rust
use std::fmt;

struct Shopping(Vec<String>);

impl fmt::Display for Shopping {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}]", self.0.join(", "))
    }
}

fn main() {
    let list = Shopping(vec![
        String::from("牛奶"),
        String::from("鸡蛋"),
        String::from("面包"),
    ]);
    println!("{}", list);
}
```

`Shopping` 是本地类型，`Display` 是外部 trait，满足孤儿规则。newtype 在内存里没有额外开销，代价是内部类型的方法不会自动转发，需要的话自己补。

## 高级泛型：const 泛型与 PhantomData

普通泛型参数是类型，const 泛型参数是值。数组长度就能写成泛型参数：

```rust
fn summary<const N: usize>(prices: [u32; N]) -> String {
    let mut sum = 0;
    for price in prices {
        sum += price;
    }
    format!("{N} 件商品共 {sum} 元")
}

fn main() {
    let small = [4, 10, 2];
    let big = [3, 8, 1, 12, 6];
    println!("{}", summary(small));
    println!("{}", summary(big));
}
```

`<const N: usize>` 表示对任意 `usize` 数字 `N` 成立，Rust 从数组长度推断 `N`。编译器会为每种长度生成一份 `summary`，运行时没有额外开销。

长度成为类型的一部分时，const 泛型尤其有用：

```rust
struct Matrix<const R: usize, const C: usize> {
    cells: [[i32; C]; R],
}

impl<const R: usize, const C: usize> Matrix<R, C> {
    fn new(cells: [[i32; C]; R]) -> Self {
        Self { cells }
    }

    fn size(&self) -> String {
        format!("{R}x{C}")
    }

    fn transpose(&self) -> Matrix<C, R> {
        let mut cells = [[0; R]; C];
        for row in 0..R {
            for col in 0..C {
                cells[col][row] = self.cells[row][col];
            }
        }
        Matrix { cells }
    }
}

fn main() {
    let matrix = Matrix::new([[1, 2, 3], [4, 5, 6]]);
    let flipped = matrix.transpose();
    println!("{} {}", matrix.size(), flipped.size());
}
```

`transpose` 的返回类型是 `Matrix<C, R>`。2x3 的矩阵转置后一定是 3x2，编译器知道这个关系，写错形状就编译不过。

稳定版 const 泛型只支持整数、`bool` 和 `char` 作为参数类型，泛型参数参与类型层面的运算仍有限制。`[T; N * 2]` 这种写法在稳定版里还不行，函数体里用 `N * 2` 没问题。

`PhantomData` 用来给类型加一个不占空间的标签。用户 ID 和订单 ID 底层都是 `u32`，直接传很容易混：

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

`Id<User>` 和 `Id<Order>` 是不同类型，把 `user_id` 传给 `cancel_order` 会编译失败。`PhantomData<T>` 不存数据，`Id<User>` 的大小仍然等于一个 `u32`。

## 自定义迭代器

实现 `Iterator` 只需要两样东西：关联类型 `Item` 和 `next` 方法。

```rust
struct Countdown {
    current: u32,
}

impl Countdown {
    fn new(from: u32) -> Self {
        Self { current: from }
    }
}

impl Iterator for Countdown {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        if self.current == 0 {
            None
        } else {
            let value = self.current;
            self.current -= 1;
            Some(value)
        }
    }
}

fn main() {
    let total: u32 = Countdown::new(5).sum();
    let evens: Vec<u32> = Countdown::new(10).filter(|n| n % 2 == 0).collect();
    let labels: Vec<String> = Countdown::new(3).map(|n| format!("T-{n}")).collect();

    println!("{total} {evens:?} {labels:?}");
}
```

写完 `next`，`map`、`filter`、`take`、`sum`、`zip`、`collect` 这些适配器全部自动可用。它们都是 `Iterator` 的默认方法，底层只调用你的 `next`。

迭代器是惰性的。`map`、`filter` 只搭一条调用链，不开始计算；`collect`、`sum`、`for` 循环这些消费者开始要值，`next` 才一次一次被调用。

```rust
fn main() {
    let values = vec![1, 2, 3, 4, 5, 6];

    let result: Vec<i32> = values
        .iter()
        .filter(|n| **n % 2 == 0)
        .map(|n| n * 10)
        .collect();

    println!("{result:?}");
}
```

`filter` 的闭包拿到的是 `&&i32`，所以例子里的模式是 `**n`；`map` 拿到的是 `&i32`，`n * 10` 会自动解引用。写迭代器链时，闭包参数类型由适配器决定，编译器报错会直接告诉你需要几层解引用。

`iter()` 借用元素，`iter_mut()` 可变借用，`into_iter()` 拿走所有权。集合的 `for` 循环背后调用 `IntoIterator::into_iter`。自定义集合想支持 `for`，就为它实现 `IntoIterator`，同时给出 `Item` 和 `IntoIter`。

![Rust 迭代器链：filter 和 map 组成一条流水线](https://rusttutorial.org/zh-cn/diagrams/iterator-pipeline.svg)

*图：适配器只描述每一步做什么，消费者开始取值时数据才一个个流过整条链。*

需要倒着遍历时实现 `DoubleEndedIterator` 的 `next_back`，`rev()` 就能用。需要 `.len()` 时实现 `ExactSizeIterator`，并给出准确的 `size_hint`。这两个 trait 不常用，读标准库代码时会碰到。

## 标准库惯用法

写 Rust 时间一长，会形成一些固定写法。它们不改变语言能力，主要让函数签名更好用、调用方少写代码。

- 参数接收 `&str`、`&[T]`，不接收 `&String`、`&Vec<T>`。切片能同时接收数组、`Vec` 和切片本身。
- 需要多种字符串或路径输入时，用 `impl AsRef<str>`、`impl AsRef<Path>`。
- 函数内部需要拥有字符串时，参数写 `impl Into<String>`，调用方传 `&str` 或 `String` 都行。
- 可能没有值时返回 `Option<T>`，可能失败时返回 `Result<T, E>`，不要用哨兵值。
- 组合 `Option` 和 `Result` 时优先用 `map`、`and_then`、`ok_or`、`?`，少写嵌套 `match`。
- 需要取出 `&mut` 里的值时用 `std::mem::take`、`mem::replace`，避免不必要的 `clone`。
- 只需要借用一段文本时用 `Cow<'_, str>`，需要修改时再转成拥有所有权的 `String`。
- 给类型实现 `From`，让调用方用 `.into()`，不要为每个调用点写转换函数。

一个 `impl Into<String>` 的例子：

```rust
struct Post {
    title: String,
}

impl Post {
    fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
        }
    }
}

fn main() {
    let a = Post::new("第一篇");
    let b = Post::new(String::from("第二篇"));
    println!("{} {}", a.title, b.title);
}
```

`Post::new` 的调用方不需要关心传进来的是 `&str` 还是 `String`，函数内部统一转成 `String`。这种写法在配置、命令、文档模型里很常见。

## 组合示例：插件式文本处理

下面把 trait 对象、泛型、迭代器和 `Option` 放在一个小程序里。每条规则实现 `Rule`，处理器按顺序应用规则，任何一步返回 `None` 就丢弃这一行。

```rust
trait Rule {
    fn apply(&self, line: &str) -> Option<String>;
}

struct Trim;

impl Rule for Trim {
    fn apply(&self, line: &str) -> Option<String> {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    }
}

struct Upper;

impl Rule for Upper {
    fn apply(&self, line: &str) -> Option<String> {
        Some(line.to_uppercase())
    }
}

fn run<'a, I>(rules: &[Box<dyn Rule>], lines: I) -> Vec<String>
where
    I: IntoIterator<Item = &'a str>,
{
    lines
        .into_iter()
        .filter_map(|line| {
            let mut current = line.to_string();
            for rule in rules {
                current = rule.apply(&current)?;
            }
            Some(current)
        })
        .collect()
}

fn main() {
    let rules: Vec<Box<dyn Rule>> = vec![Box::new(Trim), Box::new(Upper)];
    let output = run(&rules, ["  hello  ", " ", "rust  "]);
    println!("{output:?}");
}
```

`run` 对输入类型泛型，只要它能 `IntoIterator` 并产出 `&str`。`rules` 用 `Box<dyn Rule>`，运行时可以换成任意规则组合。`filter_map` 把“过滤空行”和“转换字符串”合成一步，`?` 在闭包里遇到 `None` 就直接丢弃当前行。

这个结构可以继续扩展：从文件读行、加一个 `Replace` 规则、把规则列表放到配置里、用 `VecDeque` 做最近 N 条输出。trait 负责统一接口，泛型负责输入输出，迭代器负责流程。

## 常见误区

- 泛型函数被大量类型调用时，单态化会放大编译时间和二进制体积；类型数量多、逻辑又简单时，考虑 `dyn`。
- `impl Trait` 在返回值位置只能代表一个具体类型。两个分支返回不同迭代器时，用 `Box<dyn Iterator<Item = T>>`。
- trait 对象必须放在指针后面：`Box<dyn Trait>`、`&dyn Trait`、`Rc<dyn Trait>`。`Vec<dyn Trait>` 编译不过。
- 返回 `Self` 的方法和带泛型参数的方法会破坏 dyn 兼容性。确实需要时加 `where Self: Sized`，把它们排除在 trait 对象之外。
- `Copy` 不能用于含 `String`、`Vec`、`Box` 的类型；需要副本时用 `Clone`。
- 含浮点字段的结构体不能派生 `Eq` 和 `Ord`，浮点排序用 `total_cmp`。
- `#[derive(Ord)]` 按字段声明顺序比较，字段顺序会直接改变排序结果。
- 实现 `From` 会自动获得 `Into`，反过来不成立；`?` 依赖的是 `From`。
- 孤儿规则不允许为外部类型实现外部 trait，用 newtype 包一层。
- trait 方法有默认实现时，实现类型可以覆盖，也可以沿用；默认方法里调用其他方法仍然会分派到具体实现。

## 写在最后

泛型解决“同一套逻辑适配多种类型”，trait 解决“多个类型共享一组行为”。泛型加 trait 约束走静态分发，编译期确定类型，运行时没有查找成本；`dyn Trait` 走动态分发，换来一个容器装多种类型的能力。

日常写代码可以从具体类型开始，出现第二份重复逻辑时再抽泛型，出现第二组共同行为时再抽 trait。约束写到编译器不再报错就够，提前设计一套庞大的 trait 层级，通常比重复代码更难维护。

## 相关链接

- [Rust 官方文档](https://rust-lang.org/zh-CN/learn/)
