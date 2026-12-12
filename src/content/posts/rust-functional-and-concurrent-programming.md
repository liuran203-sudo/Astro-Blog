---
title: "函数式编程与并发编程"
date: 2027-01-11T10:00:00+08:00
description: "把闭包和迭代器当成可组合的任务描述，再放进线程、信道、共享状态和 tokio 异步运行时，处理并发里的所有权与调度问题。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "函数式编程", "并发", "异步", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

入门篇已经讲过闭包的三类 trait、迭代器的惰性和 `Fn`、`FnMut`、`FnOnce`。这一篇不再解释这些语法，重点是把闭包和迭代器组合成可复用的任务描述，再把这些描述放进线程、信道和异步运行时。

函数式写法处理“怎么描述一段计算”，并发处理“这段计算在哪里、什么时候执行”。两边在所有权、`Send` 和生命周期上汇合。

## 闭包组合与回调

闭包是值，可以当参数，也可以当返回值。把两个闭包接成一条链，调用方只需要面对组合后的那一个：

```rust
fn compose<A, B, C>(
    first: impl Fn(A) -> B,
    second: impl Fn(B) -> C,
) -> impl Fn(A) -> C {
    move |value| second(first(value))
}

fn main() {
    let add_one = |value: i32| value + 1;
    let double = |value: i32| value * 2;
    let pipeline = compose(add_one, double);

    println!("{}", pipeline(20));
}
```

`compose` 返回一个捕获了 `first` 和 `second` 的新闭包。整个过程没有堆分配，也没有动态分派；具体类型由编译器推导。

需要把不同类型的回调放进同一个集合时，才用 trait 对象：

```rust
type Handler = Box<dyn Fn(&str) -> String + Send + Sync>;

fn run(handlers: &[Handler], input: &str) -> Vec<String> {
    handlers.iter().map(|handler| handler(input)).collect()
}

fn main() {
    let handlers: Vec<Handler> = vec![
        Box::new(|text| text.to_uppercase()),
        Box::new(|text| format!("[{text}]")),
    ];

    println!("{:?}", run(&handlers, "rust"));
}
```

`Send + Sync` 让这组回调可以安全地跨线程共享。只有一种闭包类型时，`impl Fn` 更轻；只有确实需要混合多种闭包时，`Box<dyn Fn>` 才值得那一次间接调用。

闭包捕获环境的方式决定了它能被谁调用。只读捕获实现 `Fn`，修改捕获实现 `FnMut`，把捕获值移出去实现 `FnOnce`。`thread::spawn` 接收的是 `FnOnce + Send + 'static`，因此线程闭包通常要加 `move`。

## 迭代器流水线

迭代器适配器只描述步骤，消费者才开始取值。`flat_map` 把每个元素展开成一段序列，`scan` 在每一步之间携带状态：

```rust
fn main() {
    let lines = ["1 2", "3 4"];

    let numbers: Vec<i32> = lines
        .iter()
        .flat_map(|line| line.split_whitespace())
        .filter_map(|word| word.parse().ok())
        .collect();

    let running: Vec<i32> = numbers
        .iter()
        .scan(0, |sum, value| {
            *sum += *value;
            Some(*sum)
        })
        .collect();

    println!("{numbers:?}");
    println!("{running:?}");
}
```

`flat_map` 适合处理“一行里有多个值”的结构，`filter_map` 把过滤和转换合成一步，`scan` 适合累计值、状态机和滑动窗口。中间的 `collect` 会分配一个新的 `Vec`；如果后面还要继续链式处理，能省就省。

可能失败的流水线用 `try_fold`，让 `?` 在第一个错误处停下：

```rust
fn main() {
    let total: Result<i32, std::num::ParseIntError> = ["1", "2", "3"]
        .iter()
        .try_fold(0, |sum, word| Ok(sum + word.parse::<i32>()?));

    println!("{total:?}");
}
```

迭代器链最终会编译成循环。适配器本身通常不会带来额外的堆分配，真正需要留意的是 `collect`、`String` 拼接和闭包捕获的大对象。性能问题先测量，再决定要不要把链拆开。

## 线程：spawn 和作用域

`thread::spawn` 要求闭包 `'static`，因为它可能在创建它的栈帧结束后才运行。`thread::scope` 放松了这个限制：作用域保证所有线程在离开代码块前结束，线程可以借用局部数据。

```rust
use std::thread;

fn main() {
    let numbers = vec![1, 2, 3, 4, 5, 6];

    let squares: Vec<usize> = thread::scope(|scope| {
        let handles: Vec<_> = numbers
            .iter()
            .map(|&n| scope.spawn(move || n * n))
            .collect();

        handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect()
    });

    println!("{squares:?}");
}
```

这段代码把迭代器和作用域线程接在一起：每个数字被复制进一个线程，结果通过 `join` 收集回主线程。`numbers` 没有被移动，作用域结束时所有线程都已经结束。

`thread::spawn` 返回 `JoinHandle`，`join` 返回 `Result`。线程 panic 时，错误会从这里传回来；不调用 `join` 的线程仍然会运行，但主线程退出时不会等它。

跨线程传递的类型必须满足 `Send`，共享引用必须满足 `Sync`：

| trait | 含义 | 典型边界 |
| --- | --- | --- |
| `Send` | 所有权可以移动到另一个线程 | `Rc<T>` 不行；`Arc<T>` 在 `T: Send + Sync` 时行 |
| `Sync` | `&T` 可以被多个线程同时持有 | `Cell<T>` 不行；`Mutex<T>` 在 `T: Send` 时行 |

`Send` 和 `Sync` 是自动 trait，编译器会根据字段自动推导。只有自己实现底层同步原语时，才需要手写 `unsafe impl`。

`Rc<T>` 的引用计数不是原子的，不能跨线程；`RefCell<T>` 的借用标志也不是同步的，不能作为共享引用跨线程。跨线程共享所有权用 `Arc<T>`，需要在共享引用后面修改时再配 `Mutex<T>` 或 `RwLock<T>`。

## 信道：把消息移动过去

线程之间共享数据需要锁，传递消息则可以把所有权直接交给另一个线程。标准库的 `mpsc` 表示多个生产者、单个消费者：

```rust
use std::sync::mpsc;
use std::thread;

fn main() {
    let (tx, rx) = mpsc::channel::<u32>();
    let mut handles = Vec::new();

    for id in 1..=3 {
        let tx = tx.clone();
        handles.push(thread::spawn(move || {
            tx.send(id * 10).unwrap();
        }));
    }

    drop(tx);

    let mut values: Vec<u32> = rx.iter().collect();
    values.sort_unstable();

    for handle in handles {
        handle.join().unwrap();
    }

    println!("{values:?}");
}
```

`send` 把值移动进信道，`recv` 阻塞等待下一个值。所有发送端都被丢弃后，`recv` 返回 `Err`，`rx.iter()` 随之结束。克隆发送端可以增加生产者，但接收端只有一个。

`drop(tx)` 很容易漏。主线程手里保留着原始发送端时，接收端的迭代永远不会结束。另一个常见问题是消息到达顺序不固定，需要稳定输出时先排序或聚合。

不想一直等时，可以用 `try_recv` 或 `recv_timeout`。`sync_channel(n)` 创建有界信道，缓冲区满后 `send` 会阻塞，形成背压。线程池、任务队列和日志收集器都常在这几种信道之间选择。

## 共享状态：锁和原子类型

多个线程需要读写同一份数据时，`Arc<Mutex<T>>` 是最直接的组合：

```rust
use std::sync::{Arc, Mutex};
use std::thread;

fn main() {
    let counter = Arc::new(Mutex::new(0u32));
    let mut handles = Vec::new();

    for _ in 0..4 {
        let counter = Arc::clone(&counter);
        handles.push(thread::spawn(move || {
            let mut value = counter.lock().unwrap();
            *value += 1;
        }));
    }

    for handle in handles {
        handle.join().unwrap();
    }

    println!("{}", *counter.lock().unwrap());
}
```

`lock` 返回 `MutexGuard`，守卫离开作用域时自动解锁。临界区应该尽量短，不要拿着锁做网络请求、文件写入或耗时计算。`Mutex` 在持有锁的线程 panic 后会中毒，`lock()` 返回 `Err`；示例里的 `unwrap` 把这种状态直接暴露出来。

读多写少时，`RwLock` 允许多个读者同时进入，写者仍然独占。计数器、开关和简单标志可以用原子类型，避免锁的开销：

```rust
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

fn main() {
    let hits = AtomicUsize::new(0);

    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..1000 {
                    hits.fetch_add(1, Ordering::Relaxed);
                }
            });
        }
    });

    println!("{}", hits.load(Ordering::Relaxed));
}
```

`Relaxed` 只保证单个原子操作本身的原子性，适合只做计数的场景；需要和其他内存操作建立顺序时，用 `SeqCst` 或其他更强的顺序。原子类型不解决复合操作，两个原子变量之间仍然可能需要锁。

编译器能阻止数据竞争，但阻止不了死锁。两个线程以不同顺序获取两把锁，就可能互相等待。固定加锁顺序、缩短临界区、尽早 `drop` 守卫，是三条最实用的规则。

## async/await：等待时让出线程

线程适合并行 CPU 工作，异步适合大量等待网络、文件或计时器的任务。Rust 标准库提供 `async` 和 `.await` 关键字，运行异步代码需要一个运行时，常见选择是 tokio：

```toml
[dependencies]
tokio = { version = "1", features = ["full"] }
```

`async fn` 调用后返回一个 future，future 是惰性的，`.await` 才开始推进：

```rust
use std::time::Duration;

async fn fetch(id: u32) -> String {
    tokio::time::sleep(Duration::from_millis(20)).await;
    format!("task-{id}")
}

#[tokio::main]
async fn main() {
    let (first, second) = tokio::join!(fetch(1), fetch(2));
    println!("{first} {second}");
}
```

`join!` 同时等待多个 future，全部完成后按声明顺序返回结果。需要动态数量的任务时用 `tokio::spawn`，它返回 `JoinHandle`；spawn 的 future 必须满足 `Send + 'static`。

`select!` 只等第一个完成的分支，其他分支会被丢弃：

```rust
use std::time::Duration;

async fn work() -> &'static str {
    tokio::time::sleep(Duration::from_millis(100)).await;
    "完成"
}

#[tokio::main]
async fn main() {
    tokio::select! {
        value = work() => println!("{value}"),
        _ = tokio::time::sleep(Duration::from_millis(10)) => println!("超时"),
    }
}
```

异步里的取消就是丢弃 future。输掉的分支停在 `.await` 处，不再被 poll，局部变量随即析构。需要重复使用同一个 future 时，先用 `pin!` 固定它；递归的 `async fn` 用 `Box::pin` 打断无限大小。

`async fn` 会被编译成一个状态机，跨越 `.await` 的局部变量保存在状态机里。`Pin` 保证这个状态机不会在内存中移动；日常写 `.await` 时编译器已经处理了这一步，只有把 future 存进结构体、集合或手动 poll 时才需要直接面对 `Pin`。

异步代码里不能做阻塞操作。`std::thread::sleep`、同步文件读取和长时间计算会占住运行时线程，让同一线程上的其他任务无法推进。等待用 `tokio::time::sleep`，阻塞调用放进 `tokio::task::spawn_blocking`，纯 CPU 工作交给线程池。

`std::sync::MutexGuard` 不是 `Send`。把它带过 `.await`，整个 future 就不再是 `Send`，`tokio::spawn` 会拒绝这种任务。需要先释放锁，再等待；确实要跨等待持锁时，用 `tokio::sync::Mutex`，它的 `lock().await` 不会阻塞线程。

## 选择工具

| 场景 | 优先选择 |
| --- | --- |
| CPU 密集计算，拆成多块 | `thread::scope`、`rayon` |
| 线程之间传递任务或结果 | `mpsc`、`crossbeam-channel` |
| 多线程共享可修改状态 | `Arc<Mutex<T>>` |
| 读多写少的共享配置 | `Arc<RwLock<T>>` |
| 计数器、开关、标志 | `AtomicUsize`、`AtomicBool` |
| 大量网络或文件等待 | tokio、async/await |
| 异步里的阻塞调用 | `spawn_blocking` |

函数式写法和并发写法可以叠在一起：迭代器负责拆分和组合数据，闭包描述每个任务做什么，线程或运行时决定任务在哪里执行。真正需要小心的是所有权边界：哪些值被移动、哪些引用能跨线程、哪些锁在等待期间必须释放。

## 检查清单

- 闭包组合优先用 `impl Fn`，需要混合多种回调时再用 `Box<dyn Fn>`。
- 迭代器链在消费前不会执行；避免无意义的中间 `collect`。
- `thread::spawn` 需要 `'static + Send`，借用局部数据时用 `thread::scope`。
- `Rc`、`RefCell` 不能跨线程；共享所有权用 `Arc`，共享修改再配锁。
- 信道在所有发送端丢弃后结束；别忘了 `drop` 原始发送端。
- 锁的临界区尽量短，按固定顺序加锁，避免死锁。
- async future 是惰性的；`.await`、`join!`、`spawn` 才会推进任务。
- 异步里不要阻塞线程，不要把 `std::sync::MutexGuard` 带过 `.await`。

并发代码的难点通常不在语法，而在边界：任务之间传什么、谁拥有数据、锁什么时候释放、future 什么时候被取消。把这些边界写清楚，线程和异步都只是同一套所有权规则的不同调度方式。

## 相关链接

- [Rust 官方文档：使用线程同时运行代码](https://doc.rust-lang.org/book/ch16-00-concurrency.html)
