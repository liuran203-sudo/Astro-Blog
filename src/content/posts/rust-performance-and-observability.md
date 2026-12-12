---
title: "性能、基准与可观测性"
date: 2027-02-16T10:00:00+08:00
description: "从 release profile、Criterion 基准和 perf/flamegraph 采样，到 tracing 的 span、结构化日志与指标，把性能工作做成可验证的闭环。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "性能", "基准测试", "tracing", "可观测性", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

性能优化最容易犯的错，是凭直觉改代码。把 `Vec` 换成 `SmallVec`、把 `clone` 换成 `Rc`、把 `String` 换成 `&str`，如果没有测量，可能只是把开销挪到了另一个地方。

这一篇按“测量、定位、修改、验证”的顺序走：release profile 决定编译器怎样优化，基准和采样找到热点，`tracing` 把运行时状态留下来。

## release profile 先配对

`cargo build` 默认是 dev profile，`opt-level = 0`，还带溢出检查和调试断言。用它测性能没有意义。发布构建至少要用：

```toml
[profile.release]
opt-level = 3
lto = "thin"
codegen-units = 1
debug = 1
strip = "none"
```

几个选项的取舍：

- `opt-level = 3` 是常规优化；追求体积可以用 `"s"` 或 `"z"`。
- `lto = "thin"` 做跨 crate 的轻量内联，编译时间比 `"fat"` 短；`"fat"` 适合最终发布，但链接更慢。
- `codegen-units = 1` 让 LLVM 在更大的单位里优化，通常更快，编译时间更长。
- `debug = 1` 保留行号信息，采样工具才能把地址映射回源码；`debug = 2` 保留更多类型信息。
- `strip = "none"` 不剥离符号，方便 `perf`、`samply`、`flamegraph` 看到函数名。

`panic = "abort"` 能减小二进制、少一层展开逻辑，但会改变行为：`catch_unwind` 不再捕获 panic，测试和某些库会受影响。需要保留 unwind 时不要开。

`target-cpu=native` 可以启用本机指令集，但产物不再能随便拿到别的机器上跑。发布到未知 CPU 时用基线目标，或者按部署环境分别构建。

这些选项只影响优化，不替代测量。改 profile 后要重新跑基准，确认收益不是编译噪声。

## 先用 `Instant` 做粗测

写基准之前，先确认代码真的被优化器保留了。`std::hint::black_box` 可以阻止编译器把整段计算折叠掉：

```rust
use std::hint::black_box;
use std::time::{Duration, Instant};

fn work(input: &[u64]) -> u64 {
    input.iter().map(|x| x.wrapping_mul(31)).sum()
}

fn bench(label: &str, mut f: impl FnMut() -> u64) -> Duration {
    for _ in 0..10 {
        black_box(f());
    }

    let start = Instant::now();
    for _ in 0..100 {
        black_box(f());
    }
    let elapsed = start.elapsed();

    println!("{label}: {:?}/iter", elapsed / 100);
    elapsed
}

fn main() {
    let data: Vec<u64> = (0..10_000).collect();
    bench("work", || work(black_box(&data)));
}
```

这段代码做了预热，跑 100 次取平均，并把结果交给 `black_box`。它适合快速比较两个实现的量级，不适合写进 CI 做回归。

`Instant` 粗测的噪声来源很多：CPU 频率变化、后台进程、内存分配、首次访问缺页。单次结果刚出现 5% 的差异，不能说明优化有效。要判断稳定差异，用 Criterion。

## Criterion：统计意义上的基准

Criterion 会做预热、多次采样、离群值处理和置信区间，还能保存基线做前后对比。

`Cargo.toml`：

```toml
[dev-dependencies]
criterion = { version = "0.5", features = ["html_reports"] }

[[bench]]
name = "parse"
harness = false
```

`benches/parse.rs`：

```rust
use criterion::{black_box, criterion_group, criterion_main, Criterion};

fn parse(input: &str) -> usize {
    input.split(',').count()
}

fn bench_parse(c: &mut Criterion) {
    let input = "a,b,c".repeat(1000);

    c.bench_function("parse", |b| {
        b.iter(|| parse(black_box(&input)));
    });
}

criterion_group!(benches, bench_parse);
criterion_main!(benches);
```

运行：

```bash
cargo bench
cargo bench -- --save-baseline before
# 修改代码后
cargo bench -- --baseline before
```

报告在 `target/criterion/`，带 HTML 图表。`--save-baseline` 和 `--baseline` 能把“优化前”和“优化后”放在同一张图里，避免只凭一次运行下结论。

基准函数里不要包含测试框架的初始化、文件读取或网络请求。需要这些前置条件时，在 `b.iter` 外面准备好，循环里只跑被测逻辑。

## 采样：找到真正的热点

基准告诉你“这段代码多快”，采样告诉你“时间花在哪”。Linux 上用 `perf`：

```bash
perf record -g ./target/release/my_app
perf report
```

`-g` 采集调用栈。看不了符号时，检查二进制是否带调试信息、是否被 strip，以及 `perf_event_paranoid` 权限。

跨平台的火焰图工具：

```bash
cargo install flamegraph
cargo flamegraph --release
```

macOS 上可以用 Instruments，Windows 上可以用 WPA 或 `samply`。`samply record ./target/release/my_app` 会打开 Firefox Profiler，能看时间轴和调用树。

Rust 生态里还有 `pprof` crate，可以在进程内采样 CPU，把 profile 写成 protobuf，适合长时间运行的服务。异步程序还可以用 `tokio-console` 看任务数量、轮询耗时和阻塞点，但它需要先在代码里接入 `console-subscriber`。

采样要在 release 构建上做，且保留调试信息。debug 构建里的边界检查、溢出检查和未优化代码会扭曲热点分布。

## 分配与 I/O

很多“CPU 慢”最后是分配和系统调用。先用 `heaptrack`、DHAT、`dhat` crate 或 `valgrind --tool=massif` 看分配次数和峰值，再决定要不要换容器。

读文件时用 `BufReader` 减少系统调用：

```rust
use std::io::{self, BufRead};

fn count_lines<R: BufRead>(reader: R) -> io::Result<usize> {
    let mut count = 0;
    for line in reader.lines() {
        line?;
        count += 1;
    }
    Ok(count)
}

fn main() {
    let data = b"alpha\nbeta\n";
    assert_eq!(count_lines(&data[..]).unwrap(), 2);
}
```

`BufReader` 把多次小读合并成块读。写文件用 `BufWriter`，并在结束前 `flush`。已知输出大小时，`Vec::with_capacity`、`String::with_capacity` 能减少扩容和搬移。

热循环里避免这些操作：

- `format!` 拼接日志或错误信息。
- 每次迭代都 `clone` 大对象。
- 用 `Vec::new()` 后反复 `push` 未知数量的元素。
- 在循环里调用 `std::env::var`、读配置、打开文件。
- 用 `Box<dyn Trait>` 做本来可以静态分发的调用。

不是所有分配都要消除。分配次数少、对象小的时候，优化收益可能低于代码复杂度。先看 profile，再决定。

## `tracing`：把运行时状态留下来

`println!` 和 `log` 只能给出一行文本。`tracing` 增加了 span、结构化字段和异步上下文：

```rust
use tracing::{info, info_span};

fn parse(input: &str) -> usize {
    let span = info_span!("parse", bytes = input.len());
    let _guard = span.enter();
    info!("parsing input");
    input.split(',').count()
}

fn main() {
    assert_eq!(parse("a,b,c"), 3);
}
```

`info_span!` 创建一个带字段的 span，`_guard` 在作用域结束时关闭它。字段是结构化的，后面可以按 `bytes` 过滤、聚合，不需要从字符串里正则提取。

初始化 subscriber：

```toml
[dependencies]
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
```

```rust
fn init_tracing() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .json()
        .init();
}
```

`EnvFilter` 读取 `RUST_LOG`，比如 `RUST_LOG=info,my_crate=debug`。`json()` 输出 JSON 行，适合日志采集；本地开发可以去掉它，用人类可读格式。

`#[instrument]` 自动为函数创建 span，并把参数记录成字段：

```rust
use tracing::instrument;

#[instrument(skip(payload), fields(len = payload.len()))]
fn parse(payload: &str) -> usize {
    payload.split(',').count()
}
```

`skip(payload)` 避免把整个请求体写进日志，`fields(len = ...)` 只保留长度。生产环境不要默认记录密码、token、完整请求体。

异步代码里，span 要跨 `await` 持有：

```rust
use tracing::Instrument;

async fn handle(id: u64) {
    let span = tracing::info_span!("handle", id);
    async move {
        // 异步工作
    }
    .instrument(span)
    .await;
}
```

直接 `span.enter()` 后跨 `await` 会把 guard 带进另一个任务，容易串上下文。用 `Instrument::instrument` 把 span 绑定到 future 上。

## 指标：不要只靠日志

日志适合离散事件，指标适合聚合趋势。一个 HTTP 服务至少关心：

- 请求数、错误数、状态码分布。
- 延迟的 p50、p95、p99，不要只看平均值。
- 在途请求数、队列长度、连接池等待时间。
- 数据库查询耗时、慢查询数量。
- 内存、线程数、文件描述符。

`metrics` crate 提供计数器、仪表和直方图，后端可以接 Prometheus、StatsD、OpenTelemetry。`tracing` 的 span 可以同时导出为日志和 trace，但不要把高基数标签（用户 ID、原始 URL）放进指标，否则时间序列会爆炸。

可观测性不是日志越多越好。一次请求打十几条 info 日志，既增加 I/O，也掩盖真正有用的错误。用 span 表示阶段，用 event 表示关键状态变化，用指标表示趋势。

## 一条可重复的优化流程

1. 定义目标：吞吐、p99 延迟、内存峰值、分配次数，选一个主指标。
2. 建立基线：release 构建，固定输入，跑三次以上。
3. 采样定位：`perf`、flamegraph、`tokio-console`、分配 profiler。
4. 只改一个变量：算法、数据结构、分配策略、并发度。
5. 重跑同一基准：用 Criterion 基线对比，确认差异超过噪声。
6. 检查副作用：二进制大小、编译时间、可读性、错误路径。
7. 把结论写进代码或文档，避免下一个人重新踩。

CI 里可以跑 `iai-callgrind` 这类基于指令数的基准，它比墙钟时间稳定，适合发现回归。`cargo bloat` 看二进制体积，`cargo llvm-lines` 看单态化膨胀，`cargo udeps` 找未使用依赖。

## 检查清单

- 性能测试用 release profile，不用 dev 构建。
- 采样构建保留调试信息，别把符号 strip 掉。
- `Instant` 粗测只做量级判断，稳定对比用 Criterion。
- 基准循环里用 `black_box`，防止计算被优化掉。
- 先看 CPU、分配、I/O 的 profile，再决定换数据结构。
- 读文件用 `BufReader`，写文件用 `BufWriter`，已知大小预分配。
- 日志用结构化字段，span 表示阶段，指标表示趋势。
- 异步 span 用 `Instrument` 跨 `await`，不要跨任务 `enter()`。
- 指标避免高基数标签，日志避免记录敏感信息。
- 每次优化只改一个变量，并用同一基准复测。

性能工作的产出是“知道为什么更快、在什么条件下更快、有没有把成本挪到别处”，速度只是结果。可观测性让这个结论在线上仍然成立。

## 相关链接

- [Cargo 官方文档：Profiles](https://doc.rust-lang.org/cargo/reference/profiles.html)
