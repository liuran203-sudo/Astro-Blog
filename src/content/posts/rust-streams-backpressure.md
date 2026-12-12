---
title: "Stream、背压与取消安全"
date: 2027-02-07T10:00:00+08:00
description: "从 Stream 的 poll_next 讲到 mpsc 背压、buffer_unordered 并发上限和 select! 的取消安全，把异步数据流串起来。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "异步", "Stream", "背压", "Tokio", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

`Future` 只产生一个值，`Stream` 产生一串值。两者都靠 `poll` 推进，区别在于 `Stream` 完成一次之后还能继续返回 `Some(item)`，直到返回 `None`。

数据流一旦变长，背压和取消就会变成主要问题。生产者发得太快会吃内存，消费者中途退出会丢数据，`select!` 丢掉的分支还要保证状态一致。

## `Stream` 的形状

`Stream` 的核心方法和 `Future` 很像：

```rust
pub trait Stream {
    type Item;

    fn poll_next(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Self::Item>>;
}
```

`Poll::Ready(Some(item))` 表示拿到一个值，`Poll::Ready(None)` 表示流结束，`Poll::Pending` 表示暂时没有数据，waker 会在有新数据时被调用。

和 `Future` 一样，`Stream` 是惰性的。创建流不会开始工作，调用 `next().await` 才会推进。

最直接的消费方式：

```rust
use tokio_stream::StreamExt;

#[tokio::main]
async fn main() {
    let mut stream = tokio_stream::iter([1, 2, 3]);
    let mut values = Vec::new();

    while let Some(value) = stream.next().await {
        values.push(value);
    }

    assert_eq!(values, vec![1, 2, 3]);
}
```

`tokio_stream::iter` 把普通迭代器包成流。`StreamExt::next()` 返回 `Option<Item>`，`None` 时循环结束。

`next()` 需要 `Self: Unpin`。`tokio_stream::iter` 是 `Unpin` 的，直接调用没问题；`async_stream::stream!`、`buffered` 这类组合器经常不是 `Unpin`，要先固定：

```rust
use futures::pin_mut;
use futures::stream::{self, StreamExt};

#[tokio::main]
async fn main() {
    let stream = stream::iter(0..3)
        .map(|value| async move { value * 2 })
        .buffered(2);

    pin_mut!(stream);

    let mut values = Vec::new();
    while let Some(value) = stream.next().await {
        values.push(value);
    }

    assert_eq!(values, vec![0, 2, 4]);
}
```

`pin_mut!` 把流固定在栈上。Tokio 里也可以用 `tokio::pin!`，作用一样。

## 自己实现一个 `Stream`

手写 `Stream` 能看清状态机怎么保存进度：

```rust
use futures::{Stream, StreamExt};
use std::pin::Pin;
use std::task::{Context, Poll};

struct Countdown(u32);

impl Stream for Countdown {
    type Item = u32;

    fn poll_next(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<Option<u32>> {
        let this = self.get_mut();

        if this.0 == 0 {
            Poll::Ready(None)
        } else {
            let value = this.0;
            this.0 -= 1;
            Poll::Ready(Some(value))
        }
    }
}

#[tokio::main]
async fn main() {
    let mut stream = Countdown(3);
    let mut values = Vec::new();

    while let Some(value) = stream.next().await {
        values.push(value);
    }

    assert_eq!(values, vec![3, 2, 1]);
}
```

`Countdown` 每次 `poll_next` 返回一个值，状态 `0` 时返回 `None`。如果流需要等待外部事件，就返回 `Pending`，并在事件到达时调用 `cx.waker().wake_by_ref()`。

真实流很少手写 `poll_next`。`futures::stream::unfold` 可以把一个状态和一个异步函数变成流：

```rust
use futures::pin_mut;
use futures::stream::{self, StreamExt};

#[tokio::main]
async fn main() {
    let values = stream::unfold(0, |state| async move {
        if state < 3 {
            Some((state, state + 1))
        } else {
            None
        }
    });

    pin_mut!(values);

    let mut out = Vec::new();
    while let Some(value) = values.next().await {
        out.push(value);
    }

    assert_eq!(out, vec![0, 1, 2]);
}
```

`unfold` 的闭包返回 `Option<(Item, State)>`，`None` 结束流。它适合“读一批、算一下、再读一批”的流式逻辑；手写状态机适合对性能或取消行为有精确要求的场景。`async-stream` 的 `stream!` 宏也能做同样的事，需要额外引入依赖。

## 适配器：`map`、`filter`、`buffered`

`StreamExt` 提供和迭代器类似的适配器：

| 适配器 | 作用 |
| --- | --- |
| `map` | 转换每个元素 |
| `filter` | 按条件保留元素 |
| `take` | 只取前 N 个 |
| `skip` | 跳过前 N 个 |
| `chunks` | 按数量分批 |
| `buffered(n)` | 并发处理，保持原顺序 |
| `buffer_unordered(n)` | 并发处理，按完成顺序返回 |
| `for_each_concurrent(n, f)` | 限制并发执行副作用 |

`buffered` 和 `buffer_unordered` 的区别在输出顺序。前者保持输入顺序，后者谁先完成谁先返回。两者都只维持最多 `n` 个未完成的 future。

```rust
use futures::stream::{self, StreamExt};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[tokio::main]
async fn main() {
    let active = Arc::new(AtomicUsize::new(0));
    let peak = Arc::new(AtomicUsize::new(0));

    let results: Vec<usize> = stream::iter(0..10)
        .map(|i| {
            let active = Arc::clone(&active);
            let peak = Arc::clone(&peak);

            async move {
                let now = active.fetch_add(1, Ordering::SeqCst) + 1;
                peak.fetch_max(now, Ordering::SeqCst);

                tokio::time::sleep(Duration::from_millis(5)).await;
                active.fetch_sub(1, Ordering::SeqCst);
                i
            }
        })
        .buffer_unordered(3)
        .collect()
        .await;

    assert_eq!(results.len(), 10);
    assert!(peak.load(Ordering::SeqCst) <= 3);
}
```

`buffer_unordered(3)` 限制同时进行的 future 数量。`peak` 用来记录实际并发峰值，断言它不超过 3。这个例子用真实 `sleep` 是为了让并发窗口可见；测试里可以换成暂停时间或直接检查逻辑。

## 背压：让生产者等消费者

流本身是拉取模型：消费者调用 `next()`，流才产出下一个值。背压要做的是把这个拉取节奏传给生产者，避免生产者无限往队列里塞。

Tokio 的 `mpsc::channel(capacity)` 有界。队列满时，`send().await` 会等待；`try_send` 会返回 `Full`：

```rust
use tokio::sync::mpsc;

#[tokio::main]
async fn main() {
    let (tx, mut rx) = mpsc::channel::<i32>(1);

    tx.send(1).await.unwrap();

    match tx.try_send(2) {
        Err(mpsc::error::TrySendError::Full(value)) => assert_eq!(value, 2),
        other => panic!("unexpected result: {other:?}"),
    }

    assert_eq!(rx.recv().await, Some(1));
    tx.send(2).await.unwrap();
    assert_eq!(rx.recv().await, Some(2));
}
```

容量是 1，第一条消息占满队列后，`try_send(2)` 立即返回 `Full(2)`。`send(2).await` 则会等到消费者取走第一条。

把接收端包成 `ReceiverStream`，就能用 `StreamExt` 的适配器处理：

```rust
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use tokio_stream::StreamExt;

#[tokio::main]
async fn main() {
    let (tx, rx) = mpsc::channel(2);

    tokio::spawn(async move {
        for i in 0..5 {
            if tx.send(i).await.is_err() {
                break;
            }
        }
    });

    let mut stream = ReceiverStream::new(rx);
    let mut values = Vec::new();
    while let Some(value) = stream.next().await {
        values.push(value);
    }

    assert_eq!(values, vec![0, 1, 2, 3, 4]);
}
```

容量 2 意味着生产者最多领先消费者两个值。消费者处理慢时，`send` 会停在 `.await`，生产者不会继续往内存里堆数据。

`unbounded_channel` 没有这个限制，发送永不等待。它适合确实需要突发缓冲、并且能保证消费端跟得上的场景；否则队列会一直涨，直到内存耗尽。

`for_each_concurrent(n, ...)` 是另一种限流方式：

```rust
use futures::stream::{self, StreamExt};

#[tokio::main]
async fn main() {
    stream::iter(0..10)
        .for_each_concurrent(3, |i| async move {
            println!("{i}");
        })
        .await;
}
```

它限制同时执行的 future 数量，但不会限制上游生产速度。上游是无限流时，仍然要配合有界通道或 `take`。

## 取消安全：`select!` 丢掉分支之后

`select!` 会同时等待多个分支，第一个完成的分支胜出，其他分支的 future 被 drop。这里的“取消安全”指的是：分支 future 被 drop 后，不会留下不一致的状态，也不会丢掉不该丢的数据。

`StreamExt::next()` 通常是取消安全的。它只是推进流，取消时没有取走元素，下一次 `next()` 还能拿到同一个值。`mpsc::Receiver::recv()` 也是取消安全的，取消后消息仍留在通道里。

```rust
use tokio::sync::mpsc;

#[tokio::main]
async fn main() {
    let (tx, mut rx) = mpsc::channel(1);

    tokio::spawn(async move {
        tx.send(1).await.unwrap();
        tx.send(2).await.unwrap();
    });

    let mut got = Vec::new();
    loop {
        tokio::select! {
            Some(value) = rx.recv() => got.push(value),
            else => break,
        }
    }

    assert_eq!(got, vec![1, 2]);
}
```

`select!` 的 `else` 在所有分支都失效时执行。`rx.recv()` 返回 `None` 后，`Some(value)` 模式不再匹配，分支失效，循环退出。

更常见的结构是把数据分支和关闭信号放在一起：

```rust
tokio::select! {
    Some(item) = rx.recv() => {
        handle(item).await;
    }
    _ = shutdown.recv() => {
        break;
    }
}
```

`rx.recv()` 被取消不会丢消息；`handle(item).await` 位于分支体里，一旦分支被选中就会执行到结束。外层 future 被 drop 时，`handle` 也会在下一个暂停点被取消。

需要特别注意带缓冲的适配器。`buffer_unordered`、`buffered` 内部已经启动了若干 future，drop 整个流会把这些 future 一起取消；已经完成但还没被 `next()` 取走的结果也会丢失。做“处理完再退出”的关闭流程时，要先把流消费完，或者显式等待正在处理的任务。

`select!` 默认随机选择就绪分支。需要固定优先级时加 `biased;`，但不要用 `biased` 掩盖逻辑上的竞态。

## 错误流：`Result` 作为 Item

流里的元素可以是 `Result<T, E>`。`TryStreamExt` 提供 `try_next`、`try_collect`、`try_for_each` 等方法，遇到第一个错误就停止：

```rust
use futures::stream::{self, StreamExt, TryStreamExt};

#[tokio::main]
async fn main() {
    let values = stream::iter(["1", "2", "x", "4"])
        .map(|value| value.parse::<i32>());

    let result: Result<Vec<_>, _> = values.try_collect().await;
    assert!(result.is_err());
}
```

`try_collect` 会在 `"x"` 处返回 `Err`，后面的 `"4"` 不再处理。需要保留部分成功结果时，用 `filter_map` 把错误转成日志，或者手动 `match` 每个元素。

错误流适合 I/O：读文件、解析行、发请求都会失败。把错误留在 `Item` 里，调用方可以决定重试、跳过还是终止，不需要让整个流 panic。

## 检查清单

- `Stream` 用 `poll_next` 推进，`None` 表示结束，`Pending` 前要安排 waker。
- `next()` 需要 `Unpin`，组合器不是 `Unpin` 时用 `pin_mut!` 或 `tokio::pin!`。
- `buffered` 保持顺序，`buffer_unordered` 按完成顺序返回，两者都用 `n` 限制在途任务。
- 有界 `mpsc` 的 `send().await` 会背压，`try_send` 返回 `Full`；`unbounded_channel` 不背压。
- 消费者慢时不要用无限队列硬扛，容量要按内存和处理速度设。
- `select!` 会 drop 输掉的分支；`next()` 和 `recv()` 通常取消安全，带缓冲的组合器要额外小心。
- `select!` 的分支体一旦选中会继续执行，外层 future 被 drop 才会取消它。
- 错误流用 `Result` 作为 `Item`，`try_collect` 遇到第一个错误就停止。
- 关闭流程要区分“停止接收新数据”和“等待在途任务完成”。

Stream 把异步代码从单个 future 扩展到连续数据。背压决定它会不会吃内存，取消安全决定它在退出时会不会丢状态。

## 相关链接

- [Tokio 官方教程：Streams](https://tokio.rs/tokio/tutorial/streams)
