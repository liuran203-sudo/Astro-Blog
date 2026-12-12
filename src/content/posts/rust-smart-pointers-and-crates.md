---
title: "指针与 Crate"
date: 2027-01-08T10:00:00+08:00
description: "围绕 Box、Rc、RefCell、Weak 和 rand、regex、chrono、log，整理智能指针与常用 crate 的用法和边界。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "智能指针", "Crate", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

入门系列里，所有权和借用已经反复出现。到了真实项目，只有一棵所有权树不够用：递归类型需要固定大小，同一份数据可能被多个部分持有，运行时才决定要不要修改。智能指针处理这些情况。

标准库之外，`rand`、`regex`、`chrono`、`log` 这些 crate 也经常出现在项目里。这一篇先看 `Box`、`Rc`、`RefCell`、`Weak`，再看几个常用 crate 的入口和边界。代码按独立示例组织，可以分别放进 `main.rs` 运行。

## 为什么需要智能指针

普通引用 `&T` 不拥有数据，生命周期由编译器检查。智能指针仍然是类型，额外实现了 `Deref`、`Drop` 等行为，表现像指针，同时负责释放资源或维护共享计数。

标准库里的智能指针各有分工：

| 类型 | 解决的问题 | 主要限制 |
| --- | --- | --- |
| `Box<T>` | 把值放到堆上，固定类型大小 | 仍然只有一个所有者 |
| `Rc<T>` | 单线程内多个所有者 | 不能直接修改内部值 |
| `RefCell<T>` | 通过共享引用修改值 | 借用检查推迟到运行时 |
| `Weak<T>` | 观察 `Rc` 管理的值，不增加强引用 | 需要 `upgrade` 才能访问 |

## `Box<T>`：把值放到堆上

`Box::new` 把值移动到堆上，栈上留下一个固定大小的指针。离开作用域时，堆上的值随 `Box` 一起释放。

```rust
fn main() {
    let boxed = Box::new(5);

    println!("{}", *boxed);
    println!("{:?}", boxed);
}
```

递归类型必须经过 `Box`、`Rc` 或引用打破无限大小。下面这个链表节点如果直接写 `Cons(i32, List)`，编译器无法算出 `List` 的大小：

```rust
enum List {
    Cons(i32, Box<List>),
    Nil,
}

fn sum(list: &List) -> i32 {
    match list {
        List::Cons(value, rest) => value + sum(rest),
        List::Nil => 0,
    }
}

fn main() {
    let list = List::Cons(
        1,
        Box::new(List::Cons(2, Box::new(List::Cons(3, Box::new(List::Nil))))),
    );

    println!("总和：{}", sum(&list));
}
```

`Box<dyn Trait>` 还能把不同的具体类型放进同一个集合。调用方法时通过虚表分派，集合里每个元素的大小可以不同：

```rust
trait Shape {
    fn area(&self) -> f64;
}

struct Rect {
    width: f64,
    height: f64,
}

struct Circle {
    radius: f64,
}

impl Shape for Rect {
    fn area(&self) -> f64 {
        self.width * self.height
    }
}

impl Shape for Circle {
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.radius * self.radius
    }
}

fn total_area(shapes: &[Box<dyn Shape>]) -> f64 {
    shapes.iter().map(|shape| shape.area()).sum()
}

fn main() {
    let shapes: Vec<Box<dyn Shape>> = vec![
        Box::new(Rect {
            width: 3.0,
            height: 4.0,
        }),
        Box::new(Circle { radius: 1.5 }),
    ];

    println!("总面积：{:.2}", total_area(&shapes));
}
```

`Box` 适合递归类型、 trait 对象和需要明确堆分配的场景。它不提供共享所有权，克隆 `Box<T>` 会克隆里面的值。

## `Rc<T>`：单线程里的多个所有者

`Rc<T>` 用引用计数记录所有者数量。`Rc::clone` 不复制底层数据，只把计数加一：

```rust
use std::rc::Rc;

fn main() {
    let shared = Rc::new(String::from("共享配置"));

    let a = Rc::clone(&shared);
    let b = Rc::clone(&shared);

    println!("{} / {} / {}", shared, a, b);
    println!("强引用数量：{}", Rc::strong_count(&shared));

    drop(a);
    println!("释放 a 之后：{}", Rc::strong_count(&shared));

    drop(b);
    println!("释放 b 之后：{}", Rc::strong_count(&shared));
}
```

最后一个强引用离开作用域时，里面的 `String` 才会被释放。`Rc<T>` 只能用于单线程；把它发到另一个线程，编译器会直接拒绝。跨线程共享所有权要用 `Arc<T>`。

![Box 与 Rc 的所有权差异](https://rusttutorial.org/zh-cn/diagrams/box-vs-rc.svg)

`Rc<T>` 只提供共享只读访问。想通过 `Rc` 修改内部值，需要把借用检查推迟到运行时，这就是 `RefCell` 的工作。

## `RefCell<T>`：运行时借用检查

`RefCell<T>` 把借用规则从编译期移到运行期。`borrow` 拿到只读借用，`borrow_mut` 拿到可变借用。违反规则时不会编译失败，程序会 panic。

```rust
use std::cell::RefCell;

fn main() {
    let value = RefCell::new(5);

    {
        let mut inner = value.borrow_mut();
        *inner += 1;
    }

    println!("{}", value.borrow());
}
```

借用守卫离开作用域后，借用才结束。下面这段代码会在运行时 panic，因为同一作用域里同时存在可变借用和只读借用：

```rust
use std::cell::RefCell;

fn main() {
    let value = RefCell::new(5);

    let first = value.borrow_mut();
    let second = value.borrow();

    println!("{} {}", first, second);
}
```

`RefCell` 适合图结构、观察者列表、缓存这类需要在共享引用后面修改数据的场景。它不能跨线程共享，也不应该用来绕开明显的所有权设计问题。

## `Rc<RefCell<T>>`：共享且可修改

`Rc` 提供多个所有者，`RefCell` 提供运行时可变借用。组合起来，多个部分可以持有同一份数据，并各自修改：

```rust
use std::cell::RefCell;
use std::rc::Rc;

fn main() {
    let list = Rc::new(RefCell::new(Vec::new()));

    let alice = Rc::clone(&list);
    let bob = Rc::clone(&list);

    alice.borrow_mut().push(String::from("牛奶"));
    bob.borrow_mut().push(String::from("面包"));

    println!("{:?}", list.borrow());
    println!("所有者数量：{}", Rc::strong_count(&list));
}
```

![Rc 与 RefCell 的组合](https://rusttutorial.org/zh-cn/diagrams/rc-refcell.svg)

这段代码能通过编译，但借用冲突仍然会在运行时暴露。把 `borrow_mut` 的结果保存在变量里，再调用 `borrow`，程序就会 panic。组合越灵活，越需要控制借用守卫的生命周期。

## `Weak<T>`：打破循环引用

两个 `Rc` 互相指向对方时，强引用计数永远不会归零，数据也就不会释放。`Weak<T>` 不增加强引用计数，适合保存父节点、缓存索引这类“观察”关系：

```rust
use std::rc::{Rc, Weak};

fn main() {
    let owner = Rc::new(String::from("缓存项"));
    let weak: Weak<String> = Rc::downgrade(&owner);

    println!("强引用：{}", Rc::strong_count(&owner));
    println!("弱引用：{}", Rc::weak_count(&owner));
    println!("还能访问：{}", weak.upgrade().is_some());

    drop(owner);
    println!("释放之后已失效：{}", weak.upgrade().is_none());
}
```

`Weak::upgrade` 返回 `Option<Rc<T>>`。值还在时得到 `Some`，最后一个强引用释放后得到 `None`。树结构里的父指针、事件监听器和缓存索引都适合用 `Weak` 保存。

跨线程场景对应 `Arc<T>` 和 `Weak<T>`，需要共享修改时再配合 `Mutex<T>` 或 `RwLock<T>`。并发和锁留到后面的文章。

## 常用 crate：先改 Cargo.toml

crate 是 Rust 的编译单元。库 crate 通过 `Cargo.toml` 引入，应用负责选择主程序和日志器等运行时配置。

```toml
[dependencies]
rand = "0.10"
regex = "1"
chrono = "0.4"
log = "0.4"
env_logger = "0.11"
```

也可以用 `cargo add` 写入依赖：

```bash
cargo add rand regex chrono log env_logger
```

版本号会随 crate 更新变化，`cargo add` 会选择当前兼容的最新版本。下面的示例按 `rand 0.10` 的 API 编写；旧教程里的 `thread_rng()`、`gen_range()` 已经改名。

| crate | 用途 | 常见入口 |
| --- | --- | --- |
| `rand` | 随机数、洗牌、抽样 | `rand::rng()`、`random_range` |
| `regex` | 正则匹配、捕获、替换 | `Regex::new`、`captures_iter` |
| `chrono` | 日期、时间、时区、格式化 | `Local::now()`、`NaiveDate` |
| `log` | 日志门面 | `info!`、`warn!`、`debug!` |
| `env_logger` | 终端日志实现 | `env_logger::init()`、`Builder` |

## rand：随机数与洗牌

`rand` 把随机数生成器和随机操作分开。只需要一个值时，可以直接用自由函数；需要连续取值时，先拿一个生成器：

```rust
use rand::rngs::StdRng;
use rand::seq::{IndexedRandom, SliceRandom};
use rand::{RngExt, SeedableRng};

fn main() {
    let mut rng = rand::rng();

    let roll: u32 = rng.random_range(1..=6);
    let pass: bool = rng.random_bool(0.8);

    let mut deck = vec!["A", "K", "Q", "J", "10"];
    deck.shuffle(&mut rng);

    let picked = deck.choose(&mut rng);

    println!("骰子：{roll}");
    println!("通过：{pass}");
    println!("牌堆：{deck:?}");
    println!("抽到：{picked:?}");

    let mut fixed = StdRng::seed_from_u64(2026);
    let sample: u32 = fixed.random_range(1..=100);
    println!("固定种子：{sample}");
}
```

`random_range(1..=6)` 包含 6，写成 `1..6` 只会得到 1 到 5。`random_bool(0.8)` 大约有 80% 的概率返回 `true`。

`shuffle` 来自 `SliceRandom`，`choose` 来自 `IndexedRandom`，`random_range`、`random_bool` 来自 `RngExt`。这些 trait 不在作用域里时，方法调用会报“找不到方法”。

`StdRng::seed_from_u64` 适合测试和可复现的实验。同一个种子会得到同一串结果，但不同 `rand` 版本的算法可能变化。密码、令牌和密钥不要用固定种子，也不要依赖普通随机数生成器，改用操作系统随机源或专门的密码学库。

## regex：把文本模式编译一次

`Regex::new` 返回 `Result`，因为模式可能写错。固定模式在程序里只编译一次，放进 `LazyLock` 之类的静态变量，循环里反复使用：

```rust
use regex::Regex;
use std::sync::LazyLock;

static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})").unwrap()
});

fn main() {
    let text = "release 2026-12-13, review 2026-12-15";

    for caps in DATE.captures_iter(text) {
        println!(
            "{}-{}-{}",
            &caps["year"], &caps["month"], &caps["day"]
        );
    }

    let changed = DATE.replace_all(text, "$day/$month/$year");
    println!("{changed}");
}
```

正则模式用原始字符串 `r"..."`，反斜杠不用写两遍。`captures_iter` 遍历每一个匹配，命名组用 `caps["year"]` 读取。`replace_all` 的替换文本里，`$day` 会插入对应组的内容。

`regex` 不支持环视和反向引用。它用这个取舍换取线性时间的匹配保证，模式或文本来自用户时也不容易掉进灾难性回溯。需要这些特性时，可以看 `fancy-regex`，但要接受性能边界。

## chrono：日期、时间与时区

标准库的 `Instant` 用来测耗时，`SystemTime` 用来读系统时钟。日历、月份、时区和格式化交给 `chrono`：

```rust
use chrono::{Datelike, Local, NaiveDate, TimeDelta};

fn main() {
    let now = Local::now();
    println!("现在：{}", now.format("%Y-%m-%d %H:%M:%S"));

    let date = NaiveDate::from_ymd_opt(2026, 12, 13).unwrap();
    println!("日期：{date}，星期：{}", date.weekday());

    let deadline = date + TimeDelta::days(30);
    println!("30 天后：{deadline}");

    let parsed = NaiveDate::parse_from_str("2027-01-05", "%Y-%m-%d").unwrap();
    println!("解析：{parsed}");
}
```

`NaiveDate` 不带时区，适合“日历上的某一天”。`Local::now()` 和 `Utc::now()` 返回带时区的时刻。`from_ymd_opt` 返回 `Option`，`parse_from_str` 返回 `Result`，因为 2 月 30 日、13 月这类输入并不存在。

格式模板里，`%Y` 是年，`%m` 是月，`%d` 是日，`%H` 是小时，`%M` 是分钟，`%S` 是秒。`%A` 和 `%B` 输出英文星期与月份，`chrono` 默认不做本地化。

在业务函数里，尽量把“现在”作为参数传进去，只在程序入口调用一次 `Local::now()`。这样测试可以固定日期，结果也不会每天变化。

## log：库写日志，应用装日志器

`log` 提供 `error!`、`warn!`、`info!`、`debug!`、`trace!` 五个宏。它只负责发出日志，不负责显示。应用启动时安装日志器，常见组合是 `log` 加 `env_logger`：

```rust
use env_logger::Env;
use log::{debug, info, warn};

fn main() {
    env_logger::Builder::from_env(Env::default().default_filter_or("info"))
        .format_timestamp_secs()
        .init();

    info!("服务启动");
    debug!("这条默认看不到，设置 RUST_LOG=debug 才会出现");
    warn!("磁盘空间接近上限");
}
```

`env_logger` 默认只显示 error，`Builder` 里的 `default_filter_or("info")` 把默认级别调到 info。运行时可以用环境变量覆盖：

```bash
RUST_LOG=debug cargo run
RUST_LOG=info,my_app::db=trace cargo run
```

PowerShell 里的写法：

```powershell
$env:RUST_LOG="debug"; cargo run
```

日志默认写入 stderr，程序正常输出仍然留在 stdout。库 crate 只使用宏，不要在库里调用 `init()`；日志器由最终应用安装，并且只调用一次。异步服务需要 span 和结构化字段时，再看 `tracing` 与 `tracing-subscriber`。

## 组合示例：生成带日期的任务编号

把随机数、日期和日志放进一个小程序，几个 crate 的配合方式会更直观：

```rust
use chrono::Local;
use log::{info, warn};
use rand::RngExt;

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info"))
        .format_timestamp_secs()
        .init();

    let mut rng = rand::rng();
    let id: u32 = rng.random_range(1000..=9999);
    let now = Local::now();

    info!("生成任务编号：{id}，日期：{}", now.format("%Y-%m-%d"));

    if id % 10 == 0 {
        warn!("编号进入保留段：{id}");
    }

    println!("TASK-{}-{id}", now.format("%Y%m%d"));
}
```

这个程序只依赖标准库和已经加入的 crate。日期、随机数和日志各自负责一件事，组合时不需要把它们塞进同一个大函数。

## 选择和边界

- 递归类型、trait 对象和明确的堆分配用 `Box<T>`。需要多个所有者时再考虑 `Rc<T>`。
- `Rc<T>` 只适用于单线程。跨线程用 `Arc<T>`，共享修改再配 `Mutex<T>` 或 `RwLock<T>`。
- `RefCell<T>` 把借用检查推到运行时，冲突会 panic。借用守卫不要跨逻辑边界长期持有。
- 父指针、缓存索引和监听器用 `Weak<T>`，避免 `Rc` 循环导致内存不释放。
- 正则只编译一次，用户输入的模式要处理 `Regex::new` 的错误。
- 日期函数尽量接收日期参数，不要在业务逻辑深处反复读取当前时间。
- 库只发日志，应用安装日志器；日志写入 stderr，正常结果写入 stdout。
- 每增加一个 crate，编译时间和依赖面都会变大。标准库能覆盖的需求，不必急着引入第三方库。

智能指针解决的是所有权形状的问题，crate 解决的是标准库没有覆盖的能力。两者都需要清楚边界：`Rc` 只覆盖单线程，`RefCell` 的灵活访问有运行时代价，第三方库也会增加依赖面。把这些边界写进代码，后面的并发、网络和工程化才有稳定的基础。

## 相关链接

- [Rust 官方文档：智能指针](https://doc.rust-lang.org/book/ch15-00-smart-pointers.html)
