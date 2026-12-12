---
title: "Rust 的常用类型与集合"
date: 2026-12-18T10:00:00+08:00
description: "把 Rust 日常写代码最常用的元组、数组、Vec、切片、HashMap、HashSet、VecDeque、BinaryHeap、排序、结构体、枚举，以及随机数、正则、日期时间和日志串起来。"
cover: "https://img.liuranblog.top/file/post_11.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "标准库", "集合类型"]
series: ["Rust语言初步"]
reprint: false
---

前一篇把函数、`match`、循环和闭包过了一遍。这篇换到数据这一侧：一段数据放在什么类型里，什么时候用数组，什么时候用 `Vec`，按键查东西该不该上 `HashMap`，以及怎么用结构体和枚举把字段与状态收进类型里。随机数、正则、日期和日志这几样日常工具也一起放进来，几乎每个项目都会碰到。

## 先选容器

Rust 标准库里的容器不少，名字也都比较直白。先按用途分一遍，后面再逐个展开。

| 需求 | 常用类型 | 特点 |
| --- | --- | --- |
| 固定长度、元素类型相同 | `[T; N]` | 长度是类型的一部分，放在栈上 |
| 可增长的同类型列表 | `Vec<T>` | 最常用的列表，按位置访问 |
| 借用一段连续数据 | `&[T]`、`&mut [T]` | 不复制，函数参数很常见 |
| 临时组合几个不同类型的值 | `(A, B, C)` | 字段没有名字，适合短生命周期 |
| 按键查值 | `HashMap<K, V>` | 查找快，遍历顺序不固定 |
| 去重、判断存在 | `HashSet<T>` | 每个值只保留一份 |
| 两端进出 | `VecDeque<T>` | 队列、滑动窗口 |
| 每次取最大或最高优先级 | `BinaryHeap<T>` | 优先队列 |
| 键保持有序 | `BTreeMap<K, V>`、`BTreeSet<T>` | 遍历顺序稳定 |
| 有名字的记录 | `struct` | 字段有名字，可以挂方法 |
| 多个固定选项之一 | `enum` | 每个变体可以携带不同数据 |

日常代码里，`Vec`、`HashMap`、`struct` 和 `enum` 的出现频率最高。数组、切片、`VecDeque` 和 `BinaryHeap` 用在对内存布局或操作位置有明确要求的地方。

## 元组：临时打包几个值

元组适合把几个相关的值临时放在一起，元素类型可以不同。

```rust
fn min_max(values: &[i32]) -> (i32, i32) {
    let min = *values.iter().min().unwrap();
    let max = *values.iter().max().unwrap();
    (min, max)
}

fn main() {
    let stats = min_max(&[4, 8, 1, 9, 3]);
    let (min, max) = stats;
    println!("min={min}, max={max}");
}
```

`stats.0` 和 `stats.1` 按位置访问，`let (min, max) = stats` 一次拆开。函数只能声明一个返回类型，返回两个值时用元组很顺手。

这里假设调用方传入非空切片。空切片上调用 `min()`、`max()` 会得到 `None`，`unwrap()` 会直接 `panic`。

元组没有字段名。字段一多，`.0`、`.1`、`.2` 很快就会看不懂，这时候应该换成结构体。`()` 是空元组，也叫单元类型，函数没有有意义的返回值时就返回它。

## 数组：长度写在类型里

数组的长度固定，元素类型必须相同。`[i32; 5]` 读作“5 个 `i32`”，长度是类型的一部分，`[i32; 5]` 和 `[i32; 3]` 是两种不同的类型。

```rust
fn main() {
    let week = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
    let zeros = [0u8; 4];
    let grid = [[1, 2, 3], [4, 5, 6]];

    println!("{}", week[0]);
    println!("{}", grid[1][2]);
    println!("{}", zeros.len());
}
```

`[0u8; 4]` 用同一个值填满数组。二维数组的类型写成 `[[i32; 3]; 2]`，表示 2 行、每行 3 个元素，索引用 `grid[行][列]`。

数组的长度在编译期确定，通常直接放在栈上。越界访问会在运行时触发 `panic`，Rust 不会像 C 那样悄悄读到数组后面的内存。长度需要变化时，换 `Vec`。

## Vec：运行时可增长的列表

`Vec<T>` 是日常代码里最常用的列表。`vec![]` 用一组初始值创建，`Vec::new()` 创建空列表，`push` 往末尾加，`pop` 从末尾取。

```rust
fn main() {
    let mut scores = vec![72, 95, 64, 88];

    scores.push(91);
    scores.retain(|score| *score >= 70);

    let third = scores.get(2);
    println!("len={}, third={third:?}", scores.len());

    if let Some(last) = scores.pop() {
        println!("last={last}");
    }
}
```

`vec[i]` 越界会 `panic`，`vec.get(i)` 返回 `Option<&T>`，索引不存在时给 `None`。不确定索引是否有效时用 `get`。

`Vec` 同时维护长度和容量。`len()` 是当前元素个数，`capacity()` 是已经分配的空间。元素数量超过容量时，`Vec` 会重新分配一块更大的内存，把旧元素搬过去。扩容有成本，能提前估算大小时可以用 `Vec::with_capacity`。

![Rust Vec 的容量与长度：元素连续存放，扩容时重新分配并搬移](https://rusttutorial.org/zh-cn/diagrams/vec-growth.svg)

*图：`Vec` 的 `len` 是已用元素数，`capacity` 是当前分配的空间；容量不够时会重新分配并搬移元素。*

持有 `Vec` 元素的引用时不能同时 `push`。扩容可能搬走整块内存，旧引用会失效，借用检查器会直接拦下这种代码。

## 切片：借用一段连续数据

切片是对数组或 `Vec` 中一段连续元素的借用，类型是 `&[T]` 或 `&mut [T]`。它不拥有数据，也不复制数据。

```rust
fn average(values: &[f64]) -> f64 {
    let sum: f64 = values.iter().sum();
    sum / values.len() as f64
}

fn main() {
    let samples = [21.5, 22.0, 19.5];
    let owned = vec![18.0, 20.0, 24.0];

    println!("{:.2}", average(&samples));
    println!("{:.2}", average(&owned));

    let text = "hello world";
    let first = &text[..5];
    println!("{first}");
}
```

`&samples` 和 `&owned` 都能传给 `&[f64]` 参数。函数接收切片，就能同时处理数组和 `Vec`，调用方不需要先转成同一种类型。

范围是左闭右开：`&values[1..4]` 取索引 1、2、3，不包含 4。`&values[..3]` 从开头取到索引 3 之前，`&values[2..]` 从索引 2 取到末尾。

字符串切片 `&str` 也是切片，范围按字节计算。一个汉字在 UTF-8 里通常占 3 个字节，切在汉字中间会 `panic`。处理中文文本时，按字符索引用 `chars()`，不要直接按字节随便切。

## HashMap：按键查值

`HashMap<K, V>` 存键值对，按键查找，不按位置查找。它不在预导入模块里，需要先 `use std::collections::HashMap;`。

```rust
use std::collections::HashMap;

fn main() {
    let text = "rust has ownership rust has borrowing rust is fast";
    let mut counts = HashMap::new();

    for word in text.split_whitespace() {
        *counts.entry(word).or_insert(0) += 1;
    }

    let mut rows: Vec<_> = counts.into_iter().collect();
    rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));

    for (word, count) in rows {
        println!("{word}: {count}");
    }
}
```

`insert` 会覆盖同键的旧值，`get` 返回 `Option<&V>`。计数的标准写法是 `entry(key).or_insert(0)`，键不存在时插入 0，存在时直接拿到可变引用，再解引用加一。

`HashMap` 的遍历顺序不固定。每次运行、不同版本、不同容量下都可能不同。需要稳定输出时，把键值对收集到 `Vec` 里排序，或者改用 `BTreeMap`。

![Rust HashMap 按键查找：哈希把键映射到桶，再比较键是否相等](https://rusttutorial.org/zh-cn/diagrams/hashmap-lookup.svg)

*图：`HashMap` 先计算键的哈希定位桶，再用 `Eq` 比较键；自定义键类型需要实现 `Eq + Hash`。*

键类型必须实现 `Eq` 和 `Hash`。`String`、整数、`&str` 都可以直接当键。自己的结构体要放进 `HashMap` 或 `HashSet`，就在结构体上派生 `PartialEq`、`Eq` 和 `Hash`。

## HashSet：去重和集合运算

`HashSet<T>` 只保存不重复的值。`insert` 返回 `bool`，插入成功是 `true`，值已经存在是 `false`。`contains` 判断存在，`remove` 删除。

```rust
use std::collections::HashSet;

fn main() {
    let visits = vec![3, 1, 3, 2, 1, 5, 2];
    let mut seen = HashSet::new();
    let mut unique = Vec::new();

    for visit in visits {
        if seen.insert(visit) {
            unique.push(visit);
        }
    }

    println!("{unique:?}");

    let a: HashSet<_> = [1, 2, 3].into_iter().collect();
    let b: HashSet<_> = [3, 4].into_iter().collect();
    let both: Vec<_> = a.intersection(&b).copied().collect();
    println!("{both:?}");
}
```

`seen.insert(visit)` 在插入的同时回答“这个值以前出现过吗”，重复值不会进入 `unique`，原列表的顺序保留下来。这个写法比先 `contains` 再 `insert` 少一次查找。

集合运算有 `union`、`intersection`、`difference` 和 `symmetric_difference`。它们返回迭代器，需要收集到 `Vec` 才能打印或继续排序。`HashSet` 同样不保证顺序，输出前先排序。

需要有序集合时用 `BTreeSet`，需要有序键值表时用 `BTreeMap`。它们的操作通常比哈希版本慢一点，换来稳定的遍历顺序和范围查询。

## VecDeque 与 BinaryHeap：队列和优先队列

`Vec` 可以用 `remove(0)` 从头部删除元素，但后面的元素都要往前挪，列表一长就很慢。`VecDeque` 用环形缓冲区，两端进出都是常数时间。

```rust
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

fn main() {
    let mut jobs = VecDeque::from(vec!["build", "test"]);
    jobs.push_back("deploy");
    jobs.push_front("hotfix");

    while let Some(job) = jobs.pop_front() {
        println!("{job}");
    }

    let mut top = BinaryHeap::new();
    for score in [72, 95, 88, 91, 99] {
        top.push(Reverse(score));
        if top.len() > 3 {
            top.pop();
        }
    }

    let best: Vec<_> = top
        .into_sorted_vec()
        .into_iter()
        .map(|Reverse(score)| score)
        .collect();
    println!("{best:?}");
}
```

`VecDeque` 的常用方法是 `push_back`、`push_front`、`pop_back`、`pop_front`，`front` 和 `back` 只查看不取走。用 `while let Some(job) = queue.pop_front()` 可以一直处理到队列为空。

`BinaryHeap` 是最大堆，`pop` 每次给当前最大的元素。需要最小堆时把元素包进 `std::cmp::Reverse`，比较顺序就反过来了。上面保留前 3 名用的就是一个小顶堆：堆里超过 3 个元素就扔掉最小的，最后留下最大的 3 个。

`BinaryHeap` 只保证堆顶是最大或最小，内部元素没有整体排好。需要完整有序结果时用 `into_sorted_vec`，或者把元素取出来再排序。

## 排序：把比较规则写清楚

切片和 `Vec` 自带排序方法。`sort` 是稳定排序，相等元素的相对顺序保持不变；`sort_unstable` 通常更快，不保证相等元素的顺序。

```rust
#[derive(Debug)]
struct Player {
    name: &'static str,
    score: u32,
}

fn main() {
    let mut players = vec![
        Player { name: "Lin", score: 88 },
        Player { name: "Mia", score: 95 },
        Player { name: "Kai", score: 88 },
    ];

    players.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.name.cmp(b.name)));
    for player in &players {
        println!("{:?}", player);
    }

    let mut prices = vec![2.5, 0.99, 10.0];
    prices.sort_by(|a, b| a.total_cmp(b));
    println!("{prices:?}");
}
```

`sort_by` 接收一个比较闭包，返回 `Ordering`。`b.score.cmp(&a.score)` 把分数从高到低排，`then_with` 只在分数相等时比较名字。按单个字段排序可以用 `sort_by_key`，键需要返回拥有所有权的值。

浮点数没有实现 `Ord`，因为 `NaN` 和任何值都不相等，连自己也不相等。`sort()` 不能直接用在 `Vec<f64>` 上，用 `sort_by(|a, b| a.total_cmp(b))`，或者确定没有 `NaN` 时用 `partial_cmp(...).unwrap()`。

`dedup()` 只删除相邻的重复元素，先去重再排序会漏掉不相邻的重复项。正确顺序是先排序，再 `dedup`。`binary_search` 只能用在已经排好序的切片上，找到返回 `Ok(index)`，找不到返回 `Err(插入位置)`。

## 结构体与枚举：把数据建模成类型

结构体把有名字的字段组合成一个类型。字段多、需要在不同函数之间传递时，结构体比元组清楚得多。

```rust
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct User {
    id: u32,
    name: String,
}

impl User {
    fn new(id: u32, name: &str) -> Self {
        Self {
            id,
            name: name.to_string(),
        }
    }
}

fn main() {
    let user = User::new(7, "Ada");
    println!("{}: {}", user.id, user.name);
}
```

`impl` 块里可以加方法，`&self` 表示借用当前实例。`new` 是普通关联函数，用 `User::new(...)` 调用。`#[derive(...)]` 让编译器生成常用实现：`Debug` 支持 `{:?}` 打印，`Clone` 支持复制，`PartialEq` 和 `Eq` 支持相等比较，`Hash` 让类型能作为 `HashMap` 的键或放进 `HashSet`。

枚举表示“多个固定选项之一”，每个变体可以携带自己的数据。

```rust
#[derive(Debug)]
enum Event {
    Login { user_id: u32 },
    Logout(u32),
    Message { from: u32, text: String },
}

fn describe(event: &Event) -> String {
    match event {
        Event::Login { user_id } => format!("用户 {user_id} 登录"),
        Event::Logout(user_id) => format!("用户 {user_id} 退出"),
        Event::Message { from, text } => format!("用户 {from} 发来：{text}"),
    }
}

fn main() {
    let events = [
        Event::Login { user_id: 7 },
        Event::Message {
            from: 7,
            text: String::from("hello"),
        },
        Event::Logout(7),
    ];

    for event in &events {
        println!("{}", describe(event));
    }
}
```

`match` 会检查所有变体，少写一个分支就编译不过。变体里的字段在 `match` 分支里直接绑定成变量，不需要额外拆包。`Option<T>` 和 `Result<T, E>` 也是枚举，`Some`、`None`、`Ok`、`Err` 都是普通的变体。

![Rust 枚举的变体可以携带不同类型的数据](https://rusttutorial.org/zh-cn/diagrams/enum-variants.svg)

*图：不同变体可以带不同字段，`match` 负责把数据取出来并保证每个变体都被处理。*

## 随机数：rand 0.10

Rust 标准库没有随机数生成器，常用 `rand` crate。新版 API 和很多旧教程里的写法不一样，`thread_rng()`、`gen_range()` 已经换成了 `rand::rng()`、`random_range()`。

```toml
[dependencies]
rand = "0.10"
```

```rust
use rand::seq::{IndexedRandom, SliceRandom};
use rand::RngExt;

fn main() {
    let mut rng = rand::rng();

    let dice: u32 = rand::random_range(1..=6);
    let lucky = rng.random_bool(0.1);

    let mut deck = vec!["A", "K", "Q", "J"];
    deck.shuffle(&mut rng);
    let pick = deck.choose(&mut rng);

    println!("dice={dice}, lucky={lucky}, pick={pick:?}");
}
```

`random_range(1..=6)` 包含 6，`1..6` 只到 5。`random_bool(0.1)` 大约有 10% 的概率返回 `true`。`shuffle` 原地打乱切片，`choose` 随机选一个元素并返回 `Option`，空切片得到 `None`。

需要可复现的随机结果时用带种子的生成器：

```rust
use rand::{RngExt, SeedableRng};
use rand::rngs::StdRng;

fn main() {
    let mut rng = StdRng::seed_from_u64(2026);
    let n: u32 = rng.random_range(1..=100);
    println!("{n}");
}
```

同一个种子会得到同一串结果，适合测试和回放。密码、令牌、密钥不要用固定种子，也不要把 `rand::rng()` 当成密码学安全的保证；高风险场景直接用操作系统随机源或专门的密码学库。

## 正则：regex

固定文本用 `contains`、`split`、`find` 就够了。需要匹配某种“形状”时用 `regex` crate。

```toml
[dependencies]
regex = "1"
```

```rust
use regex::Regex;
use std::sync::LazyLock;

static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})").unwrap()
});

fn main() {
    let text = "release 2026-12-18, preview 2026-12-15";

    for caps in DATE.captures_iter(text) {
        println!("{}-{}-{}", &caps["year"], &caps["month"], &caps["day"]);
    }

    println!("{}", DATE.replace_all(text, "$day/$month/$year"));
}
```

模式用原始字符串 `r"..."`，反斜杠不用写两遍。`Regex::new` 返回 `Result`，模式写错时给出具体位置和原因。`is_match` 只回答有没有匹配，`find` 返回第一个匹配，`find_iter` 遍历全部匹配，`captures` 和 `captures_iter` 读取捕获组。

正则的编译成本不低，不要放进循环。模式固定时放进 `LazyLock`，程序运行期间只编译一次。`regex` crate 不支持环视和反向引用，换来的是匹配时间与文本长度成正比，不会出现灾难性回溯。

## 日期与时间：std::time 和 chrono

标准库的 `std::time` 负责测量经过的时间，不处理日历。`Instant` 用来计时，`Duration` 表示一段时间，`SystemTime` 用 Unix 时间戳表示现实时间。

```rust
use std::time::{Duration, Instant};

fn main() {
    let start = Instant::now();
    let mut total: u64 = 0;
    for i in 0..1_000_000 {
        total += i;
    }
    let elapsed = start.elapsed();
    println!("total={total}, {} ms", elapsed.as_millis());
    println!("under 1s: {}", elapsed < Duration::from_secs(1));
}
```

日历日期用 `chrono`。`NaiveDate`、`NaiveTime`、`NaiveDateTime` 不带时区，`DateTime<Utc>`、`DateTime<Local>` 带时区。日常业务里的“到期日”“生日”多用 `NaiveDate`，日志和跨时区数据多用带时区的类型。

```toml
[dependencies]
chrono = "0.4"
```

```rust
use chrono::{Datelike, Days, Local, NaiveDate};

fn main() {
    let today = Local::now().date_naive();
    let deadline = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let days_left = (deadline - today).num_days();

    println!("today={today}, weekday={:?}", today.weekday());
    println!("days_left={days_left}");

    let next_week = today.checked_add_days(Days::new(7)).unwrap();
    println!("next_week={next_week}");
}
```

`from_ymd_opt` 返回 `Option`，2 月 30 日这种不存在的日期会得到 `None`。`format("%Y-%m-%d")` 格式化，`parse_from_str` 解析。`checked_add_days` 和 `checked_add_months` 处理跨月、闰年这些边界，月份溢出时会取该月最后一个有效日期。

`chrono` 的 `%A`、`%B` 输出英文星期和月份，它默认不做本地化。中文界面需要自己映射，或者换带本地化能力的日期库。

## 日志：log 与 env_logger

`println!` 适合输出程序结果，不适合当日志。日志需要级别、来源、可开关，默认还应该写到 `stderr`，避免和程序真正的输出混在一起。

小型命令行工具用 `log` 加 `env_logger` 就够了。

```toml
[dependencies]
log = "0.4"
env_logger = "0.11"
```

```rust
use log::{debug, info, warn};

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    info!("application starting");
    let port = 8080;
    debug!("port={port}");

    if port < 1024 {
        warn!("privileged port");
    }
}
```

`log` 提供 `error!`、`warn!`、`info!`、`debug!`、`trace!` 五个宏，真正把日志写出来的是日志器。`env_logger::init()` 在 `main` 开头调用一次，`RUST_LOG=debug` 可以临时打开调试日志，`RUST_LOG=my_app=trace` 可以只打开某个 crate 的日志。

库 crate 只使用日志宏，不要在库里调用 `init()`。日志器由最终应用选择，库不应该替调用方决定输出格式和目的地。

异步服务、Web 服务、需要按请求串起多条日志时，用 `tracing`。它给日志加结构化字段和 span，`#[instrument]` 可以给函数自动加一层调用上下文。小工具用 `log`，服务端用 `tracing`，这个分界比较实用。

## 放在一起：统计错误日志

把正则、日期、`HashMap`、排序和日志放在一个小程序里。输入是一段日志文本，输出是每天的错误数量。

```rust
use chrono::NaiveDate;
use regex::Regex;
use std::collections::HashMap;
use std::sync::LazyLock;

static LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?<date>\d{4}-\d{2}-\d{2}) (?<time>\d{2}:\d{2}:\d{2}) (?<level>[A-Z]+) +(?<msg>.*)$")
        .unwrap()
});

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    let log = "\
2026-12-16 09:12:03 INFO started
2026-12-16 09:15:44 ERROR db timeout
2026-12-17 10:02:10 WARN disk 91% full
2026-12-17 10:05:00 ERROR cache miss";

    let mut errors: HashMap<NaiveDate, u32> = HashMap::new();

    for line in log.lines() {
        let Some(caps) = LINE.captures(line) else {
            continue;
        };

        if &caps["level"] != "ERROR" {
            continue;
        }

        let date = NaiveDate::parse_from_str(&caps["date"], "%Y-%m-%d").unwrap();
        *errors.entry(date).or_insert(0) += 1;
    }

    let mut rows: Vec<_> = errors.into_iter().collect();
    rows.sort_by_key(|(date, _)| *date);

    for (date, count) in rows {
        println!("{date}: {count}");
    }

    log::info!("report done");
}
```

`LINE` 只编译一次，`captures` 负责拆出日期、时间、级别和消息。`NaiveDate` 实现 `Ord`，可以直接按日期排序。`HashMap` 负责累加，`Vec` 负责输出前排序。日志走 `stderr`，报表走 `stdout`，两者不会混在一起。

这段程序还能继续扩展：从文件逐行读取、把结果写成 JSON、按级别过滤、用 `VecDeque` 保留最近 N 条错误。容器和工具 crate 的组合方式基本就是这样。

## 几个容易踩的点

- `Vec` 的 `vec[i]` 越界会 `panic`，索引不可靠时用 `get`。
- `HashMap` 和 `HashSet` 的遍历顺序不固定，输出前先排序，或者换 `BTreeMap`、`BTreeSet`。
- 自定义类型放进 `HashSet` 或作为 `HashMap` 的键，需要 `Eq + Hash`；放进 `BTreeSet` 需要 `Ord`。
- 浮点数排序用 `total_cmp`，不要直接 `sort()`。
- `dedup()` 只处理相邻重复项，先排序再调用。
- 正则只编译一次，不要放进循环。
- 日志器只在 `main` 初始化一次，库代码不要初始化。
- 字符串切片按字节算，中文文本不要随手切。
- `rand` 0.10 的 `rand::rng()` 和 `random_range()` 与旧版 API 不同，旧代码里的 `thread_rng()` 和 `gen_range()` 会编译失败。

## 写在最后

数据形状先定清楚，容器就好选了。固定长度用数组，需要增长用 `Vec`，借用一段用切片，按键查值用 `HashMap`，去重和判断存在用 `HashSet`，两端进出用 `VecDeque`，按优先级取用 `BinaryHeap`。字段有名字、需要挂方法时用结构体，多个固定选项之一用枚举。

随机数、正则、日期和日志属于外围工具，真正写项目时几乎都会用到。把它们和容器放在一起练一遍，比单独背 API 更容易记住什么时候该用哪个。

## 相关链接

- [Rust 官方文档](https://rust-lang.org/zh-CN/learn/)
