---
title: "所有权、借用、生命周期与常用库边界"
date: 2028-01-13T10:00:00+08:00
description: "把移动、Copy/Clone、RAII、借用规则、NLL、切片和生命周期标注串起来，再补 rand 0.10、regex、chrono/jiff、log/tracing 的版本边界和组合用法。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "所有权", "生命周期", "Crate", "补充"]
series: ["Rust相关补充"]
reprint: false
---

入门篇和进阶篇已经多次碰到所有权、借用和生命周期，进阶第一篇也用过 `rand`、`regex`、`chrono`、`log`。这些概念分散在不同章节里，真正写项目时又必须同时出现。这一篇把规则重新串一遍，再补上几个常用库的版本变化和工程边界。

示例按独立程序组织。涉及 crate 的代码需要先在 `Cargo.toml` 里加依赖，不能直接丢进 Rust Playground 的标准库环境。

## 所有权：值只有一个主人

Rust 的所有权规则可以压成三句话：

1. 每个值有一个所有者；
2. 同一时间只有一个所有者；
3. 所有者离开作用域，值被释放。

`String` 是最直观的例子。变量本身在栈上，字符串内容在堆上，变量持有堆缓冲区的所有权：

```rust
fn main() {
    let name = String::from("Rust");

    println!("{name}");
}
```

`name` 离开 `main` 时，堆上的缓冲区跟着释放。这个过程由编译器插入 `Drop` 调用，不需要手写 `free`。

### 移动

把 `String` 赋给另一个变量，所有权会转移：

```rust
fn main() {
    let a = String::from("hello");
    let b = a;

    // println!("{a}"); // error[E0382]: use of moved value
    println!("{b}");
}
```

`a` 和 `b` 不会同时指向同一块堆内存。赋值之后，`a` 变成未初始化状态，编译器禁止继续使用。这样不会出现两个变量重复释放同一块内存。

函数传参也会移动：

```rust
fn consume(text: String) {
    println!("{text}");
}

fn main() {
    let text = String::from("hello");
    consume(text);

    // println!("{text}"); // text 已经被移进 consume
}
```

需要保留原值时，可以传引用，或者显式克隆：

```rust
fn print_len(text: &str) {
    println!("{}", text.len());
}

fn main() {
    let text = String::from("hello");
    print_len(&text);
    println!("{text}");
}
```

`clone` 会复制堆上的内容，代价通常比移动高：

```rust
fn main() {
    let a = String::from("hello");
    let b = a.clone();

    println!("{a} {b}");
}
```

### Copy 和 Clone

`Copy` 表示按位复制，赋值和传参时自动发生，原变量仍然可用。整数、浮点数、布尔、字符、共享引用通常实现了 `Copy`：

```rust
#[derive(Copy, Clone, Debug)]
struct Point {
    x: i32,
    y: i32,
}

fn main() {
    let p = Point { x: 1, y: 2 };
    let q = p;

    println!("{p:?} {q:?}");
}
```

`Clone` 是显式复制。`String`、`Vec<T>` 实现了 `Clone`，没有实现 `Copy`，因为复制堆数据需要分配新内存，不能悄悄发生。

| 特性 | `Copy` | `Clone` |
| --- | --- | --- |
| 触发方式 | 赋值、传参时隐式复制 | 调用 `.clone()` |
| 复制内容 | 按位复制 | 由类型自己决定 |
| 能否有 `Drop` | 不能 | 可以 |
| 典型类型 | `i32`、`bool`、`char`、`&T` | `String`、`Vec<T>`、`Box<T>` |

一个类型要实现 `Copy`，所有字段都必须是 `Copy`，而且类型本身不能实现 `Drop`。`#[derive(Copy, Clone)]` 是最常见的写法；手写 `Copy` 时还要手写 `Clone`，因为 `Copy: Clone`。

### RAII 和 Drop

Rust 用 RAII 管理资源。文件句柄、锁守卫、网络连接在离开作用域时自动释放：

```rust
struct Guard(&'static str);

impl Drop for Guard {
    fn drop(&mut self) {
        println!("释放 {}", self.0);
    }
}

fn main() {
    let _first = Guard("first");
    let _second = Guard("second");
}
```

局部变量的销毁顺序和声明顺序相反，输出先是 `释放 second`，再是 `释放 first`。

需要提前释放时，用 `std::mem::drop`：

```rust
fn main() {
    let guard = Guard("early");
    drop(guard);
    println!("drop 之后");
}
```

`drop` 接收值并立即销毁它。它没有特殊语法，只是一个普通函数。`Drop::drop` 由编译器调用，不能手动直接调用。

`Copy` 和 `Drop` 不能同时实现。一个类型如果有析构逻辑，复制它就可能出现重复释放，编译器直接拒绝。

## 借用：共享读和独占写

引用让函数使用值，但不取得所有权。Rust 的借用规则只有两条：

- 同一时间可以有多个 `&T`；
- 同一时间只能有一个 `&mut T`，并且不能再有 `&T`。

```rust
fn length(text: &str) -> usize {
    text.len()
}

fn append(text: &mut String) {
    text.push('!');
}

fn main() {
    let mut text = String::from("hello");

    let len = length(&text);
    println!("{len}");

    append(&mut text);
    println!("{text}");
}
```

`&T` 是共享借用，只读；`&mut T` 是可变借用，独占。可变借用存在时，其他借用都必须结束，否则编译器报 `E0502` 或 `E0499`。

```rust
fn main() {
    let mut values = vec![1, 2, 3];

    let first = &values[0];
    values.push(4);
    println!("{first}"); // error[E0502]
}
```

`first` 在 `push` 之后还要使用，共享借用没有结束；`push` 需要可变借用，两个借用重叠，编译器拒绝。

把 `println!` 移到 `push` 之前，代码就能编译：

```rust
fn main() {
    let mut values = vec![1, 2, 3];

    let first = &values[0];
    println!("{first}");

    values.push(4);
}
```

编译器并没有看漏：`first` 的最后一次使用已经结束，借用生命周期到此为止。

### NLL

Rust 2018 引入非词法生命周期（non-lexical lifetimes，NLL）。借用的结束位置由最后一次使用决定，不再机械地延伸到代码块末尾。

```rust
fn main() {
    let mut values = vec![1, 2, 3];

    let first = &values[0];
    println!("{first}");

    values.push(4);
    println!("{values:?}");
}
```

`first` 在 `println!` 之后不再使用，`values.push` 可以拿到可变借用。

NLL 不是万能的。下面这个函数能编译，因为两个输入和返回值用了同一个 `'a`，调用时取两者中较短的寿命：

```rust
fn pick<'a>(flag: bool, left: &'a str, right: &'a str) -> &'a str {
    if flag {
        left
    } else {
        right
    }
}
```

真正容易卡住的是返回引用时没有把关系写清楚，或者返回了局部变量的引用：

```rust
fn bad(_text: &str) -> &str {
    let local = String::from("hello");
    &local // error[E0515]: returns a value referencing data owned by the current function
}
```

`local` 在函数结束时销毁，返回的引用会悬空。要么返回 `String`，把所有权交出去；要么让调用者传入缓冲区，函数只写入不拥有。

### 切片

切片是对一段连续数据的借用，类型是 `&[T]` 或 `&str`。切片不拥有数据，长度在运行时确定：

```rust
fn sum(values: &[i32]) -> i32 {
    values.iter().sum()
}

fn main() {
    let values = vec![1, 2, 3, 4];
    println!("{}", sum(&values));
}
```

`&Vec<T>` 可以自动解引用成 `&[T]`，函数参数写 `&[T]` 更通用，数组和 `Vec` 都能传。

`split_at` 在指定位置拆成两段共享切片：

```rust
fn main() {
    let text = "hello world";
    let (left, right) = text.split_at(5);

    println!("[{left}] [{right}]");
}
```

`split_at_mut` 拆可变切片，两个返回值互不重叠，因此可以同时修改：

```rust
fn split_first_mut<T>(slice: &mut [T]) -> Option<(&mut T, &mut [T])> {
    if slice.is_empty() {
        return None;
    }

    let (first, rest) = slice.split_at_mut(1);
    Some((&mut first[0], rest))
}

fn main() {
    let mut values = [1, 2, 3];
    if let Some((first, rest)) = split_first_mut(&mut values) {
        *first += 10;
        rest[0] += 20;
        println!("{values:?}");
    }
}
```

如果手写两个 `&mut values[0]` 和 `&mut values[1]`，编译器无法证明两个索引不重叠，会拒绝。`split_at_mut` 把“不重叠”写进了类型和实现，借用检查器就能接受。

`&str` 按字节索引切片，索引必须落在 UTF-8 字符边界上。`&text[0..1]` 对包含中文的字符串可能直接 panic。需要按字符处理时，用 `chars()`、`char_indices()` 或 `get(..)`。

## 生命周期：把关系写出来

生命周期参数描述引用之间的有效范围。它不会延长任何值的寿命，只告诉编译器“这个返回值能活多久”。

### 函数上的生命周期

返回两个输入中较长的一个：

```rust
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() >= y.len() {
        x
    } else {
        y
    }
}

fn main() {
    let a = String::from("long");
    let b = String::from("longer");

    println!("{}", longest(&a, &b));
}
```

`'a` 取两个输入重叠的那段寿命，返回的引用只能在这段范围内使用。它不会把 `a` 或 `b` 的寿命延长到函数外面。

### 结构体上的生命周期

结构体保存引用时，必须标注生命周期：

```rust
struct Excerpt<'a> {
    part: &'a str,
}

fn main() {
    let text = String::from("hello world");
    let first = text.split(' ').next().unwrap();

    let excerpt = Excerpt { part: first };
    println!("{}", excerpt.part);
}
```

`Excerpt<'a>` 不能比 `text` 活得更久。编译器会把 `excerpt` 的可用范围和 `text` 的借用范围绑定在一起。

实现方法时，生命周期要跟着结构体走：

```rust
struct Parser<'a> {
    input: &'a str,
}

impl<'a> Parser<'a> {
    fn new(input: &'a str) -> Self {
        Self { input }
    }

    fn rest(&self) -> &'a str {
        self.input
    }
}
```

`rest` 返回 `&'a str`，表示返回的是构造时传入的原始输入，寿命和 `Parser` 的 `'a` 一样长。如果写成 `fn rest(&self) -> &str`，省略规则会把返回值的生命周期绑定到 `&self`，调用方拿到的引用不能比 `Parser` 本身活得更久。两种签名都能编译，语义不同。

### 省略规则

函数签名里的生命周期可以省略，编译器按三条规则补：

1. 每个输入引用各有一个独立生命周期；
2. 只有一个输入生命周期时，输出引用使用它；
3. 方法有 `&self` 或 `&mut self` 时，输出引用使用 `self` 的生命周期。

`fn first_word(s: &str) -> &str` 只有一个输入引用，返回值自动绑定到 `s`。`fn rest(&self) -> &str` 命中第三条规则，返回值绑定到 `self`。

省略规则只适用于常见形状。输入有两个引用、返回一个引用时，编译器无法判断返回哪个，必须手写生命周期。

### `'static`

`'static` 表示引用在整个程序运行期间都有效。字符串字面量是 `'static`：

```rust
fn main() {
    let message: &'static str = "hello";
    println!("{message}");
}
```

`T: 'static` 表示类型 `T` 不包含非 `'static` 的引用。它不表示值一定活到程序结束。`String`、`Vec<i32>` 都满足 `'static`，因为内部没有借用；一个 `&'a str` 只有在 `'a` 足够长时才满足。

不要为了绕过编译错误到处加 `'static`。大多数函数不需要它，强行加会把调用方的借用范围压到整个程序，最后只能克隆数据。

### 常见生命周期错误

| 错误 | 含义 | 常见修法 |
| --- | --- | --- |
| `E0515` | 返回了局部变量的引用 | 返回 `String`，或让调用方传入缓冲区 |
| `E0106` | 缺少生命周期标注 | 给结构体或函数补 `'a` |
| `E0597` | 借用的值活不够久 | 缩短借用范围，或调整所有权 |
| `E0502` | 可变借用和共享借用重叠 | 把最后一次使用移到借用之前 |
| `E0499` | 同一作用域出现两个可变借用 | 用 `split_at_mut` 或缩小作用域 |
| `E0505` | 值被借用时又被移动 | 先结束借用，再移动 |

这些错误看起来分散，核心都围绕同一件事：引用的有效期不能超过被借用的值。

## Cargo.toml 和版本

下面的示例用到几个 crate：

```toml
[dependencies]
rand = { version = "0.10", features = ["chacha"] }
regex = "1"
chrono = "0.4"
jiff = "0.2"
log = "0.4"
env_logger = "0.11"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
```

也可以用 `cargo add`：

```bash
cargo add rand --features chacha
cargo add regex chrono jiff log env_logger tracing
cargo add tracing-subscriber --features env-filter
```

版本号会随 crate 更新变化。教程里的 API 对应 `rand 0.10`、`regex 1.x`、`chrono 0.4`、`jiff 0.2`、`log 0.4`、`tracing 0.1`。

`rand 0.10` 要求 Rust 1.85 或更高。旧教程里的 `thread_rng()`、`gen_range()` 已经改名；`Rng` trait 也拆成了 `Rng` 和 `RngExt`。照抄旧代码时，先看版本。

## rand：随机数不是只有一种

`rand` 把随机数生成器和随机操作分开。只需要一个值时，可以直接用自由函数；需要连续取值、洗牌或固定种子时，先拿一个生成器。

```rust
use rand::seq::{IndexedRandom, SliceRandom};
use rand::{RngExt, SeedableRng};
use rand::rngs::StdRng;

fn main() {
    let mut rng = rand::rng();

    let roll: u32 = rng.random_range(1..=6);
    let pass: bool = rng.random_bool(0.8);

    let mut deck = vec!["A", "K", "Q", "J", "10"];
    deck.shuffle(&mut rng);
    let picked = deck.choose(&mut rng);

    println!("roll={roll} pass={pass} picked={picked:?}");

    let mut fixed = StdRng::seed_from_u64(42);
    let sample: u32 = fixed.random_range(1..=100);
    println!("sample={sample}");
}
```

`random_range(1..=6)` 包含 6，写成 `1..6` 只会得到 1 到 5。`random_bool(0.8)` 大约有 80% 的概率返回 `true`。

`shuffle` 来自 `SliceRandom`，`choose` 来自 `IndexedRandom`，`random_range` 和 `random_bool` 来自 `RngExt`。这些 trait 不在作用域里时，编译器会提示找不到方法。

### 可复现性

`StdRng::seed_from_u64` 适合同一个版本内的测试和实验。同一个种子会得到同一串结果，但跨 `rand` 版本不保证完全不变。

需要跨版本稳定输出时，用命名算法：

```rust
use rand::rngs::ChaCha8Rng;
use rand::{RngExt, SeedableRng};

fn main() {
    let mut rng = ChaCha8Rng::seed_from_u64(42);
    let value: u32 = rng.random_range(1..=100);
    println!("{value}");
}
```

`ChaCha8Rng` 需要 `rand` 的 `chacha` feature。命名算法把生成规则固定下来，适合地图种子、程序化生成和可复现实验。

`StdRng` 在 `rand 0.10` 里改用 `chacha20`，并且不再实现 `Clone`，也不再提供 Serde 序列化。官方这样设计，是为了避免意外复制密钥流或把生成器状态持久化到外部存储。需要保存随机结果时，保存种子和算法，不要保存生成器内部状态。

### 安全边界

`rand::rng()` 适合游戏、抽样、抖动和普通业务随机。密码、令牌、密钥和盐值不要用固定种子，也不要把普通 PRNG 当成密码学安全随机源。需要操作系统随机源时，用 `getrandom` 或 `rand::rngs::SysRng`，再交给专门的密码学库处理。

`ThreadRng` 不是 `Send`，不要把它跨线程保存，也不要跨 `.await` 持有。异步任务里需要长期使用生成器时，在任务内部创建，或者用 `StdRng`、`ChaCha8Rng` 这类可移动的生成器。

## regex：编译一次，匹配多次

`Regex::new` 返回 `Result`，因为模式可能在编译期就出错。固定模式不要在循环里反复编译，放进 `LazyLock`：

```rust
use regex::Regex;
use std::sync::LazyLock;

static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?P<year>\d{4})-(?P<month>\d{2})-(?P<day>\d{2})").unwrap()
});

fn main() {
    let text = "2026-12-13";

    for caps in DATE.captures_iter(text) {
        println!(
            "{} {} {}",
            caps.name("year").unwrap().as_str(),
            caps.name("month").unwrap().as_str(),
            caps.name("day").unwrap().as_str()
        );
    }

    let replaced = DATE.replace_all(text, "$day/$month/$year");
    println!("{replaced}");
}
```

几个常用入口：

- `is_match`：只判断有没有匹配；
- `find`：返回第一个匹配的位置；
- `captures`：返回第一个匹配的捕获组；
- `captures_iter`：遍历全部匹配；
- `replace_all`：替换全部匹配。

正则模式用原始字符串 `r"..."`，反斜杠不用写两遍。命名组用 `(?P<name>...)`，通过 `caps.name("name")` 读取。

`regex` 不支持环视和反向引用。它用这个取舍换取线性时间的匹配保证，模式或文本来自用户时不容易掉进灾难性回溯。需要环视、反向引用时，可以看 `fancy-regex`，但要接受性能边界。

用户输入的模式要先处理 `Regex::new` 的错误。需要限制编译后程序大小时，用 `RegexBuilder` 的 `size_limit`；匹配文本的大小由调用方自己限制，不要让任意长的输入无限占用内存。

`LazyLock` 需要 Rust 1.80 或更高。只需要初始化一次、又不想用 `static` 时，`OnceLock` 也可以。

## 时间：单调时钟、日历和时间区

标准库提供两种时间：

- `Instant`：单调时钟，适合测耗时；
- `SystemTime`：系统墙上时钟，适合记录时间戳。

```rust
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn main() {
    let start = Instant::now();
    std::thread::sleep(Duration::from_millis(50));
    println!("耗时：{:?}", start.elapsed());

    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("系统时间早于 Unix 纪元");
    println!("Unix 秒：{}", since_epoch.as_secs());
}
```

`Instant` 不受系统时间调整影响，测性能、超时和间隔时用它。`SystemTime` 可能因为 NTP 校时、手动改时间或时区变化而向前向后跳，不要用它计算耗时。

### chrono

`chrono` 负责日历、日期解析、格式化和时区：

```rust
use chrono::{Datelike, Local, NaiveDate, TimeDelta};

fn main() {
    let now = Local::now();
    println!("{}", now.format("%Y-%m-%d %H:%M:%S %:z"));
    println!("年份：{}", now.year());

    let date = NaiveDate::from_ymd_opt(2026, 12, 13).unwrap();
    let next_week = date + TimeDelta::days(7);
    println!("{next_week}");
}
```

`NaiveDate` 不带时区，适合“日历上的某一天”。`Local::now()` 和 `Utc::now()` 返回带时区的时刻。`from_ymd_opt` 返回 `Option`，因为 2 月 30 日、13 月这类输入并不存在。

解析和格式化：

```rust
use chrono::NaiveDateTime;

fn main() {
    let dt = NaiveDateTime::parse_from_str("2026-12-13 10:00", "%Y-%m-%d %H:%M")
        .expect("时间格式错误");

    println!("{}", dt.format("%Y-%m-%d"));
}
```

格式模板里，`%Y` 是年，`%m` 是月，`%d` 是日，`%H` 是小时，`%M` 是分钟，`%S` 是秒，`%:z` 是带冒号的时区偏移。`%A` 和 `%B` 输出英文星期与月份，`chrono` 默认不做本地化。

`Local::now()` 依赖运行环境的系统时区。服务器通常跑在 UTC，直接拿 `Local` 存数据库会留下隐式时区依赖。业务时间统一存 UTC，展示时再转本地时区。

夏令时切换时，本地时间可能不存在或出现两次。`chrono` 的 `with_ymd_and_hms` 返回 `LocalResult`，不要直接 `unwrap`。需要处理命名时区和夏令时规则时，可以用 `chrono-tz`，或者换 `jiff`。

### jiff

`jiff` 是较新的时间库，类型区分更细：

- `Timestamp`：UTC 时间点；
- `ZonedDateTime`：带时区的日期时间；
- `civil::Date`、`civil::DateTime`：不带时区的日历值；
- `Span`：按日历单位表示的时间跨度。

```rust
use jiff::{Timestamp, ToSpan};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let ts: Timestamp = "2026-12-13T02:00:00Z".parse()?;
    let zoned = ts.in_tz("Asia/Shanghai")?;
    println!("{zoned}");

    let later = zoned.checked_add(2.hours())?;
    println!("{later}");

    Ok(())
}
```

`Timestamp` 适合存储和传输，`ZonedDateTime` 适合展示和按日历加减。`2.hours()` 来自 `ToSpan`，`checked_add` 会在溢出或时区规则不合法时返回错误，不会悄悄产生错误时间。

`jiff` 的 `strftime` 和 `strptime` 支持 C 风格格式，`%Q` 可以输出 IANA 时区名。`chrono` 生态更成熟，`jiff` 在时区运算和类型区分上更严格。项目里选一个，不要把两套时间类型混在同一个接口里；需要转换时，通过 Unix 时间戳或 RFC 3339 字符串过渡。

### 时间代码的边界

- 记录“发生了什么”用 UTC 时间戳，展示时再转本地；
- 测耗时用 `Instant`，不要用 `SystemTime`；
- 日历加减用 `TimeDelta` 或 `Span`，不要手算 86400 秒；
- 解析用户输入时处理错误，不要对 `from_ymd_opt` 和 `parse_from_str` 直接 `unwrap`；
- 业务函数尽量接收 `now` 参数，只在程序入口读取一次当前时间，测试才能固定日期。

## 日志：log 门面，env_logger 实现，tracing 结构化

`log` 提供 `error!`、`warn!`、`info!`、`debug!`、`trace!` 五个宏。它只负责发出日志，不负责显示。应用启动时安装日志器，常见组合是 `log` 加 `env_logger`：

```rust
use log::{debug, info, warn};

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info"))
        .format_timestamp_secs()
        .init();

    info!("服务启动");
    warn!("磁盘空间不足");
    debug!("这条默认不显示");
}
```

`env_logger` 默认只显示 error，`default_filter_or("info")` 把默认级别调到 info。运行时可以用环境变量覆盖：

```bash
RUST_LOG=debug cargo run
```

PowerShell：

```powershell
$env:RUST_LOG="debug"; cargo run
```

日志默认写入 stderr，程序正常输出仍然留在 stdout。库 crate 只使用日志宏，不要在库里调用 `init()`；日志器由最终应用安装，并且只调用一次。重复初始化会失败，测试里可以用 `try_init` 忽略已经初始化的情况。

`log` 是同步的全局门面，没有 span 和结构化上下文。异步服务、请求链路和字段化日志用 `tracing` 更合适：

```rust
use tracing::{info, instrument};
use tracing_subscriber::EnvFilter;

#[instrument(skip(input))]
fn parse(input: &str) -> usize {
    info!(len = input.len(), "解析输入");
    input.len()
}

fn main() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info"));

    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .init();

    let len = parse("hello");
    info!(len, "完成");
}
```

`#[instrument]` 会自动创建 span，记录函数名和参数；`skip(input)` 避免把大对象或敏感字段写进日志。`info!(len = input.len(), "解析输入")` 是结构化字段，日志后端可以按字段过滤和检索。

`log` 和 `tracing` 的定位：

| 场景 | 选择 |
| --- | --- |
| 简单 CLI、库、同步程序 | `log` + `env_logger` |
| 异步服务、请求链路、span | `tracing` + `tracing-subscriber` |
| 既有 `log` 代码接入 `tracing` | 开启 `tracing-log` 桥接 |
| 只需要临时调试 | `dbg!` 或 `eprintln!`，不要留在正式代码里 |

日志级别要克制。`error` 表示需要人处理，`warn` 表示异常但可继续，`info` 记录关键状态，`debug` 和 `trace` 只在排查时打开。不要把密码、令牌、完整身份证号和用户隐私写进日志。

## 组合示例：解析一行日志

下面这个程序把所有权、生命周期、正则、时间和随机数放在一起。它解析一行日志，借用原字符串中的字段，生成一个请求编号，再写回日志：

```rust
use chrono::DateTime;
use rand::RngExt;
use regex::Regex;
use std::sync::LazyLock;

static LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?P<ts>\S+)\s+(?P<level>[A-Z]+)\s+(?P<msg>.+)$").unwrap()
});

#[derive(Debug)]
struct LogLine<'a> {
    timestamp: &'a str,
    level: &'a str,
    message: &'a str,
}

fn parse_line<'a>(line: &'a str) -> Option<LogLine<'a>> {
    let caps = LINE.captures(line)?;

    Some(LogLine {
        timestamp: caps.name("ts")?.as_str(),
        level: caps.name("level")?.as_str(),
        message: caps.name("msg")?.as_str(),
    })
}

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info"))
        .format_timestamp_secs()
        .init();

    let line = "2026-12-13T10:00:00+08:00 INFO 服务启动";
    let parsed = parse_line(line).expect("日志格式不匹配");

    let ts = DateTime::parse_from_rfc3339(parsed.timestamp).expect("时间格式错误");
    let request_id: u32 = rand::rng().random_range(1000..=9999);

    log::info!(
        "request_id={request_id} time={} level={} message={}",
        ts,
        parsed.level,
        parsed.message
    );
}
```

`LogLine<'a>` 不拥有字符串，只借用 `line` 的三个片段。`parse_line` 的返回值不能比 `line` 活得更久，这个限制由编译器检查。需要把解析结果存进集合、跨线程传递或异步保存时，把字段改成 `String`，或者用 `Cow<'a, str>` 在借用和拥有之间切换。

`LINE` 只编译一次。`DateTime::parse_from_rfc3339` 负责解析带偏移的时间，`rand::rng().random_range` 生成请求编号，`log` 负责输出。每个库只做一件事，组合时不需要把它们塞进同一个大函数。

## 常见编译错误

**`E0382`：use of moved value**

值已经被移动。检查赋值、函数传参和 `for` 循环是否拿走了所有权。需要保留时传引用或 `clone`。

**`E0502`：cannot borrow as mutable because it is also borrowed as immutable**

共享借用还没结束，就出现了可变借用。把共享借用的最后一次使用提前，或者缩小作用域。

**`E0499`：cannot borrow as mutable more than once**

同一作用域出现两个 `&mut`。用 `split_at_mut` 拆分不重叠的部分，或者把其中一个借用放进独立作用域。

**`E0515`：returns a value referencing data owned by the current function**

返回了局部变量的引用。返回 `String`、`Vec`，或者让调用方传入缓冲区。

**`E0106`：missing lifetime specifier**

结构体或函数签名里有引用，但没写生命周期，编译器也无法省略。补 `'a`，并检查返回值到底借用了哪个输入。

**`E0597`：borrowed value does not live long enough**

借用的值在引用之前销毁。调整变量声明顺序，或者把数据的所有权移到更外层。

**`E0505`：cannot move out of borrowed content**

值还在被借用时就被移动。先结束借用，再移动；需要共享所有权时考虑 `Rc` 或 `Arc`。

## 检查清单

- [ ] 赋值和传参时，清楚值是被移动、复制还是借用；
- [ ] 需要保留原值时，用引用或显式 `clone`，不要猜编译器会不会复制；
- [ ] `Copy` 类型不实现 `Drop`，`Clone` 不等于 `Copy`；
- [ ] 同一时间只有一个 `&mut T`，共享借用和可变借用不重叠；
- [ ] 借用结束位置按最后一次使用判断，不按代码块末尾判断；
- [ ] 切片索引落在 UTF-8 字符边界上；
- [ ] 函数返回引用时，生命周期关系和输入对得上；
- [ ] 结构体保存引用时，生命周期参数没有漏；
- [ ] `'static` 只用在确实需要整个程序寿命的地方；
- [ ] `rand` 的种子、算法和版本满足可复现要求；
- [ ] 正则只编译一次，用户输入的模式处理错误；
- [ ] 测耗时用 `Instant`，记录时间戳用 `SystemTime` 或 UTC 时间；
- [ ] 本地时间展示和 UTC 存储分开，夏令时输入不直接 `unwrap`；
- [ ] 库只发日志，应用只初始化一次日志器；
- [ ] 异步和链路日志用 `tracing` 的 span 与结构化字段。

所有权、借用和生命周期决定数据在内存里的形状，`rand`、`regex`、时间库和日志库决定程序怎样和外部世界打交道。前者写错，代码编译不过；后者写错，程序能跑，结果却可能不可复现、时区错位或者日志里混进敏感信息。把这些边界提前写进类型和函数签名，后面的并发、网络和工程化才有稳定的基础。

## 相关链接

- [Rust 官方文档：Understanding Ownership](https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html)
