---
title: "标准库与异步编程"
date: 2027-01-23T10:00:00+08:00
description: "从 std 的路径、I/O、时间与同步原语讲到 Future、Waker、Pin 和异步运行时，把标准库与异步调度之间的边界接起来。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "标准库", "异步", "Future", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

前面已经用过 `Vec`、`HashMap`、`fs`、`TcpStream`，也写过 `async fn`、`tokio::spawn` 和 `select!`。这些内容分别落在标准库和异步运行时两边，中间靠一套很小的协议连接：`Future`、`Poll`、`Waker` 和 `Pin`。

这一篇先补齐标准库里最常用的几块，再拆开 `async/await` 的编译结果，手写一个定时器和 executor。读完应该能分清哪些能力由 `std` 提供，哪些必须交给运行时。

## `std`、`alloc` 和 `core`

Rust 的标准库分成三层：

| 层 | 提供什么 | 典型场景 |
| --- | --- | --- |
| `core` | 不依赖堆和操作系统的语言基础 | 嵌入式、内核、`no_std` |
| `alloc` | `Box`、`Vec`、`String`、`Rc`、`Arc` | 有分配器但没有完整操作系统 |
| `std` | 文件、网络、线程、时间、同步原语 | 桌面、服务器、命令行工具 |

`std` 重新导出了 `core` 和 `alloc` 的大部分内容。普通项目只写 `use std::...` 就够了；写 `no_std` 时才需要直接依赖 `core` 和 `alloc`。

`std::prelude` 会自动导入常用的类型和 trait，比如 `Vec`、`String`、`Option`、`Result`、`Iterator`、`Clone`、`Drop`。其余模块要显式引入：

```rust
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
```

标准库文档按模块组织。查 API 时先确定模块，再看类型和 trait，比在搜索引擎里翻旧文章可靠。

## 路径：`Path` 和 `PathBuf`

`Path` 是 borrowed 的路径切片，`PathBuf` 是拥有所有权的路径缓冲区，关系类似 `str` 和 `String`。路径可能包含非 UTF-8 字节，所以标准库用 `OsStr` 表示路径片段，不强制转成 `String`。

拼接路径用 `join`，不要用字符串加号。`join` 会处理分隔符，遇到绝对路径时还会替换掉前面的部分：

```rust
use std::path::{Path, PathBuf};

fn main() {
    let path = Path::new("posts/rust/std.md");

    println!("{}", path.parent().unwrap().display());
    println!("{}", path.file_stem().unwrap().to_string_lossy());
    println!("{}", path.extension().unwrap().to_string_lossy());

    let mut output = PathBuf::from("dist");
    output.push("rust");
    output.set_extension("html");

    println!("{}", output.display());
}
```

输出：

```text
posts/rust
std
md
dist/rust.html
```

`display()` 返回一个实现了 `Display` 的适配器，适合打印，不会产生新的 `String`。需要真正拿到字符串时用 `to_str()`，路径不是合法 UTF-8 时它返回 `None`；`to_string_lossy()` 会把非法字节替换成 `�`。

`Path::new` 不分配内存，适合函数参数；需要返回或修改路径时用 `PathBuf`。`PathBuf` 实现了 `Deref<Target = Path>`，所以 `Path` 上的方法可以直接在 `PathBuf` 上调用。

## 文件与目录

`std::fs` 提供跨平台的文件系统操作。最常用的是几个快捷函数：

```rust
use std::fs;
use std::io;
use std::path::Path;

fn load(path: &Path) -> io::Result<String> {
    fs::read_to_string(path)
}

fn save(path: &Path, text: &str) -> io::Result<()> {
    fs::write(path, text)
}

fn main() -> io::Result<()> {
    let dir = Path::new("target/example");
    fs::create_dir_all(dir)?;

    let file = dir.join("note.txt");
    save(&file, "hello\n")?;
    println!("{}", load(&file)?);

    Ok(())
}
```

`read_to_string` 要求内容必须是合法 UTF-8。读二进制文件用 `fs::read`，返回 `Vec<u8>`。写入时 `fs::write` 会创建文件或截断已有文件，不会自动创建父目录，所以前面先调用了 `create_dir_all`。

遍历目录用 `read_dir`。它返回的迭代器顺序没有保证，需要稳定顺序时自己排序：

```rust
use std::fs;
use std::io;
use std::path::Path;

fn rust_files(dir: &Path) -> io::Result<Vec<String>> {
    let mut files = Vec::new();

    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();

        if path.extension().is_some_and(|ext| ext == "rs") {
            files.push(path.display().to_string());
        }
    }

    files.sort();
    Ok(files)
}

fn main() -> io::Result<()> {
    for file in rust_files(Path::new("src"))? {
        println!("{file}");
    }

    Ok(())
}
```

`entry?` 处理的是遍历过程中单个目录项的错误，`read_dir(dir)?` 处理的是打开目录本身的错误。两层错误都要处理，不能只在外层写一个 `?`。

`metadata` 可以拿到文件大小、权限、修改时间等信息；`canonicalize` 会解析符号链接并返回绝对路径。删除目录时 `remove_dir` 只能删空目录，`remove_dir_all` 会递归删除，调用前要确认路径。

## 读写抽象：`Read`、`Write`、`BufRead`

`std::io` 的核心是三个 trait：

| trait | 主要方法 | 实现者 |
| --- | --- | --- |
| `Read` | `read`、`read_to_end`、`read_to_string` | `File`、`TcpStream`、`Cursor` |
| `Write` | `write`、`write_all`、`flush` | `File`、`TcpStream`、`Vec<u8>` |
| `BufRead` | `read_line`、`lines`、`fill_buf` | `BufReader`、`Cursor` |

面向 trait 写代码，输入可以是文件、网络连接，也可以是内存里的 `Cursor`。测试时用 `Cursor` 代替真实文件，不需要碰磁盘：

```rust
use std::io::{self, BufRead};

fn main() -> io::Result<()> {
    let input = b"alpha\nbeta\ngamma\n";
    let cursor = io::Cursor::new(input);

    let mut count = 0;
    for line in cursor.lines() {
        let line = line?;
        if !line.trim().is_empty() {
            count += 1;
            println!("{count}: {line}");
        }
    }

    Ok(())
}
```

`lines()` 会去掉行尾的 `\n` 或 `\r\n`，返回 `io::Result<String>`。文件内容不是合法 UTF-8 时，迭代到那一行会返回错误。

直接对 `File` 或 `TcpStream` 做很多次小读写，每次都可能触发系统调用。`BufReader` 和 `BufWriter` 在用户态加一层缓冲区，把多次小操作合并成少量系统调用：

```rust
use std::io::{self, Write};

fn main() -> io::Result<()> {
    let mut buffer = Vec::new();

    {
        let mut writer = io::BufWriter::new(&mut buffer);
        writer.write_all(b"hello\n")?;
        writer.write_all(b"world\n")?;
        writer.flush()?;
    }

    println!("{}", String::from_utf8(buffer).unwrap());
    Ok(())
}
```

`BufWriter` 在 `Drop` 时会尝试 flush，但析构函数里发生的错误会被忽略。需要知道写入是否成功时，显式调用 `flush()`。

`Read::read` 和 `Write::write` 都允许只处理一部分数据。业务代码通常用 `read_exact`、`read_to_end`、`write_all`，它们会循环到完成或遇到错误。自己处理返回值时，要准备好面对短读和短写。

## 时间：单调时钟和墙上时钟

`std::time` 有三个常用类型：

- `Duration` 表示时间跨度，内部是秒和纳秒。
- `Instant` 表示单调时钟上的时间点，适合测耗时和实现超时。
- `SystemTime` 表示系统墙上时钟，适合记录时间戳。

`Instant` 不受系统时间调整影响，后创建的 `Instant` 不会早于先创建的。测量一段代码跑了多久，用 `Instant::now()` 和 `elapsed()`：

```rust
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn main() {
    let start = Instant::now();
    std::thread::sleep(Duration::from_millis(20));
    println!("elapsed: {:?}", start.elapsed());

    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap();
    println!("unix seconds: {}", since_epoch.as_secs());
}
```

`SystemTime` 可能因为系统校时而向前或向后跳，不能拿它算稳定耗时。需要和外部世界交换时间时用它，需要测量间隔时用 `Instant`。

`Duration` 提供 `from_secs`、`from_millis`、`from_micros`、`from_nanos`，也提供 `checked_add`、`saturating_add`、`as_secs_f64` 等方法。把用户输入直接转成 `Duration` 时要处理零值、负数和溢出。

## 共享状态与一次性初始化

`std::sync` 提供线程间共享数据需要的工具：

| 类型 | 用途 |
| --- | --- |
| `Arc<T>` | 多线程共享所有权 |
| `Mutex<T>` | 一次只允许一个线程访问 |
| `RwLock<T>` | 多读单写 |
| `mpsc` | 多生产者、单消费者通道 |
| `OnceLock<T>` | 全局值的一次性初始化 |
| `Barrier` | 让多个线程在某个点汇合 |
| `Condvar` | 条件变量，配合 `Mutex` 等待事件 |

`Mutex<T>` 把数据和锁放在一起，锁的生命周期由 `MutexGuard` 管理。guard 离开作用域时自动解锁，所以临界区应该尽量短。

全局配置适合用 `OnceLock`：

```rust
use std::sync::OnceLock;

struct Config {
    workers: usize,
}

static CONFIG: OnceLock<Config> = OnceLock::new();

fn config() -> &'static Config {
    CONFIG.get_or_init(|| Config { workers: 4 })
}

fn main() {
    println!("{}", config().workers);
    println!("{}", std::ptr::eq(config(), config()));
}
```

`get_or_init` 在多个线程同时调用时只会执行一次初始化。`OnceLock` 适合运行期间只写一次的值；需要每次读取都可能变化时，仍然要用锁或原子类型。

`std::sync::mpsc` 的通道是同步通道，发送和接收都会阻塞线程。异步代码里需要 `.await` 的通道时，用运行时提供的异步通道，比如 Tokio 的 `mpsc`。

## 网络：标准库只到阻塞接口

`std::net` 提供 `TcpListener`、`TcpStream`、`UdpSocket` 和地址类型。它们对应操作系统里的阻塞 socket：

```rust
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;

fn main() -> std::io::Result<()> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let addr = listener.local_addr()?;

    let server = thread::spawn(move || -> std::io::Result<()> {
        let (mut stream, _) = listener.accept()?;
        let mut buf = [0u8; 5];
        stream.read_exact(&mut buf)?;
        stream.write_all(&buf)?;
        Ok(())
    });

    let mut client = TcpStream::connect(addr)?;
    client.write_all(b"hello")?;

    let mut reply = [0u8; 5];
    client.read_exact(&mut reply)?;
    println!("{}", String::from_utf8_lossy(&reply));

    server.join().unwrap()?;
    Ok(())
}
```

`accept()` 会阻塞当前线程，直到有连接进来；`read()` 和 `write()` 也可能阻塞。把这样的调用放进 async 任务，会占住执行器的工作线程，其他任务跟着排队。

标准库有 `set_nonblocking`，可以把 socket 切成非阻塞模式，但之后要自己处理 `WouldBlock`、注册感兴趣的事件、等待操作系统通知。`std` 没有提供这套事件循环，所以实际项目会用 Tokio、async-std 或自己接 `mio`。

## `async fn` 编译成了什么

`async fn` 调用时不会立刻执行函数体，它返回一个实现了 `Future` 的匿名类型：

```rust
async fn answer() -> u8 {
    println!("running");
    42
}

fn main() {
    let future = answer();
    println!("created");
    drop(future);
}
```

这段程序只打印 `created`。`answer()` 里的 `println!` 要等 future 被 poll 才会执行。future 被丢弃后，函数体再也没有机会运行。

编译器会把 `async` 函数体改写成状态机。每个 `.await` 是一个可能暂停的点，局部变量和跨 `await` 的临时值都保存在状态机里。状态机实现 `Future`，`poll` 每次从上次暂停的位置继续，直到返回 `Poll::Ready`。

`Future` 的定义很短：

```rust
pub trait Future {
    type Output;

    fn poll(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Self::Output>;
}

pub enum Poll<T> {
    Ready(T),
    Pending,
}
```

`poll` 返回 `Ready(value)` 表示完成，返回 `Pending` 表示暂时不能继续。返回 `Pending` 之前，future 必须通过 `cx.waker()` 安排一次唤醒；否则执行器不知道该在什么时候再 poll 它。

可以手写一个永远立即完成的 future：

```rust
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll, Waker};

struct Ready(u8);

impl Future for Ready {
    type Output = u8;

    fn poll(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<u8> {
        Poll::Ready(self.get_mut().0)
    }
}

fn main() {
    let mut future = Ready(7);
    let waker = Waker::noop();
    let mut context = Context::from_waker(waker);
    let mut future = Pin::new(&mut future);

    println!("{:?}", future.as_mut().poll(&mut context));
}
```

`Waker::noop()` 返回一个什么都不做的 waker，适合这种立即完成的例子。真实 future 不能忽略 `cx.waker()`，否则执行器可能永远不再 poll 它。

## 手写一个定时 Future

下面这个 `Delay` 用后台线程睡眠，时间到了就把共享状态标记为完成，并调用保存的 `Waker`。`block_on` 是最小执行器：它反复 poll future，遇到 `Pending` 就阻塞当前线程，直到 waker 把它叫醒。

```rust
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Wake, Waker};
use std::thread::{self, Thread};
use std::time::{Duration, Instant};

struct Delay {
    when: Instant,
    state: Arc<Mutex<State>>,
}

struct State {
    fired: bool,
    waker: Option<Waker>,
}

impl Delay {
    fn new(after: Duration) -> Self {
        let when = Instant::now() + after;
        let state = Arc::new(Mutex::new(State {
            fired: false,
            waker: None,
        }));

        let thread_state = Arc::clone(&state);
        thread::spawn(move || {
            let now = Instant::now();
            if when > now {
                thread::sleep(when - now);
            }

            let waker = {
                let mut state = thread_state.lock().unwrap();
                state.fired = true;
                state.waker.take()
            };

            if let Some(waker) = waker {
                waker.wake();
            }
        });

        Self { when, state }
    }
}

impl Future for Delay {
    type Output = ();

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        let this = self.get_mut();
        let mut state = this.state.lock().unwrap();

        if state.fired || Instant::now() >= this.when {
            state.fired = true;
            return Poll::Ready(());
        }

        state.waker = Some(cx.waker().clone());
        Poll::Pending
    }
}

struct ThreadWaker {
    thread: Thread,
    ready: Arc<AtomicBool>,
}

impl Wake for ThreadWaker {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        self.ready.store(true, Ordering::SeqCst);
        self.thread.unpark();
    }
}

fn block_on<F: Future>(future: F) -> F::Output {
    let mut future = Box::pin(future);
    let thread = thread::current();
    let ready = Arc::new(AtomicBool::new(false));
    let waker = Waker::from(Arc::new(ThreadWaker {
        thread: thread.clone(),
        ready: Arc::clone(&ready),
    }));
    let mut context = Context::from_waker(&waker);

    loop {
        match future.as_mut().poll(&mut context) {
            Poll::Ready(value) => return value,
            Poll::Pending => {
                while !ready.swap(false, Ordering::SeqCst) {
                    thread::park();
                }
            }
        }
    }
}

fn main() {
    let start = Instant::now();

    block_on(async {
        println!("start");
        Delay::new(Duration::from_millis(20)).await;
        println!("after 20ms");
        Delay::new(Duration::from_millis(10)).await;
        println!("after 30ms");
    });

    println!("total: {:?}", start.elapsed());
}
```

这个执行器只处理一个顶层 future。真实运行时还要管理任务队列、多个 worker、定时器堆、I/O 事件和取消信号。

`Delay` 里有一个容易漏掉的顺序：先检查 `fired`，再把 waker 存进去。后台线程可能已经在检查之后、保存 waker 之前完成，所以线程结束时要把 `fired` 设为 `true`；下一次 poll 看到 `fired` 就直接返回 `Ready`，不会丢唤醒。

`Waker` 必须可以克隆和跨线程传递。`Wake` trait 把 `Arc<Self>` 转成 `Waker`，`wake()` 和 `wake_by_ref()` 分别对应消费和借用。`ThreadWaker` 用 `AtomicBool` 记录是否已经唤醒，用 `unpark` 叫醒阻塞的线程。

## `Pin`：future 为什么不能随便移动

`async` 状态机可能保存指向自己字段的引用。一个局部变量跨 `.await` 存活时，状态机里可能同时有值和指向这个值的指针。future 被移动到另一个地址后，指针仍然指向旧地址，解引用就会读到无效数据。

`Pin<P>` 把指针包起来，承诺被指向的值在 pinned 期间不会移动。`Future::poll` 接收 `Pin<&mut Self>`，执行器因此可以在不移动 future 的前提下轮询它。

`Unpin` 是一个 auto trait，表示类型即使被 pin 住也可以安全移动。大多数普通类型都实现了 `Unpin`；编译器生成的 async 状态机通常是 `!Unpin`。`Pin<&mut T>` 上的 `get_mut()` 要求 `T: Unpin`，对 `!Unpin` 的 future 只能使用 `as_mut()` 或 `unsafe` 的 `get_unchecked_mut()`。

实际写法通常是 `Box::pin`：

```rust
use std::future::Future;
use std::pin::Pin;

fn make_future() -> Pin<Box<dyn Future<Output = u8> + Send>> {
    Box::pin(async { 42 })
}

fn main() {
    let _future = make_future();
}
```

`Box::pin` 把 future 放到堆上，地址固定，移动 `Box` 只移动指针。`Pin<Box<dyn Future>>` 还擦除了具体类型，适合把不同 future 放进同一个集合。

栈上也可以 pin：

```rust
use std::future::Future;
use std::pin::Pin;

fn main() {
    let future = async { 7u8 };
    let mut future: Pin<&mut _> = std::pin::pin!(future);
    let _ = future.as_mut();
}
```

`pin!` 把值固定在当前栈帧里，离开作用域时正常析构。它适合短生命周期的 future，不适合需要跨函数返回的 future。

## 运行时到底负责什么

标准库提供 `Future`、`Poll`、`Waker`、`Context`、`Pin`，不提供执行器和 I/O 事件循环。一个完整的异步运行时至少有三部分：

- executor：保存就绪任务，调用 `poll`，在 `Pending` 后把任务挂起。
- reactor：向操作系统注册 socket、文件描述符和定时器，事件到达时唤醒对应任务。
- timer：管理超时和延迟任务，到期后调用 waker。

`futures` crate 提供组合器、通道和工具 future，比如 `join!`、`select!`、`FuturesUnordered`，它本身不是完整运行时。Tokio 提供运行时、异步 TCP/UDP、文件、时间、同步原语和任务管理。

`#[tokio::main]` 展开后会创建 Tokio 运行时并 block_on 主 future。它没有改变 `Future` 的语义，只是把 executor 和 reactor 准备好了。

标准库的 `TcpStream`、`File`、`thread::sleep` 都是阻塞 API。异步任务里调用它们，会阻塞当前 worker 线程。网络请求改用 `tokio::net`，需要等待的时间改用 `tokio::time::sleep`，文件操作可以用 `tokio::fs`，CPU 密集型工作交给 `spawn_blocking` 或独立线程池。

`tokio::fs` 的底层仍然调用阻塞文件 API，只是把它丢到 blocking pool 里执行。它不会把普通文件 I/O 变成操作系统层面的异步 I/O，但能避免卡住 executor。

## 取消、`Drop` 和跨 `await` 的锁

Rust 的 future 取消靠丢弃。`select!` 会让未完成的分支被 drop，`JoinHandle::abort` 会请求取消任务，future 在下一个暂停点停止，局部变量按 `Drop` 清理。

这套机制有两个边界：

- 已经交给阻塞线程池的工作不会因为 future 被 drop 就停止。
- 不是所有操作都能在任意位置安全取消。`read_exact` 读到一半被取消，已经读走的字节不会自动放回。

需要确保资源释放时，把清理逻辑放进 `Drop`，或者用显式的 `shutdown().await`。异步 `Drop` 还没有稳定，不能依赖 `async fn drop`。

另一个常见问题是把 `std::sync::MutexGuard` 持有到 `.await` 之后：

```rust
use std::sync::{Arc, Mutex};

async fn push(state: Arc<Mutex<Vec<String>>>, item: String) {
    let len = {
        let mut guard = state.lock().unwrap();
        guard.push(item);
        guard.len()
    };

    tokio::task::yield_now().await;
    println!("{len}");
}
```

临界区放在块里，guard 在 `.await` 之前释放。`MutexGuard` 不是 `Send`，跨 `await` 持有它会让整个 future 失去 `Send`，无法交给多线程运行时；它还会在等待期间占着锁，拖住其他任务。

需要跨 `await` 修改共享状态时，用运行时提供的异步锁，比如 `tokio::sync::Mutex`。异步锁的 guard 可以跨 `await`，代价是每次加锁都可能让出任务。

## 异步 trait 和对象安全

Rust 1.75 起支持在 trait 里直接写 `async fn`：

```rust
trait Repo {
    async fn find(&self, id: u64) -> Option<String>;
}

struct Memory;

impl Repo for Memory {
    async fn find(&self, id: u64) -> Option<String> {
        (id == 1).then(|| "rust".to_string())
    }
}

fn main() {}
```

这种写法返回的 future 类型由编译器决定，trait 本身不能直接拿来做 trait 对象。`&dyn Repo` 或 `Box<dyn Repo>` 会报错，因为不同的实现返回不同的 future 类型，vtable 里放不下。

需要对象安全时，可以手动返回 boxed future：

```rust
use std::future::Future;
use std::pin::Pin;

trait Repo {
    fn find<'a>(
        &'a self,
        id: u64,
    ) -> Pin<Box<dyn Future<Output = Option<String>> + Send + 'a>>;
}

struct Memory;

impl Repo for Memory {
    fn find<'a>(
        &'a self,
        id: u64,
    ) -> Pin<Box<dyn Future<Output = Option<String>> + Send + 'a>> {
        Box::pin(async move {
            (id == 1).then(|| "rust".to_string())
        })
    }
}

fn main() {}
```

`async-trait` crate 会自动生成类似的 boxed future，省掉手写签名。代价是每次调用多一次堆分配和动态分发。

trait 里的 `async fn` 不保证返回的 future 是 `Send`。要把 `impl Repo` 交给 `tokio::spawn`，需要额外约束，或者改用返回 `impl Future + Send` 的写法。编译器在跨线程边界会检查这一点。

## 检查清单

- `core` 不依赖堆和操作系统，`alloc` 提供堆类型，`std` 提供文件、网络、线程和时间。
- 路径用 `Path` 和 `PathBuf`，拼接用 `join`，打印用 `display()`。
- `fs::read_to_string` 只适合 UTF-8 文本，二进制用 `fs::read`。
- 小规模读写套 `BufReader` 或 `BufWriter`，`BufWriter` 结束前显式 `flush()`。
- 测耗时用 `Instant`，记录时间戳用 `SystemTime`。
- 共享状态用 `Arc<Mutex<T>>` 或 `Arc<RwLock<T>>`，全局初始化用 `OnceLock`。
- `std::net` 是阻塞 API，异步网络用运行时的 socket。
- `async fn` 返回 future，future 不 poll 就不执行。
- `poll` 返回 `Pending` 前必须保存并安排 `Waker`。
- `Pin` 保证 future 不被移动，`Box::pin` 是最常见的固定方式。
- 标准库没有 executor 和 reactor，Tokio 这类运行时补齐了这两块。
- 不要在 async 任务里调用阻塞 API，也不要把 `MutexGuard` 持有到 `.await` 之后。
- 取消靠 drop，阻塞任务和部分 I/O 操作不会在任意点安全取消。
- trait 里的 `async fn` 默认不是对象安全的，需要 `dyn` 时用 boxed future 或 `async-trait`。

标准库给出类型、trait 和阻塞接口，异步运行时给出调度器、事件循环和异步 I/O。把这条边界认清，读运行时的源码或自己写一个小 executor 都不会迷路。

## 相关链接

- [Rust 标准库文档](https://doc.rust-lang.org/std/)
