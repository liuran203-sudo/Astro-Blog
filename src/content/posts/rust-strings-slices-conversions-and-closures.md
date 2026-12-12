---
title: "字符串、切片、转换与闭包"
date: 2028-01-07T10:00:00+08:00
description: "补上 String 与 &str 的方法边界、切片的拆分方式、as 与 TryFrom 的区别、整数溢出的显式处理，以及函数、作用域和三类闭包 trait。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "字符串", "切片", "类型转换", "闭包"]
series: ["Rust相关补充"]
reprint: false
---

上一篇已经把 `String` 的堆布局、UTF-8 不变式和整数溢出的基本规则讲清楚。这一篇继续往下走：字符串怎么切、切片怎么拆、`as` 和 `TryFrom` 各自负责什么、函数和代码块怎样返回值，以及闭包为什么会被分成 `Fn`、`FnMut`、`FnOnce`。

这些内容散落在日常代码里，单独看都不难，放在一起却很容易混。下面按“数据怎么表示、怎么借出去、怎么转换、怎么执行”的顺序排。

## String 与 &str 的方法边界

`String` 拥有堆上的字节缓冲区，`&str` 借用一段 UTF-8 字节。两者都可以调用字符串方法，因为 `String` 通过 `Deref<Target = str>` 借出 `&str`。

```rust
let owned = String::from("hello");
let borrowed: &str = &owned;
let literal: &str = "hello";

assert_eq!(owned.len(), 5);
assert_eq!(borrowed.len(), 5);
assert_eq!(literal.len(), 5);
```

`len()` 返回字节数，不返回字符数。中文、emoji 和组合字符都会让这两个数字分叉：

```rust
let text = "你好";
assert_eq!(text.len(), 6);
assert_eq!(text.chars().count(), 2);
```

需要字符数量时用 `chars().count()`，需要按字符遍历时用 `chars()`，需要字节位置时用 `char_indices()`：

```rust
let text = "a你b";

for (index, ch) in text.char_indices() {
    println!("{index}: {ch}");
}
```

输出：

```text
0: a
1: 你
4: b
```

`String` 不能用整数下标：

```rust
let text = String::from("hello");
// let first = text[0]; // 编译错误：String 不能按整数索引
```

原因不复杂：一个“字符”可能占多个字节，整数下标无法说明取的是第几个字节还是第几个字符。需要单个字符时用 `chars().nth(n)`，需要字节时用 `as_bytes()[n]`，需要子串时用切片并检查边界。

### 切片边界

字符串切片按字节范围取：

```rust
let text = "hello";
let prefix = &text[..2];
assert_eq!(prefix, "he");
```

边界落在字符中间会 panic：

```rust
let text = "你好";
// let broken = &text[..1]; // panic: byte index 1 is not a char boundary
```

不想 panic 时用 `get`：

```rust
let text = "你好";

assert_eq!(text.get(..1), None);
assert_eq!(text.get(..3), Some("你"));
assert_eq!(text.get(3..), Some("好"));
```

`get` 返回 `Option<&str>`，边界非法就是 `None`。写解析器、截断显示文本、处理用户输入时，优先用 `get`。

需要“最多取多少个字节，但不能切断字符”时，可以向前回退到合法边界：

```rust
fn safe_prefix(input: &str, max_bytes: usize) -> &str {
    let mut end = max_bytes.min(input.len());

    while !input.is_char_boundary(end) {
        end -= 1;
    }

    &input[..end]
}

fn main() {
    assert_eq!(safe_prefix("你好世界", 4), "你");
    assert_eq!(safe_prefix("hello", 4), "hell");
    assert_eq!(safe_prefix("hello", 99), "hello");
}
```

`safe_prefix` 返回的 `&str` 借自 `input`，生命周期由编译器自动绑定。函数只有一个输入引用时，输出引用的生命周期默认跟它一致；有多个输入引用时才需要显式标注。

### 常用方法

| 方法 | 作用 | 注意点 |
| --- | --- | --- |
| `trim` | 去掉首尾空白 | 按 Unicode 空白判断 |
| `split_whitespace` | 按空白切分并跳过连续空白 | 返回 `&str` 迭代器 |
| `split_once` | 按分隔符切成两段 | 只切第一次，返回 `Option` |
| `lines` | 按 `\n` 或 `\r\n` 切分 | 不保留行尾换行符 |
| `replace` | 替换所有匹配 | 返回新的 `String` |
| `to_lowercase` | 转小写 | 可能改变字符数量 |
| `chars` | 按 Unicode 标量值遍历 | 不处理字形簇 |
| `as_bytes` | 取 UTF-8 字节 | 只读借用 |
| `char_indices` | 同时给出字节位置和字符 | 适合做词法分析 |

一个规范化的例子：

```rust
fn normalize(input: &str) -> String {
    let mut output = String::with_capacity(input.len());

    for word in input.split_whitespace() {
        if !output.is_empty() {
            output.push(' ');
        }
        output.push_str(&word.to_lowercase());
    }

    output
}

fn main() {
    assert_eq!(normalize("  Hello   RUST  "), "hello rust");
}
```

`with_capacity` 预分配缓冲区，避免反复扩容。`push_str` 追加字符串切片，`push` 追加单个字符。`to_lowercase` 返回新的 `String`，因为某些字符转小写后长度会变化，不能原地改。

字符串拼接有三种常见写法：

```rust
let left = String::from("hello");
let right = " world";

let first = format!("{left}{right}");
let second = left.clone() + right;

let mut third = left;
third.push_str(right);

assert_eq!(first, "hello world");
assert_eq!(second, "hello world");
assert_eq!(third, "hello world");
```

`+` 会移动左边的 `String`，右边必须是 `&str`。需要保留左值时用 `clone` 或 `format!`。`format!` 每次都分配新字符串，代码最清楚。

### 反转字符串

按字节反转会破坏 UTF-8：

```rust
let text = "你好";
let bytes: Vec<u8> = text.as_bytes().iter().rev().copied().collect();
assert!(String::from_utf8(bytes).is_err());
```

正确做法是按字符收集：

```rust
let text = "你好";
let reversed: String = text.chars().rev().collect();
assert_eq!(reversed, "好你");
```

`chars().rev()` 处理的是 Unicode 标量值，组合字符和 emoji 字形簇仍可能被拆开。做严肃的文本处理时，需要引入 `unicode-segmentation` 这类库，标准库只保证到标量值这一层。

## 切片：借用一段连续数据

切片是对连续内存的借用，类型写作 `&[T]` 或 `&mut [T]`。`&str` 可以看成带有 UTF-8 约束的字节切片。

```rust
let values = [10, 20, 30, 40, 50];
let middle = &values[1..4];

assert_eq!(middle, &[20, 30, 40]);
```

切片不拥有数据，原数组或 `Vec` 必须活得更久。函数参数用切片比用 `Vec<T>` 更通用：

```rust
fn sum(values: &[i32]) -> i32 {
    values.iter().sum()
}

fn main() {
    let array = [1, 2, 3];
    let vector = vec![4, 5, 6];

    assert_eq!(sum(&array), 6);
    assert_eq!(sum(&vector), 15);
}
```

`&Vec<T>` 能自动强转成 `&[T]`，`&[T; N]` 也能。参数写成 `&[T]` 后，数组、`Vec`、其他切片都能传进来。

### split_at 与 split_at_mut

`split_at` 在指定位置切成两个切片：

```rust
let values = [1, 2, 3, 4, 5];
let (left, right) = values.split_at(2);

assert_eq!(left, &[1, 2]);
assert_eq!(right, &[3, 4, 5]);
```

需要同时修改两段时用 `split_at_mut`：

```rust
let mut values = [1, 2, 3, 4];
let (left, right) = values.split_at_mut(2);

left[0] = 9;
right[0] = 8;

assert_eq!(values, [9, 2, 8, 4]);
```

`split_at_mut` 让两个可变切片指向不相交的区域，借用检查器能接受。手写两个 `&mut values[..]` 会触发 E0499。

### 遍历窗口与分块

```rust
let values = [1, 2, 3, 4, 5];

for window in values.windows(3) {
    println!("{window:?}");
}

for chunk in values.chunks(2) {
    println!("{chunk:?}");
}
```

`windows(n)` 返回长度为 `n` 的滑动窗口，最后不足 `n` 的部分不出现。`chunks(n)` 按固定大小分块，最后一块可能更短。`chunks_exact(n)` 会丢掉不足一块的尾部。

`split` 按谓词切分：

```rust
let text = "a,b,,c";
let parts: Vec<&str> = text.split(',').collect();
assert_eq!(parts, vec!["a", "b", "", "c"]);

let non_empty: Vec<&str> = text.split(',').filter(|part| !part.is_empty()).collect();
assert_eq!(non_empty, vec!["a", "b", "c"]);
```

`split` 保留空段，`split_whitespace` 会跳过连续空白。解析 CSV 这类格式时，空字段有含义，不能用 `split_whitespace` 代替。

### 返回切片

函数返回切片时，输出必须和某个输入引用建立生命周期关系：

```rust
fn first_word(input: &str) -> &str {
    input.split_whitespace().next().unwrap_or("")
}

fn main() {
    let text = String::from("hello world");
    let word = first_word(&text);
    assert_eq!(word, "hello");
}
```

这里只有一个输入引用，生命周期省略规则把输出绑定到 `input`。如果函数接收两个引用，编译器无法猜测返回哪个。下面这个签名只能返回 `left`：

```rust
fn pick<'a>(left: &'a str, _right: &str) -> &'a str {
    left
}
```

需要返回任意一个时，两个参数用同一个生命周期：

```rust
fn pick<'a>(left: &'a str, right: &'a str) -> &'a str {
    if left.len() >= right.len() { left } else { right }
}
```

生命周期标注不改变数据活多久，只描述引用之间的约束。切片一旦返回，调用方就不能在它存活期间修改原数据。

## 类型转换：as、From、TryFrom

Rust 没有隐式数值转换。整数、浮点、字符之间的转换要写清楚，不同转换的失败行为也不同。

### as：不检查的强制转换

`as` 用于数值转换、指针转换和某些枚举到整数的转换。数值转换可能截断、回绕或饱和：

```rust
fn main() {
    let big: u16 = 300;
    let small = big as u8;
    assert_eq!(small, 44);

    let negative: i8 = -1;
    assert_eq!(negative as u8, 255);

    let float = 3.99_f64;
    assert_eq!(float as i32, 3);

    let nan = f64::NAN;
    assert_eq!(nan as i32, 0);

    let huge = 1e20_f64;
    assert_eq!(huge as i32, i32::MAX);
}
```

规则可以记成：

- 整数变窄：保留低位，高位丢弃。
- 有符号变无符号：按二进制补码重新解释。
- 浮点变整数：向零截断。
- 浮点超出目标范围：饱和到边界。
- `NaN` 变整数：得到 0。

这些行为是定义好的，但业务上通常不是想要的。用户输入 `300` 要存进 `u8` 时，应该报错，不该悄悄变成 `44`。

`as` 也不能把字符串转成数字：

```rust
let text = "42";
// let value = text as i32; // 编译错误
```

字符串转数字用 `parse`。

### From 与 Into：不会失败的转换

`From` 表示一种类型可以无损转换成另一种类型：

```rust
let small: u8 = 42;
let wide: u16 = u16::from(small);

let text = String::from("hello");
let borrowed: &str = text.as_str();

assert_eq!(wide, 42);
assert_eq!(borrowed, "hello");
```

实现了 `From<A> for B` 后，标准库自动提供 `Into<B> for A`。函数参数用 `impl Into<String>` 可以同时接受 `&str` 和 `String`：

```rust
fn greet(name: impl Into<String>) -> String {
    format!("hello, {}", name.into())
}

fn main() {
    assert_eq!(greet("world"), "hello, world");
    assert_eq!(greet(String::from("rust")), "hello, rust");
}
```

`Into` 适合确定不会失败的场景。可能失败的窄化转换不要硬套 `From`。

### TryFrom 与 TryInto：可能失败的转换

`TryFrom` 返回 `Result`：

```rust
use std::convert::TryFrom;

fn narrow(value: u16) -> Result<u8, String> {
    u8::try_from(value).map_err(|_| format!("{value} does not fit in u8"))
}

fn main() {
    assert_eq!(narrow(255), Ok(255));
    assert!(narrow(256).is_err());
}
```

`TryInto` 是 `TryFrom` 的反向便利写法：

```rust
let value: u16 = 300;
let small: Result<u8, _> = value.try_into();
assert!(small.is_err());
```

选择规则：

| 场景 | 用法 | 失败行为 |
| --- | --- | --- |
| 小整数变大整数 | `From` / `Into` | 不会失败 |
| 大整数变小整数 | `TryFrom` / `TryInto` | 返回 `Result` |
| 浮点转整数且要检查范围 | `TryFrom` 或手写检查 | 返回 `Result` |
| 明确需要截断 | `as` | 截断或饱和 |
| 字符串转数字 | `parse` | 返回 `Result` |
| 数字转字符串 | `to_string` / `format!` | 不会失败 |

### parse 与 FromStr

`parse` 依赖目标类型的 `FromStr` 实现：

```rust
fn parse_port(input: &str) -> Result<u16, String> {
    let port: u16 = input
        .parse()
        .map_err(|_| format!("invalid port: {input}"))?;

    if port == 0 {
        Err("port must be non-zero".to_string())
    } else {
        Ok(port)
    }
}

fn main() {
    assert_eq!(parse_port("8080"), Ok(8080));
    assert!(parse_port("0").is_err());
    assert!(parse_port("70000").is_err());
    assert!(parse_port("http").is_err());
}
```

`parse` 会拒绝超出 `u16` 范围的数字，也会拒绝前后空白。需要忽略空白时先 `trim`。需要自定义格式时，为自己的类型实现 `FromStr`：

```rust
use std::str::FromStr;

#[derive(Debug, PartialEq)]
struct Point {
    x: i32,
    y: i32,
}

impl FromStr for Point {
    type Err = String;

    fn from_str(input: &str) -> Result<Self, Self::Err> {
        let (x, y) = input
            .split_once(',')
            .ok_or_else(|| format!("expected x,y: {input}"))?;

        Ok(Point {
            x: x.trim().parse().map_err(|_| "invalid x".to_string())?,
            y: y.trim().parse().map_err(|_| "invalid y".to_string())?,
        })
    }
}

fn main() {
    let point: Point = "3, 4".parse().unwrap();
    assert_eq!(point, Point { x: 3, y: 4 });
}
```

`FromStr` 让 `parse` 对自己的类型生效，错误类型由 `type Err` 决定。

### 字符串与字节

`String::from_utf8` 检查字节序列是否合法：

```rust
fn main() {
    let valid = vec![0xe4, 0xbd, 0xa0, 0xe5, 0xa5, 0xbd];
    assert_eq!(String::from_utf8(valid).unwrap(), "你好");

    let invalid = vec![0xff, 0xfe];
    assert!(String::from_utf8(invalid).is_err());
}
```

不确定字节是否合法、又需要继续处理时，用 `from_utf8_lossy`：

```rust
let bytes = vec![0xff, 0xfe];
let text = String::from_utf8_lossy(&bytes);
assert_eq!(text, "\u{fffd}\u{fffd}");
```

`from_utf8_lossy` 返回 `Cow<str>`：输入合法时借用原字节，非法时分配新字符串并替换为 U+FFFD。需要保留错误位置时用 `std::str::from_utf8`，它返回 `Utf8Error`，可以拿到 `valid_up_to()`。

## 整数溢出：不要依赖 release 的回绕

调试构建的算术溢出会 panic，发布构建默认回绕。这个差异会让同一段代码在 `cargo run` 和 `cargo run --release` 下表现不同。

```rust
fn main() {
    let value: u8 = 250;
    // println!("{}", value + 10); // debug: panic; release: 4
}
```

需要明确行为时，用标准库的四个方法：

```rust
fn main() {
    let value: u8 = 250;

    assert_eq!(value.checked_add(10), None);
    assert_eq!(value.wrapping_add(10), 4);
    assert_eq!(value.saturating_add(10), 255);
    assert_eq!(value.overflowing_add(10), (4, true));
}
```

| 方法 | 返回值 | 适用场景 |
| --- | --- | --- |
| `checked_add` | `Option<T>` | 溢出必须报告 |
| `wrapping_add` | `T` | 明确需要模运算，如哈希、校验和 |
| `saturating_add` | `T` | 音频、颜色、进度条等有上下界的值 |
| `overflowing_add` | `(T, bool)` | 需要结果和是否溢出两个信息 |

减法、乘法、除法也有对应版本：`checked_sub`、`wrapping_mul`、`saturating_mul`、`overflowing_div` 等。`pow` 也有 `checked_pow` 和 `overflowing_pow`。

可以在发布构建里打开溢出检查：

```toml
[profile.release]
overflow-checks = true
```

代价是每次算术都多一次检查。对大多数应用可以接受；对热路径要单独评估，可以用 `checked_*` 只包住真正需要的计算。

## 函数、代码块与作用域

函数是 item，函数指针是一等值：

```rust
fn add_one(value: i32) -> i32 {
    value + 1
}

fn main() {
    let function: fn(i32) -> i32 = add_one;
    assert_eq!(function(4), 5);
}
```

函数指针类型写作 `fn(i32) -> i32`，和闭包 trait `Fn(i32) -> i32` 不同。前者只指向真正的函数，后者可以接受闭包。

代码块是表达式，最后一行不带分号就是返回值：

```rust
fn main() {
    let value = {
        let base = 2;
        base * 3
    };

    assert_eq!(value, 6);
}
```

`if`、`match`、`loop` 也能作为表达式：

```rust
fn main() {
    let label = if 3 > 2 { "big" } else { "small" };
    assert_eq!(label, "big");

    let mut counter = 0;
    let result = loop {
        counter += 1;
        if counter == 3 {
            break counter * 10;
        }
    };
    assert_eq!(result, 30);
}
```

`return` 提前退出函数，`?` 提前返回错误。两者都会让后续代码不执行，阅读时先找这些提前出口。

### 作用域与 Drop

局部变量在离开作用域时按声明的逆序丢弃：

```rust
struct Guard(&'static str);

impl Drop for Guard {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

fn main() {
    let _outer = Guard("outer");
    let _inner = Guard("inner");
}
```

输出：

```text
drop inner
drop outer
```

`Drop` 是 RAII 的基础。`File` 关闭文件、`MutexGuard` 解锁、`Vec` 释放缓冲区都靠它。需要提前释放时用 `std::mem::drop`：

```rust
fn main() {
    let guard = Guard("early");
    std::mem::drop(guard);
    println!("after drop");
}
```

`mem::drop` 只是把值移进函数，让它在函数结束时被丢弃。它不调用特殊的“销毁”逻辑，真正执行的是 `Drop::drop`。

### 遮蔽与可变性

`let` 可以重新绑定同名变量，新变量遮蔽旧变量：

```rust
fn main() {
    let value = 1;
    let value = value + 1;
    let value = value * 2;

    assert_eq!(value, 4);
}
```

遮蔽和 `mut` 不同。`mut` 是同一个变量可以改值，遮蔽是新建一个绑定：

```rust
fn main() {
    let mut value = 1;
    value += 1;

    let value = value.to_string();
    assert_eq!(value, "2");
}
```

遮蔽可以改变类型，`mut` 不能。需要转换类型又不想起新名字时，遮蔽更顺手。

## 闭包：捕获环境的三类 trait

闭包是能捕获周围变量的匿名函数。捕获方式由编译器推断，调用方式由 `Fn`、`FnMut`、`FnOnce` 三个 trait 描述。

```rust
fn main() {
    let base = 10;
    let add = |value| value + base;
    assert_eq!(add(5), 15);
}
```

`add` 借用了 `base`。闭包没有写参数类型和返回类型，编译器根据调用推断。

### 三种捕获

```rust
fn main() {
    let text = String::from("hello");

    let by_ref = || text.len();
    assert_eq!(by_ref(), 5);
    assert_eq!(text, "hello");
}
```

`by_ref` 只读 `text`，捕获共享借用。闭包存活期间，`text` 不能被可变借用或移动。

```rust
fn main() {
    let mut count = 0;
    let mut increment = || {
        count += 1;
        count
    };

    assert_eq!(increment(), 1);
    assert_eq!(increment(), 2);
}
```

`increment` 修改 `count`，捕获可变借用。闭包本身要声明为 `mut`，因为调用 `FnMut` 需要 `&mut self`。

```rust
fn main() {
    let text = String::from("hello");
    let consume = move || text;

    assert_eq!(consume(), "hello");
}
```

`move` 把 `text` 移进闭包。闭包调用后 `text` 被消耗，所以它只实现了 `FnOnce`。

`move` 只控制“怎么捕获”，不直接决定实现哪个 trait。一个 `move` 闭包如果只读取捕获的值，仍然可以实现 `Fn`：

```rust
fn main() {
    let text = String::from("hello");
    let length = move || text.len();

    assert_eq!(length(), 5);
    assert_eq!(length(), 5);
}
```

`text` 被移进闭包，但每次调用只读，所以 `length` 是 `Fn`。

### Fn、FnMut、FnOnce 的区别

| trait | 调用时接收 | 能调用几次 | 典型场景 |
| --- | --- | --- | --- |
| `Fn` | `&self` | 多次 | 只读捕获，回调、谓词 |
| `FnMut` | `&mut self` | 多次 | 修改捕获的计数器、累加器 |
| `FnOnce` | `self` | 一次 | 消耗捕获的值，转移所有权 |

每个闭包会实现它能满足的最宽 trait。只读闭包同时满足 `Fn`、`FnMut`、`FnOnce`；修改捕获的闭包满足 `FnMut` 和 `FnOnce`；消耗捕获值的闭包只满足 `FnOnce`。

泛型参数按需要选择：

```rust
fn call_twice<F: FnMut() -> i32>(mut f: F) -> (i32, i32) {
    (f(), f())
}

fn consume<F: FnOnce() -> String>(f: F) -> String {
    f()
}

fn main() {
    let mut count = 0;
    let result = call_twice(|| {
        count += 1;
        count
    });
    assert_eq!(result, (1, 2));

    let text = String::from("hello");
    let consume_text = move || text;
    assert_eq!(consume(consume_text), "hello");
}
```

约束越弱，能接受的闭包越多：`FnOnce` 最宽松，`FnMut` 次之，`Fn` 最严格。函数只需要调用一次时，参数写成 `FnOnce` 能接受更多闭包；需要多次调用且不修改捕获时，才写 `Fn`。

### 返回闭包

返回闭包用 `impl Trait`：

```rust
fn make_adder(delta: i32) -> impl Fn(i32) -> i32 {
    move |value| value + delta
}

fn main() {
    let add_ten = make_adder(10);
    assert_eq!(add_ten(5), 15);
}
```

`move` 把 `delta` 移进闭包，闭包返回后仍然拥有它。返回类型写 `impl Fn(i32) -> i32`，调用方不需要知道闭包的具体类型。

需要返回不同闭包类型时，`impl Trait` 不够用，因为每个闭包都是不同的匿名类型：

```rust
fn choose(op: &str) -> Box<dyn Fn(i32) -> i32> {
    match op {
        "double" => Box::new(|value| value * 2),
        _ => Box::new(|value| value + 1),
    }
}

fn main() {
    assert_eq!(choose("double")(4), 8);
    assert_eq!(choose("other")(4), 5);
}
```

`Box<dyn Fn>` 把闭包放到堆上，用动态分发统一类型。单一路径优先用 `impl Fn`，避免堆分配和虚调用。

### 闭包与线程

跨线程传递闭包通常要 `move`：

```rust
fn main() {
    let data = vec![1, 2, 3];
    let handle = std::thread::spawn(move || data.iter().sum::<i32>());

    assert_eq!(handle.join().unwrap(), 6);
}
```

`spawn` 要求闭包 `Send + 'static`。`move` 把 `data` 的所有权交给新线程，满足 `'static`。如果多个线程共享数据，用 `Arc` 克隆后 `move` 进闭包：

```rust
use std::sync::Arc;

fn main() {
    let data = Arc::new(vec![1, 2, 3]);
    let worker_data = Arc::clone(&data);

    let handle = std::thread::spawn(move || worker_data.iter().sum::<i32>());

    assert_eq!(handle.join().unwrap(), 6);
    assert_eq!(data.len(), 3);
}
```

`Arc` 提供共享所有权，`move` 移动的是 `Arc` 指针，不是里面的 `Vec`。

### 闭包与迭代器

迭代器方法大量使用闭包：

```rust
fn main() {
    let threshold = 2;
    let values: Vec<i32> = (1..=5)
        .filter(|value| *value > threshold)
        .map(|value| value * 10)
        .collect();

    assert_eq!(values, vec![30, 40, 50]);
}
```

`filter` 的闭包接收 `&i32`，所以要解引用。`map` 的闭包接收 `i32`。`threshold` 被共享借用，闭包不需要 `move`。

需要把环境移进迭代器闭包时：

```rust
fn main() {
    let prefix = String::from("item-");
    let labels: Vec<String> = (1..=3)
        .map(move |value| format!("{prefix}{value}"))
        .collect();

    assert_eq!(labels, vec!["item-1", "item-2", "item-3"]);
}
```

`move` 把 `prefix` 移进 `map` 的闭包。迭代器链只消费一次，`FnMut` 足够。

## 综合示例：解析与规范化

把字符串、切片、转换和闭包放进一个小函数：

```rust
fn parse_record(line: &str) -> Option<(&str, u16)> {
    let (level, rest) = line.split_once(' ')?;
    let (_, message) = rest.split_once(' ')?;

    let length = u16::try_from(message.len()).ok()?;
    Some((level, length))
}

fn main() {
    let line = "ERROR 2026-12-01T10:00:02Z failed to connect";
    let (level, length) = parse_record(line).unwrap();

    assert_eq!(level, "ERROR");
    assert_eq!(length, 17);
}
```

`split_once` 返回 `Option`，`?` 在 `Option` 上提前返回。`u16::try_from` 处理长度溢出，`.ok()?` 把 `Result` 转成 `Option`。整个函数没有 `unwrap`，失败路径由调用方决定。

如果要多行统计，可以用闭包和迭代器：

```rust
fn count_errors(input: &str) -> usize {
    input
        .lines()
        .filter(|line| line.starts_with("ERROR "))
        .count()
}

fn main() {
    let input = "INFO start\nERROR failed\nERROR retry\nWARN slow\n";
    assert_eq!(count_errors(input), 2);
}
```

`filter` 的闭包借用 `line`，`starts_with` 接收 `&str`。这类代码不需要 `move`，也不需要收集中间 `Vec`。

## 检查清单

- `len()` 是字节数，字符数用 `chars().count()`。
- 字符串切片按字节边界切，边界可能非法时用 `get`。
- 截断文本前用 `is_char_boundary` 回退到合法位置。
- 反转字符串按 `chars()`，不要按字节反转。
- 函数参数优先用 `&str`、`&[T]`，调用方传 `String`、`Vec`、数组都能借用。
- `split_at_mut` 用于同时修改不相交的两段。
- `as` 只用于明确接受截断或饱和的数值转换。
- 不会失败的转换用 `From`/`Into`，可能失败的用 `TryFrom`/`TryInto`。
- 字符串转数字用 `parse`，需要自定义格式时实现 `FromStr`。
- 算术溢出用 `checked_*`、`wrapping_*`、`saturating_*` 或 `overflowing_*` 明确表达。
- 函数指针 `fn(...)` 和闭包 trait `Fn(...)` 不是同一种类型。
- 代码块最后一行不带分号就是返回值。
- 局部变量按声明逆序 Drop，需要提前释放时用 `mem::drop`。
- 闭包只读捕获用 `Fn`，修改捕获用 `FnMut`，消耗捕获用 `FnOnce`。
- 返回闭包优先 `impl Fn`，需要多种闭包类型时用 `Box<dyn Fn>`。
- 跨线程闭包用 `move`，共享所有权用 `Arc`。

字符串和切片解决“数据在哪里”，转换解决“数据是什么类型”，函数和闭包解决“谁来执行”。把这四件事分开看，代码里的借用错误会少很多。

## 相关链接

- [Rust Book：闭包](https://doc.rust-lang.org/book/ch13-01-closures.html)
