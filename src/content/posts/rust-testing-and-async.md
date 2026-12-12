---
title: "测试与异步"
date: 2027-01-29T10:00:00+08:00
description: "把异步代码放进测试：用 tokio::test 启动运行时，用暂停时间消除真实 sleep，用 Notify、JoinSet、abort 和 duplex 验证并发、取消与 I/O。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "测试", "异步", "Tokio", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

测试基础在初步系列已经写过：`#[test]`、断言、`should_panic`、集成测试和文档测试。异步代码多出三个问题：谁来驱动 future、时间怎么控制、并发怎么复现。

`#[tokio::test]` 只解决运行时入口。测试稳不稳定，取决于有没有把真实等待、任务完成顺序和共享状态控制住。

## 异步测试的依赖

异步测试需要运行时、宏和时间工具。它们通常只放在 `[dev-dependencies]`：

```toml
[dev-dependencies]
tokio = { version = "1", features = [
    "macros",
    "rt",
    "rt-multi-thread",
    "time",
    "sync",
    "io-util",
    "test-util",
] }
```

各特性的用途：

| 特性 | 提供什么 |
| --- | --- |
| `macros` | `#[tokio::test]`、`#[tokio::main]`、`select!` |
| `rt` | 单线程运行时 |
| `rt-multi-thread` | 多线程运行时 |
| `time` | `sleep`、`timeout`、`interval` |
| `sync` | `Notify`、`Barrier`、`Semaphore`、异步通道 |
| `io-util` | `AsyncReadExt`、`AsyncWriteExt`、`duplex` |
| `test-util` | 暂停时间、`time::advance` |

`test-util` 只给测试使用，不要放进普通依赖。库 crate 可以把 Tokio 放在 `[dev-dependencies]`，应用 crate 通常把它放在 `[dependencies]`，测试再复用同一份依赖。

## `#[tokio::test]` 做了什么

普通的 `#[test]` 不能直接写 `.await`，因为测试函数不是 async 的，也没有执行器。`#[tokio::test]` 会把 async 测试函数包进一个运行时，再 `block_on` 它：

```rust
async fn double(value: i32) -> i32 {
    value * 2
}

#[tokio::test]
async fn doubles_value() {
    assert_eq!(double(21).await, 42);
}
```

展开后的结构大致是：

```rust
#[test]
fn doubles_value() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            assert_eq!(double(21).await, 42);
        });
}
```

默认使用 current-thread 运行时。每个 `#[tokio::test]` 都会创建独立运行时，测试之间不共享任务队列和计时器。

需要验证多线程行为时，显式切换：

```rust
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn spawned_tasks_can_run_on_workers() {
    let handle = tokio::spawn(async { 21 * 2 });
    assert_eq!(handle.await.unwrap(), 42);
}
```

`multi_thread` 需要 `rt-multi-thread` 特性。它适合测试依赖多 worker 的代码、检查 `Send` 约束、验证任务确实能并行推进。普通异步逻辑用默认 current-thread 就够了，测试更快，结果也更容易复现。

`#[tokio::test]` 不能嵌套在另一个 Tokio 运行时里。测试运行时的构建逻辑时，用普通 `#[test]`，在测试体里手动创建和销毁 `Runtime`。

## 时间：别让测试真的等

异步测试里出现 `sleep(Duration::from_secs(30))`，测试就会真的慢三十秒。重试、超时、退避这些逻辑还会让 CI 时间不可预测。

Tokio 的测试时间可以暂停。`start_paused = true` 会启用虚拟时间，当运行时发现所有任务都在等计时器，就把时间快进到下一个到期点：

```rust
use std::time::Duration;
use tokio::time::{sleep, timeout};

#[tokio::test(start_paused = true)]
async fn timeout_wins_over_long_sleep() {
    let result = timeout(
        Duration::from_secs(5),
        sleep(Duration::from_secs(30)),
    )
    .await;

    assert!(result.is_err());
}
```

这个测试不会等三十秒。虚拟时间先到 5 秒，`timeout` 返回 `Err(Elapsed)`，内部的 `sleep` 被丢弃。

测量虚拟时间时用 `tokio::time::Instant`：

```rust
use std::time::Duration;
use tokio::time::{sleep, Instant};

#[tokio::test(start_paused = true)]
async fn sleep_advances_virtual_clock() {
    let start = Instant::now();
    sleep(Duration::from_secs(30)).await;
    assert_eq!(start.elapsed(), Duration::from_secs(30));
}
```

`std::time::Instant` 读的是真实时钟，暂停期间几乎不动；`tokio::time::Instant` 跟着虚拟时间走。测超时和间隔时用后者。

需要精确控制推进节奏时，用 `time::advance`：

```rust
use std::time::Duration;
use tokio::time::{advance, sleep};

#[tokio::test(start_paused = true)]
async fn advance_releases_delayed_task() {
    let handle = tokio::spawn(async {
        sleep(Duration::from_secs(10)).await;
        7
    });

    tokio::task::yield_now().await;
    advance(Duration::from_secs(10)).await;

    assert_eq!(handle.await.unwrap(), 7);
}
```

`yield_now().await` 让新任务先跑到 `sleep`，把计时器注册进去。`advance` 只允许在暂停时间下调用，推进量超过下一个到期点时，会把到期任务依次唤醒。

暂停时间不是万能的。`std::thread::sleep`、阻塞 I/O、CPU 密集循环都不会让运行时进入空闲状态，虚拟时间也不会自动前进。异步测试里仍然要用 `tokio::time::sleep` 和异步 I/O。

## 并发：等事件，不等时间

并发测试最常见的坏习惯是用一个小 `sleep` 碰运气：

```rust
tokio::spawn(worker());
tokio::time::sleep(Duration::from_millis(10)).await;
assert!(shared.load(Ordering::SeqCst));
```

机器慢一点、CI 负载高一点，10 毫秒就不够了。更稳妥的做法是用 `Notify`、`Barrier`、通道或 `JoinHandle` 明确等待某个事件。

`Notify` 适合“等一个信号”：

```rust
use std::sync::Arc;
use tokio::sync::Notify;

#[tokio::test]
async fn notify_wakes_waiter() {
    let notify = Arc::new(Notify::new());

    let waiter = {
        let notify = Arc::clone(&notify);
        tokio::spawn(async move {
            notify.notified().await;
            1
        })
    };

    tokio::task::yield_now().await;
    notify.notify_one();

    assert_eq!(waiter.await.unwrap(), 1);
}
```

`notify_one` 在等待者还没调用 `notified()` 时会存下一个许可，等待者随后调用也能立即完成。`yield_now` 只是让任务有机会先注册，测试不依赖某个固定的毫秒数。

需要让多个任务在同一刻继续时，用 `tokio::sync::Barrier`。需要限制同时运行的任务数时，用 `Semaphore`，并在任务结束时释放许可。

多个任务的完成顺序通常不应该写进断言。`JoinSet` 会按完成顺序返回结果：

```rust
use tokio::task::JoinSet;

#[tokio::test]
async fn join_set_collects_all_tasks() {
    let mut set = JoinSet::new();

    for i in 0..4 {
        set.spawn(async move { i * 2 });
    }

    let mut values = Vec::new();
    while let Some(result) = set.join_next().await {
        values.push(result.unwrap());
    }

    values.sort();
    assert_eq!(values, vec![0, 2, 4, 6]);
}
```

这里排序后再比较，因为 `join_next` 的返回顺序由任务调度决定。如果业务要求严格顺序，应该让任务把结果写进有序结构，或者在收集后排序，不要假设先 spawn 的先完成。

`tokio::spawn` 要求 future 是 `Send + 'static`。测试里能把任务 spawn 出去，至少说明它没有持有跨 `await` 的 `Rc`、`RefCell` 借用或非 `Send` 的 guard。

## 取消：drop 之后发生了什么

Rust 的异步取消靠丢弃 future。`JoinHandle::abort` 会请求取消任务，任务在下一个暂停点停止，局部变量按 `Drop` 清理：

```rust
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;
use tokio::time::sleep;

#[tokio::test]
async fn abort_stops_task_at_await_point() {
    let started = Arc::new(Notify::new());
    let finished = Arc::new(AtomicBool::new(false));

    let handle = {
        let started = Arc::clone(&started);
        let finished = Arc::clone(&finished);

        tokio::spawn(async move {
            started.notify_one();
            sleep(Duration::from_secs(60)).await;
            finished.store(true, Ordering::SeqCst);
        })
    };

    started.notified().await;
    handle.abort();

    let error = handle.await.unwrap_err();
    assert!(error.is_cancelled());
    assert!(!finished.load(Ordering::SeqCst));
}
```

`started.notified().await` 确保任务已经跑到第一个 `await`。`abort` 之后 `handle.await` 返回 `JoinError`，`is_cancelled()` 为真，`finished` 仍然是 `false`。

这套断言只证明任务在 `sleep` 处被取消，不证明所有资源都立刻释放。已经交给阻塞线程池的工作不会因为 future 被 drop 就停止，异步 `Drop` 也还没有稳定。需要确定清理完成时，用显式的 `shutdown().await` 或让任务在 `Drop` 里做同步清理。

`timeout` 也是取消：超时后它 drop 内部 future。`select!` 同样会 drop 未完成的分支。测试取消安全性时，重点检查操作被中断后状态是否一致，比如读到一半的缓冲区、已经发送一半的消息。

spawn 出去的任务 panic 不会自动让测试失败，除非你 await 它的 `JoinHandle`：

```rust
#[tokio::test]
async fn spawned_panic_becomes_join_error() {
    let handle = tokio::spawn(async {
        panic!("boom");
    });

    let error = handle.await.unwrap_err();
    assert!(error.is_panic());
}
```

`#[should_panic]` 只能捕获测试函数自身的 panic，捕获不到另一个任务里的 panic。要让这类失败可见，必须 join 任务并检查 `JoinError`。

## 异步 I/O：用 `duplex` 代替真实端口

测网络代码时，固定端口、真实连接和系统缓冲区都会带来不确定性。Tokio 的 `duplex` 提供一对内存中的双向流，两边都实现 `AsyncRead` 和 `AsyncWrite`：

```rust
use tokio::io::{duplex, AsyncReadExt, AsyncWriteExt};

#[tokio::test]
async fn echo_over_duplex() {
    let (mut client, mut server) = duplex(64);

    let server_task = tokio::spawn(async move {
        let mut buf = [0u8; 5];
        server.read_exact(&mut buf).await.unwrap();
        server.write_all(&buf).await.unwrap();
    });

    client.write_all(b"hello").await.unwrap();

    let mut reply = [0u8; 5];
    client.read_exact(&mut reply).await.unwrap();

    assert_eq!(&reply, b"hello");
    server_task.await.unwrap();
}
```

`duplex(64)` 的 64 是缓冲区容量。写入超过容量时，`write_all` 会等待对方读取，这和真实流的背压行为一致。测试大消息或慢消费者时，可以故意用小容量制造背压。

业务函数优先对 `AsyncRead` 和 `AsyncWrite` 泛型，测试时可以直接传 `duplex`：

```rust
use std::io;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

async fn handle_connection<R, W>(mut reader: R, mut writer: W) -> io::Result<()>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buf = [0u8; 1024];
    loop {
        let n = reader.read(&mut buf).await?;
        if n == 0 {
            return Ok(());
        }
        writer.write_all(&buf[..n]).await?;
    }
}
```

生产代码传 `TcpStream`，测试传 `duplex`，不需要改函数签名。需要模拟分片读取、EOF 或写失败时，可以自己实现一个小的 `AsyncRead`/`AsyncWrite`，或者用 `tokio_test::io::Builder`。

真实 TCP 测试尽量绑定 `127.0.0.1:0`，让操作系统分配端口，避免固定端口冲突。能不用网络就不用，单元测试优先 `duplex`。

## 错误路径也要断言

异步函数经常返回 `Result`，测试函数也可以返回 `Result`，这样能直接用 `?`：

```rust
#[derive(Debug)]
struct ParseError;

async fn parse(input: &str) -> Result<i32, ParseError> {
    input.parse().map_err(|_| ParseError)
}

#[tokio::test]
async fn parse_accepts_number() -> Result<(), ParseError> {
    let value = parse("42").await?;
    assert_eq!(value, 42);
    Ok(())
}

#[tokio::test]
async fn parse_rejects_bad_input() {
    assert!(parse("nope").await.is_err());
}
```

测试函数的错误类型要实现 `Debug`，否则测试框架没法打印失败信息。需要检查具体错误内容时用 `unwrap_err()`，再匹配枚举或比较 `to_string()`。

超时、取消和 join 错误都属于正常分支，不要只测成功路径。一个异步函数如果超时后留下半初始化状态，成功测试再多也发现不了。

## 测试文件怎么放

单元测试和被测代码放在同一个文件里，用 `#[cfg(test)]` 包住：

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn works() {
        assert_eq!(double(2).await, 4);
    }
}
```

集成测试放在 `tests/` 下，每个文件是独立 crate，只能调用库的公开 API：

```rust
use my_crate::AsyncQueue;

#[tokio::test]
async fn queue_returns_pushed_value() {
    let queue = AsyncQueue::new();
    queue.push(7).await;
    assert_eq!(queue.pop().await, Some(7));
}
```

把 `my_crate` 换成实际的 crate 名。集成测试里的 `#[tokio::test]` 同样需要 Tokio 的 dev-dependency。多个集成测试共用的辅助函数放在 `tests/common/mod.rs`，这个路径不会被当成独立测试文件。

常用命令：

```bash
cargo test
cargo test --test async_api
cargo test --all-features
cargo test --no-default-features
cargo test -- --test-threads=1
cargo test -- --nocapture
```

`--test-threads=1` 只适合处理共享全局状态的测试，不能修复代码里的竞态。测试之间共享环境变量、当前目录、固定文件或全局单例时，优先改测试设计，让每个测试使用独立资源。

CI 里可以多跑几轮异步测试，尤其是取消和并发相关的用例。单次通过不代表没有时序问题，重复运行更容易暴露偶发失败。

## 检查清单

- 异步测试用 `#[tokio::test]`，普通同步测试继续用 `#[test]`。
- 默认 current-thread 运行时足够时，不要为了“更异步”切多线程。
- 需要验证多 worker、`Send` 或真实并行时，用 `flavor = "multi_thread"`。
- 时间相关测试用 `start_paused = true`，测量虚拟时间用 `tokio::time::Instant`。
- 需要精确推进时用 `time::advance`，推进前先让任务注册计时器。
- 不用真实 `sleep` 等任务，改用 `Notify`、`Barrier`、通道或 `JoinHandle`。
- 不假设任务完成顺序，`JoinSet` 的结果收集后排序再比较。
- 取消测试要 await `JoinHandle`，检查 `JoinError::is_cancelled()` 和清理状态。
- spawn 任务的 panic 要通过 join 捕获，`#[should_panic]` 管不到它。
- 异步 I/O 单元测试优先用 `duplex`，真实 TCP 绑定端口 0。
- 成功路径、错误路径、超时和取消都要有测试。
- 测试之间隔离全局状态，`--test-threads=1` 只作为最后手段。

异步测试的目标是让时序可控。时间可以暂停，任务可以等待明确信号，I/O 可以走内存流，剩下的才是业务逻辑本身。

## 相关链接

- [Tokio 官方测试指南](https://tokio.rs/tokio/topics/testing)
