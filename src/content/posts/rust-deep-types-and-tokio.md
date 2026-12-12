---
title: "深入类型与 Tokio"
date: 2027-01-17T10:00:00+08:00
description: "从类型别名、Never 类型、DST 和 impl Trait 讲到 Tokio 运行时、任务取消、阻塞工作与并发限流，把类型约束和异步调度接在一起。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "类型系统", "Tokio", "异步", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

泛型、trait 对象、`impl Trait`、`async/await`、`join!` 和 `select!` 在前面的文章里都出现过。这一篇补两块内容：类型系统里几个经常被跳过的边界，以及 Tokio 运行时怎样管理任务。前者解释编译器如何确定类型，后者解释异步代码在真实运行时里怎样被调度、取消和限流。

## 类型别名：名字变了，类型没变

`type` 给现有类型起一个新名字，编译器仍然按原名处理：

```rust
type UserId = u64;
type OrderId = u64;

fn load_user(id: UserId) -> String {
    format!("user-{id}")
}

fn main() {
    let order_id: OrderId = 7;
    println!("{}", load_user(order_id));
}
```

这段代码能编译，因为 `OrderId` 和 `UserId` 都是 `u64` 的同义词。别名不会创建新类型，也不会阻止把订单编号传给用户函数。需要这种区分时，用元组结构体包一层 newtype。

别名真正有用的地方是缩短复杂类型。回调、迭代器和错误类型经常长到难以阅读：

```rust
use std::error::Error;

type AppResult<T> = Result<T, Box<dyn Error + Send + Sync>>;
type Handler = Box<dyn Fn(&str) -> AppResult<()> + Send + Sync>;

fn run(handler: Handler, input: &str) -> AppResult<()> {
    handler(input)
}

fn main() {
    let handler: Handler = Box::new(|text| {
        println!("{text}");
        Ok(())
    });

    run(handler, "hello").unwrap();
}
```

`AppResult<T>` 仍然是一个 `Result`，`?`、`map`、`unwrap` 都照常使用。标准库的 `std::io::Result<T>` 也是同样的写法，把错误类型固定成 `std::io::Error`。

别名可以带泛型参数，但不能用别名绕开孤儿规则。`type MyVec = Vec<String>` 没有创建本地类型，仍然不能直接给 `MyVec` 实现外部 trait。

## Never 类型：没有值的分支

`!` 表示一个永远不产生值的类型。发散函数返回 `!`，调用它会让控制流离开当前表达式：

```rust
fn fail(message: &str) -> ! {
    panic!("{message}");
}

fn main() {
    let value: i32 = match "42".parse() {
        Ok(number) => number,
        Err(_) => fail("invalid number"),
    };

    println!("{value}");
}
```

`parse()` 的成功分支给出 `i32`，失败分支调用 `fail`，它的类型是 `!`。`!` 可以强转成任何类型，所以整个 `match` 仍然得到 `i32`。

`panic!`、`loop {}`、`continue`、`return` 和 `unreachable!()` 都能出现在需要其他类型的位置，因为它们不会正常返回。`()` 有一个值，`!` 没有值，两者在类型系统里承担的角色不同。

稳定 Rust 里最常用的是函数返回类型 `-> !` 和这些发散表达式。把 `!` 写成普通变量的类型仍然受到限制，日常代码不需要刻意声明它。

## Sized 与 DST：编译期能不能知道大小

大多数类型的大小在编译期确定，`str`、`[T]` 和 `dyn Trait` 不是。它们的长度或具体实现要到运行时才知道，所以称为动态大小类型（DST）。DST 不能直接放在栈上，必须躲在指针后面：

- `&str` 保存地址和长度。
- `&[T]` 保存地址和元素个数。
- `Box<dyn Trait>` 保存数据指针和 vtable 指针。

泛型参数默认带 `Sized` 约束。写 `fn show<T>(value: T)` 时，编译器实际要求 `T: Sized`，因为按值传递需要知道参数占多少字节。需要接受 `str` 或 `[T]` 时，用引用并放宽约束：

```rust
fn show<T: ?Sized + std::fmt::Debug>(value: &T) {
    println!("{value:?}");
}

fn main() {
    let text: &str = "hello";
    let numbers: &[i32] = &[1, 2, 3];
    let value = 42;

    show(text);
    show(numbers);
    show(&value);
}
```

`?Sized` 只放宽 `Sized` 这一条约束，其他 trait 约束仍然有效。`T` 可能是 `str`，所以参数写成 `&T`；如果按值写 `T`，编译器无法为未知大小的值分配栈空间。

`std::mem::size_of::<T>()` 要求 `T: Sized`。面对可能是 DST 的值，用 `size_of_val(&value)`，它接收引用，运行时读取元信息。`Vec<T>` 也要求 `T: Sized`；需要一组动态长度的元素时，用 `Box<[T]>` 或 `&[T]`。

## impl Trait：返回一个说不清名字的类型

返回位置的 `impl Trait` 表示“返回值实现了这个 trait，但具体类型不公开”：

```rust
fn even_squares(values: &[i32]) -> impl Iterator<Item = i32> + '_ {
    values
        .iter()
        .copied()
        .filter(|number| *number % 2 == 0)
        .map(|number| number * number)
}

fn main() {
    for value in even_squares(&[1, 2, 3, 4]) {
        println!("{value}");
    }
}
```

调用者只知道返回值是 `Iterator<Item = i32>`，不能写出它的完整类型名。`+ '_` 表示返回值借用了输入切片，生命周期跟 `values` 绑定。

`impl Trait` 在参数位置是泛型的简写，在返回位置是不透明类型。返回位置的写法要求所有分支返回同一个具体类型；两个分支返回不同的迭代器时，编译器会拒绝：

```rust
fn numbers(filtered: bool) -> Box<dyn Iterator<Item = i32>> {
    let values = vec![1, 2, 3, 4];

    if filtered {
        Box::new(values.into_iter().filter(|number| number % 2 == 0))
    } else {
        Box::new(values.into_iter())
    }
}

fn main() {
    println!("{:?}", numbers(true).collect::<Vec<_>>());
    println!("{:?}", numbers(false).collect::<Vec<_>>());
}
```

这里用 `Box<dyn Iterator<Item = i32>>` 把两种不同的迭代器擦成同一种类型，代价是一次堆分配和动态分发。返回类型固定、只有一条代码路径时，`impl Trait` 更轻，也没有 vtable。

`impl Trait` 的返回值仍然参与借用检查。返回值借用了局部变量时，生命周期不够长，编译器会报错；把数据的所有权移进返回值，或者把借用范围限制在调用者能保证的区域内。

## Tokio 运行时：先决定跑在哪些线程上

前面的异步示例直接用了 `#[tokio::main]`。这个宏会在后台创建一个多线程运行时，把 `main` 包进 `block_on`。需要控制线程数、I/O 驱动和计时器时，手动构建运行时：

```toml
[dependencies]
tokio = { version = "1", features = ["rt-multi-thread", "macros", "time", "sync"] }
```

```rust
use tokio::runtime::Builder;

fn main() {
    let runtime = Builder::new_multi_thread()
        .worker_threads(4)
        .enable_all()
        .build()
        .expect("build runtime");

    runtime.block_on(async {
        tokio::task::yield_now().await;
        println!("runtime ready");
    });
}
```

`worker_threads` 控制工作线程数量，`enable_all` 打开 I/O 和计时器驱动。运行时对象只创建一次，放进 `Arc` 共享，或者在程序入口处持有。库代码不应该偷偷创建运行时，它只使用调用方提供的运行时上下文。

单线程运行时也能并发执行大量任务，只是任务都在当前线程上轮流推进：

```rust
#[tokio::main(flavor = "current_thread")]
async fn main() {
    tokio::task::yield_now().await;
    println!("single-thread runtime");
}
```

单线程模式适合测试、命令行工具和明确不需要并行执行的场景。它没有工作窃取，任务不会被分到其他线程；一个任务阻塞住线程，其他任务就全部停住。多线程模式能用多个核心，但任务必须满足 `Send`，共享状态也要按跨线程的规则处理。

运行时的生命周期要和业务范围对齐。每次请求创建一个运行时，会重复初始化调度器和线程池；进程退出时直接丢掉运行时，也不要假设所有 `spawn` 出去的任务都已经完成。需要限时关闭时用 `shutdown_timeout`，给清理留出明确的时间窗口。

## 任务、取消与 JoinSet

`tokio::spawn` 把 future 交给运行时，返回 `JoinHandle<T>`。future 必须满足 `Send + 'static`，输出类型也要能跨线程传递。丢弃 `JoinHandle` 不会取消任务，任务会继续在后台运行；要取消就调用 `abort()`，然后等待 `JoinError`：

```rust
use tokio::task::JoinSet;
use tokio::time::{sleep, Duration};

#[tokio::main]
async fn main() {
    let mut set = JoinSet::new();

    for id in 0..3u64 {
        set.spawn(async move {
            sleep(Duration::from_millis(20 * (id + 1))).await;
            id
        });
    }

    while let Some(result) = set.join_next().await {
        println!("{:?}", result.expect("task failed"));
    }
}
```

`JoinSet` 适合任务数量在运行时才知道的情况。任务按完成顺序返回，不按加入顺序；`join_next()` 返回 `None` 时集合为空。删除 `JoinSet` 会中止其中所有任务，`shutdown()` 会中止并等待它们结束。

`abort()` 只是发出取消请求。任务可能正停在某个 `.await` 上，也可能已经进入不可中断的清理阶段；`is_finished()` 在取消过程中仍可能返回 `false`。需要确认任务真的结束，还是得 `await` 它的 `JoinHandle`。

取消的语义是丢弃 future。`select!` 输掉的分支、`timeout` 超时后的 future、被 `abort` 的任务，都会在暂停点停止推进，局部变量随后析构。依赖“等待之后一定会执行”的清理逻辑不能只写在 `.await` 后面；关键资源用 `Drop` 守卫释放，或者把清理放进独立的作用域。

`spawn_local` 和 `LocalSet` 用于不能跨线程的 future。它们让 `!Send` 的任务固定在当前线程执行，代价是不能使用多线程工作窃取。普通业务任务优先保持 `Send`，确实持有 `Rc`、`RefCell` 这类单线程状态时再用本地任务集。

## 阻塞工作与并发上限

异步运行时适合等待 I/O，不适合长时间占用工作线程。同步文件读写、CPU 密集计算、阻塞式 FFI 调用都应该放进 `spawn_blocking`：

```rust
#[tokio::main]
async fn main() {
    let total = tokio::task::spawn_blocking(|| (1..=1_000_000u64).sum::<u64>())
        .await
        .expect("blocking task panicked");

    println!("{total}");
}
```

`spawn_blocking` 使用单独的阻塞线程池，不占用异步工作线程。阻塞池也有上限，默认是 512 个线程；大量长期阻塞任务会把池占满，剩下任务只能排队。`block_in_place` 只适用于多线程运行时，它会把当前工作线程上的其他任务迁走，让当前任务临时阻塞；单线程运行时调用它会 panic，能不用就不用。

从网络或队列里源源不断地 `spawn` 任务，会把内存和调度器一起压垮。用信号量限制同时进行的任务数量：

```rust
use std::sync::Arc;
use tokio::sync::Semaphore;
use tokio::time::{sleep, Duration};

#[tokio::main]
async fn main() {
    let limit = Arc::new(Semaphore::new(2));
    let mut tasks = Vec::new();

    for id in 0..5 {
        let semaphore = Arc::clone(&limit);

        tasks.push(tokio::spawn(async move {
            let _permit = semaphore.acquire_owned().await.expect("semaphore closed");
            sleep(Duration::from_millis(30)).await;
            id
        }));
    }

    for task in tasks {
        println!("{}", task.await.expect("task failed"));
    }
}
```

`_permit` 在任务结束时释放，绑定名带下划线但保留生命周期；写成 `_` 会立刻丢弃许可，限流就失效了。`tokio::sync::Semaphore` 的许可可以跨 `.await` 持有；`std::sync::MutexGuard` 不行，它通常不是 `Send`，带过 `.await` 会让整个 future 失去 `Send`。

任务内部用 `Result` 表达业务失败，`JoinHandle` 再套一层任务失败：

```rust
#[tokio::main]
async fn main() {
    let handle = tokio::spawn(async {
        Ok::<_, String>(42)
    });

    match handle.await {
        Ok(Ok(value)) => println!("value: {value}"),
        Ok(Err(error)) => println!("business error: {error}"),
        Err(error) => println!("task failed: {error}"),
    }
}
```

`Ok(Ok(value))` 是任务正常结束且业务成功，`Ok(Err(error))` 是任务正常结束但业务返回错误，`Err(error)` 是任务 panic、被取消或运行时关闭。三层结果分开处理，日志里才能看出问题出在任务层还是业务层。

## 时间、超时与测试

`tokio::time` 提供异步计时器。`sleep` 让当前任务暂停，不阻塞线程；`interval` 按固定周期触发：

```rust
use tokio::time::{interval, Duration, MissedTickBehavior};

#[tokio::main]
async fn main() {
    let mut ticker = interval(Duration::from_millis(100));
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);

    for _ in 0..3 {
        ticker.tick().await;
        println!("tick");
    }
}
```

`interval` 的第一次 tick 会立即完成。任务处理时间超过周期时，`MissedTickBehavior` 决定错过的时间点怎么补：`Burst` 连续补发，`Delay` 延后下一次，`Skip` 跳过已经错过的周期。采样和定时刷新通常用 `Skip`，避免任务堆积。

`timeout` 给 future 加一个截止时间，返回 `Result<T, Elapsed>`：

```rust
use std::time::Duration;

#[tokio::main]
async fn main() {
    let result = tokio::time::timeout(
        Duration::from_millis(50),
        tokio::time::sleep(Duration::from_millis(200)),
    )
    .await;

    println!("{}", result.is_err());
}
```

超时后 future 被丢弃，里面的清理逻辑按 `Drop` 执行。`timeout` 取消不了已经交给 `spawn_blocking` 的阻塞任务，也取消不了操作系统层面的阻塞调用；这些工作要在源头设置超时，或者接受它在后台结束。

测试异步函数用 `#[tokio::test]`，不要在每个测试里手写 `#[tokio::main]`：

```rust
use std::time::Duration;

#[tokio::test]
async fn timeout_is_reported() {
    let result = tokio::time::timeout(
        Duration::from_millis(10),
        tokio::time::sleep(Duration::from_millis(100)),
    )
    .await;

    assert!(result.is_err());
}
```

需要多线程测试时写 `#[tokio::test(flavor = "multi_thread", worker_threads = 2)]`。需要操纵时间时启用 `test-util` 特性，用 `#[tokio::test(start_paused = true)]` 配合 `tokio::time::advance`，测试不用真的等几秒。普通 `#[test]` 里调用异步函数不会推进 future，必须由运行时驱动。

## 类型约束怎样进入运行时

Tokio 的 API 把类型系统的规则直接写进了签名：

| 位置 | 约束或类型 | 作用 |
| --- | --- | --- |
| `tokio::spawn` | `F: Future + Send + 'static` | 任务可以跨工作线程，且不借用栈上短命数据 |
| `JoinHandle<T>` | `T` 是任务输出 | 调用方知道任务返回什么 |
| `JoinError` | panic、取消、关闭 | 任务层失败和业务错误分开 |
| `Semaphore` | permit 的生命周期 | 限制同时运行的任务数量 |
| `impl Trait` | 不透明返回类型 | 隐藏具体 future 或迭代器实现 |

`Send + 'static` 不是形式主义。工作窃取运行时会把任务搬到其他线程，future 里如果藏着 `Rc` 或短命引用，搬过去就不安全。编译器在 `spawn` 处拦住这类代码，比运行时崩溃更便宜。

`JoinHandle<T>` 把任务输出保留成类型。用 `JoinSet` 收集任务时，所有任务的输出类型必须一致；输出不同的任务可以包成枚举，或者分别放进不同的集合。`JoinError` 只表示任务没有正常完成，业务错误仍然要放进 `Result`，两层分开处理。

类型系统解决“什么值可以放在哪里”，运行时解决“什么时候推进哪个任务”。把类型别名用对、把 DST 放在指针后面、用 `impl Trait` 收紧返回类型，再让 Tokio 的任务边界保持 `Send + 'static`，异步代码的可预测性会高很多。

## 相关链接

- [Tokio 官方教程](https://tokio.rs/tokio/tutorial)
