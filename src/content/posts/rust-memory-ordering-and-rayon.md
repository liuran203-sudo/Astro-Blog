---
title: "并发内存序与 Rayon"
date: 2027-02-13T10:00:00+08:00
description: "从原子操作的 Relaxed、Acquire/Release 讲到 compare_exchange、OnceLock，再用 Rayon 把 CPU 密集型循环并行化。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "并发", "原子操作", "Rayon", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

线程和 `Mutex` 解决的是“同一时刻谁能改数据”。再往下还有两个问题：多个原子操作之间以什么顺序可见，以及 CPU 密集型循环怎样拆到多个核心上。

前者是内存序，后者是数据并行。标准库的 `std::sync::atomic` 负责第一件事，Rayon 负责第二件事。

## 原子计数：`Relaxed` 能保证什么

最简单的原子操作是计数器：

```rust
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;

fn main() {
    let counter = Arc::new(AtomicUsize::new(0));
    let mut handles = Vec::new();

    for _ in 0..4 {
        let counter = Arc::clone(&counter);
        handles.push(thread::spawn(move || {
            for _ in 0..1000 {
                counter.fetch_add(1, Ordering::Relaxed);
            }
        }));
    }

    for handle in handles {
        handle.join().unwrap();
    }

    assert_eq!(counter.load(Ordering::Relaxed), 4000);
}
```

`fetch_add` 是读改写操作，四个线程各加 1000 次，结果是 4000。`Relaxed` 保证每个原子操作本身不可分割，也保证同一个原子变量的修改顺序一致，但不保证它和其他变量的访问顺序。

计数器只关心自己的值，用 `Relaxed` 就够。需要“一个线程写完数据，另一个线程看到标志后再读数据”时，`Relaxed` 不够。

## 五种 `Ordering`

| 顺序 | 用在哪 | 约束 |
| --- | --- | --- |
| `Relaxed` | 计数、统计 | 只保证原子性和单变量修改顺序 |
| `Acquire` | load | 后面的读写不能排到它前面 |
| `Release` | store | 前面的读写不能排到它后面 |
| `AcqRel` | read-modify-write | 同时具备 Acquire 和 Release |
| `SeqCst` | 需要全局顺序 | 所有 SeqCst 操作有一个总顺序 |

`Acquire` 和 `Release` 要配对使用。生产者先写数据，再用 `Release` 写标志；消费者用 `Acquire` 读到标志后，才能看到生产者在此之前写的所有内容。

```rust
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;

fn main() {
    let data = Arc::new(AtomicUsize::new(0));
    let ready = Arc::new(AtomicBool::new(false));

    let producer = {
        let data = Arc::clone(&data);
        let ready = Arc::clone(&ready);

        thread::spawn(move || {
            data.store(42, Ordering::Relaxed);
            ready.store(true, Ordering::Release);
        })
    };

    while !ready.load(Ordering::Acquire) {
        std::hint::spin_loop();
    }

    assert_eq!(data.load(Ordering::Relaxed), 42);
    producer.join().unwrap();
}
```

`data` 的写入排在 `ready.store(Release)` 之前。消费者用 `Acquire` 读到 `true` 后，`data` 的写入已经对它可见。两个操作都改成 `Relaxed`，编译器或 CPU 可以重排，消费者可能先看到 `ready` 再看到旧的 `data`。

这里的 `data` 本身是原子变量。如果共享的是普通数据，需要 `UnsafeCell` 或裸指针配合 `Release/Acquire`，并且要自己证明没有数据竞争。安全代码里优先用 `Mutex`、channel 或 `OnceLock`，把证明交给标准库。

`SeqCst` 是最强的顺序，所有 `SeqCst` 操作看起来有一个全局一致的顺序。它适合“两个以上原子变量需要共同顺序”的场景，比如 Dekker 算法、双重检查锁的某些变体。代价是额外的内存屏障，不能当默认值到处加。

## `compare_exchange`：循环重试

`compare_exchange` 只有在当前值等于预期值时才写入新值，否则返回实际值。它适合实现“读、算、写”的原子更新：

```rust
use std::sync::atomic::{AtomicUsize, Ordering};

fn main() {
    let value = AtomicUsize::new(5);
    let mut current = value.load(Ordering::Relaxed);

    loop {
        let next = current.max(10);
        match value.compare_exchange_weak(
            current,
            next,
            Ordering::AcqRel,
            Ordering::Relaxed,
        ) {
            Ok(_) => break,
            Err(actual) => current = actual,
        }
    }

    assert_eq!(value.load(Ordering::Relaxed), 10);
}
```

`compare_exchange_weak` 允许伪失败，循环必须重试。`compare_exchange` 更强，不会伪失败，但在某些架构上更慢。成功顺序用 `AcqRel`，失败顺序用 `Relaxed`，因为失败时没有写入，也不需要同步。

`compare_exchange` 适合单变量状态转换。多变量结构、链表、栈不要手写无锁算法，ABA 问题、内存回收和内存序组合很难同时正确。需要这些结构时，用 `crossbeam`、`arc-swap`、`dashmap` 这类经过验证的库。

## `OnceLock` 与 `LazyLock`

全局配置只需要初始化一次，用 `OnceLock`：

```rust
use std::sync::OnceLock;

static CONFIG: OnceLock<String> = OnceLock::new();

fn config() -> &'static str {
    CONFIG.get_or_init(|| "production".to_string())
}

fn main() {
    assert_eq!(config(), "production");
    assert_eq!(config(), "production");
}
```

`get_or_init` 只执行一次闭包，其他线程会等待。初始化可能失败时用 `get_or_try_init`，它目前还是 nightly API，稳定版需要先检查当前工具链。

`LazyLock` 把“第一次解引用时初始化”写得更短：

```rust
use std::sync::LazyLock;

static CONFIG: LazyLock<String> = LazyLock::new(|| "production".to_string());

fn main() {
    assert_eq!(&*CONFIG, "production");
    assert_eq!(&*CONFIG, "production");
}
```

`LazyLock` 在 Rust 1.80 稳定。它适合不需要失败处理的全局表、正则、配置。`OnceCell` 是非线程安全的版本，只能放在单线程或已经被同步保护的结构里。

## Rayon：把循环拆到多个核心

Rayon 提供数据并行迭代器。它使用工作窃取线程池，把 `par_iter` 拆成多个任务：

```rust
use rayon::prelude::*;

fn main() {
    let numbers: Vec<u64> = (1..=10_000).collect();
    let sum: u64 = numbers.par_iter().map(|n| n * n).sum();

    assert_eq!(sum, (1..=10_000u64).map(|n| n * n).sum());
}
```

`par_iter()` 要求元素类型满足 `Send + Sync`。`map`、`filter`、`sum`、`collect` 都有并行版本，`collect` 会保持原顺序。浮点求和的结果可能因为归并顺序不同而有微小差异，需要确定性时改用整数或固定分块。

普通迭代器可以用 `par_bridge` 接入：

```rust
use rayon::prelude::*;

fn main() {
    let sum: u64 = (1..=10_000)
        .into_iter()
        .par_bridge()
        .map(|n| n * n)
        .sum();

    assert_eq!(sum, (1..=10_000u64).map(|n| n * n).sum());
}
```

`par_bridge` 会从一个普通迭代器拉取元素，适合无法直接 `par_iter` 的 sources。它的吞吐通常低于原生并行迭代器，因为拉取端仍然要串行协调。

常用的 Rayon 操作：

- `par_sort_unstable`、`par_sort_by`：并行排序。
- `par_chunks`、`par_windows`：按块或窗口并行处理。
- `par_iter_mut`：并行修改每个元素。
- `reduce`、`fold`：自定义归并逻辑。
- `ThreadPoolBuilder`：控制线程数、栈大小、线程名。

Rayon 适合 CPU 密集型工作：解析、计算、图像处理、批量转换。I/O 密集型工作交给 Tokio，不要把阻塞 I/O 放进 `par_iter`。

在异步程序里调用 Rayon，用 `spawn_blocking` 把整段 CPU 工作移出运行时：

```rust
let total = tokio::task::spawn_blocking(move || {
    data.par_iter().map(|item| item.score()).sum::<u64>()
})
.await?;
```

`spawn_blocking` 的闭包必须 `Send + 'static`。Rayon 自己也有全局线程池，嵌套在 Tokio 的阻塞线程里不会抢占异步工作线程，但两层线程池的线程数要一起考虑。

## 常见坑

- 原子变量只保证单次操作原子，`load` 后再 `store` 不是原子组合，竞态仍然存在。
- `Ordering` 不会让普通变量变成线程安全，非原子共享数据仍然需要锁或 channel。
- `Relaxed` 不是“随便用”，它只适合不依赖其他变量顺序的场景。
- `compare_exchange` 必须处理失败，伪失败要用循环。
- ABA 问题不会因为用了 `Acquire/Release` 就消失，无锁容器需要专门的内存回收方案。
- 伪共享会让计数器变慢，高频写的独立计数器可以用 `CachePadded` 拉开缓存行。
- Rayon 的并行度不是越高越好，任务太小会被调度开销吃掉。
- 浮点归约不满足严格结合律，并行求和的结果可能和串行不同。
- 在 Tokio 运行时里直接跑长时间 `par_iter` 会阻塞工作线程，用 `spawn_blocking`。

## 检查清单

- 只做计数、统计时用 `Relaxed`。
- 一个线程发布数据、另一个线程读取时，用 `Release` 写标志、`Acquire` 读标志。
- 不确定顺序时先用 `SeqCst`，确认瓶颈后再放宽。
- 单变量状态转换用 `compare_exchange` 循环，多变量结构用成熟库。
- 全局只初始化一次用 `OnceLock` 或 `LazyLock`。
- CPU 密集型批量处理用 Rayon，I/O 密集型用 Tokio。
- Rayon 任务要足够大，避免每个元素都启动一次任务。
- 异步中调用 Rayon 用 `spawn_blocking` 隔离。

内存序解决“写完的东西什么时候能被看到”，Rayon 解决“同一批计算怎样分给多个核心”。两者都不替代锁，只是把锁的成本换成了更细的同步协议。

## 相关链接

- [Rust 标准库：std::sync::atomic](https://doc.rust-lang.org/std/sync/atomic/)
