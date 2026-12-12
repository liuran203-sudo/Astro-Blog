---
title: "链表与Cargo"
date: 2027-01-26T10:00:00+08:00
description: "用 Box、Option 和 Rc 写出可用的单向链表，再用 Cargo 把它组织成 crate、测试与 workspace，最后对照 LeetCode 的 ListNode 和 TreeNode 定义。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "链表", "Cargo", "数据结构", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

链表是所有权模型的一块试金石。一个节点要指向下一个节点，递归类型必须有间接层，删除节点要处理析构顺序，共享尾部又会把 `Rc` 和 `RefCell` 拉进来。

Cargo 则负责把写好的一堆 `.rs` 文件组织成 crate、测试、示例和 workspace。这一篇先实现几种链表，再把项目按 Cargo 的方式整理出来。

指针那篇已经拆过 `Box`、`Rc`、`RefCell` 的语义，这里直接看它们落到链表上会变成什么形状。

## 第一版：枚举加 `Box`

按照代数数据类型的写法，链表可以写成“空，或者一个元素后面跟着一个链表”：

```rust
enum List {
    Empty,
    Elem(i32, List),
}
```

编译器会直接拒绝，报 `E0072`：递归类型有无限大小。`List` 的一个变体里又包含 `List`，编译器无法在编译期为它算出固定长度。

错误信息会提示插入间接层，把递归的字段放进 `Box`、`Rc` 或引用。用 `Box` 改写：

```rust
enum List {
    Empty,
    Elem(i32, Box<List>),
}
```

这样能编译，但布局并不好。`Empty` 变体仍然要按最大的变体分配空间，最后一个节点会带着一块用不上的“垃圾”空间。拆分链表时，还可能要把节点从堆上搬回栈上。

更常见的写法是把“节点”和“链表”分开：

```rust
pub struct List<T> {
    head: Link<T>,
}

type Link<T> = Option<Box<Node<T>>>;

struct Node<T> {
    elem: T,
    next: Link<T>,
}
```

`List` 只有一个字段，大小和一个 `Link<T>` 相同。`Link<T>` 是 `Option<Box<Node<T>>>`，空链表就是 `None`，非空就是 `Some(Box<Node<T>>)`。

`Option<Box<T>>` 能享受空指针优化：`None` 用空指针表示，`Some` 直接存指针，不需要额外的标签位。`Box<T>`、`&T`、`&mut T`、`Rc<T>`、`Arc<T>`、`Vec<T>` 放进 `Option` 时通常都没有额外开销。

`List` 的字段保持私有，外部只能通过方法操作。这样以后换布局时，不需要改调用方。

## `push`、`pop` 和 `peek`

先写构造、入栈、出栈和查看栈顶：

```rust
pub struct List<T> {
    head: Link<T>,
}

type Link<T> = Option<Box<Node<T>>>;

struct Node<T> {
    elem: T,
    next: Link<T>,
}

impl<T> List<T> {
    pub fn new() -> Self {
        List { head: None }
    }

    pub fn push(&mut self, elem: T) {
        let new_node = Box::new(Node {
            elem,
            next: self.head.take(),
        });

        self.head = Some(new_node);
    }

    pub fn pop(&mut self) -> Option<T> {
        self.head.take().map(|node| {
            self.head = node.next;
            node.elem
        })
    }

    pub fn peek(&self) -> Option<&T> {
        self.head.as_ref().map(|node| &node.elem)
    }

    pub fn peek_mut(&mut self) -> Option<&mut T> {
        self.head.as_mut().map(|node| &mut node.elem)
    }
}

fn main() {
    let mut list = List::new();

    assert_eq!(list.pop(), None);

    list.push(1);
    list.push(2);
    list.push(3);

    assert_eq!(list.peek(), Some(&3));
    assert_eq!(list.pop(), Some(3));
    assert_eq!(list.pop(), Some(2));

    list.push(4);
    assert_eq!(list.pop(), Some(4));
    assert_eq!(list.pop(), Some(1));
    assert_eq!(list.pop(), None);
}
```

`push` 里最关键的是 `self.head.take()`。`Option::take` 把 `self.head` 替换成 `None`，返回原来的值，所有权完整地交给新节点。这样不需要 `clone`，也不会出现“从借用里搬走值”的错误。

`pop` 先 `take` 出头节点，再把 `node.next` 放回 `self.head`，最后返回 `node.elem`。`node` 在闭包结束时析构，`Box` 随之释放。

`peek` 用 `as_ref` 拿到 `Option<&Box<Node<T>>>`，再映射到 `&T`。`peek_mut` 用 `as_mut` 拿到 `Option<&mut Box<Node<T>>>`，再映射到 `&mut T`。

如果直接对 `self.head` 调 `map`，会把 `Option` 移走，后面的 `self` 就不完整了。`as_ref` 和 `as_mut` 是这里必须区分的两个入口。

## 手写 `Drop`，避免递归爆栈

链表很长时，默认析构会沿着 `Box<Node>` 一层层递归调用 `drop`。十万个节点足够把栈打穿：

```rust
impl<T> Drop for List<T> {
    fn drop(&mut self) {
        let mut cur_link = self.head.take();

        while let Some(mut boxed_node) = cur_link {
            cur_link = boxed_node.next.take();
        }
    }
}
```

循环每次拿走当前节点的 `next`，把 `cur_link` 换成下一个节点。`boxed_node` 在循环体结束时析构，此时它的 `next` 已经是 `None`，不会继续递归。

这段 `Drop` 只移动 `Box` 指针，不移动节点里的 `T`。链表里存的是大对象时，这个差别很明显。

`Drop` 里不能再调用 `self.pop()`，因为 `pop` 返回 `Option<T>`，会把元素本身搬出来；手写析构只关心节点指针，效率更高。

## 共享尾部：`Rc` 版持久链表

单向链表可以做成持久数据结构：每次修改都返回一个新链表，旧链表保持不变。多个链表共享尾部节点，用 `Rc` 计数：

```rust
use std::rc::Rc;

pub struct List<T> {
    head: Link<T>,
}

type Link<T> = Option<Rc<Node<T>>>;

struct Node<T> {
    elem: T,
    next: Link<T>,
}

impl<T> List<T> {
    pub fn new() -> Self {
        List { head: None }
    }

    pub fn prepend(&self, elem: T) -> List<T> {
        List {
            head: Some(Rc::new(Node {
                elem,
                next: self.head.clone(),
            })),
        }
    }

    pub fn tail(&self) -> List<T> {
        List {
            head: self.head.as_ref().and_then(|node| node.next.clone()),
        }
    }

    pub fn head(&self) -> Option<&T> {
        self.head.as_ref().map(|node| &node.elem)
    }
}

impl<T> Drop for List<T> {
    fn drop(&mut self) {
        let mut head = self.head.take();

        while let Some(node) = head {
            if let Ok(mut node) = Rc::try_unwrap(node) {
                head = node.next.take();
            } else {
                break;
            }
        }
    }
}

fn main() {
    let list = List::new();
    let list = list.prepend(1).prepend(2).prepend(3);

    assert_eq!(list.head(), Some(&3));

    let list = list.tail();
    assert_eq!(list.head(), Some(&2));

    let list = list.tail();
    assert_eq!(list.head(), Some(&1));

    let list = list.tail();
    assert_eq!(list.head(), None);
}
```

`prepend` 不改原链表，它创建一个新头节点，`next` 指向旧头节点。`tail` 返回去掉头节点后的链表，新旧两个链表共享后面的节点。

`Drop` 不能直接递归释放。`Rc::try_unwrap` 只在引用计数为 1 时成功，成功就拿到节点所有权，继续往后走；失败说明还有别的链表引用这个节点，当前链表不能把它拆掉，直接停止。

`Rc` 只能用在单线程。跨线程共享尾部时换成 `Arc`，代价是原子计数。

这种结构适合需要保留历史版本、频繁取尾部的场景。随机访问仍然要线性遍历，按索引取值不如 `Vec`。

## 双向链表：`Rc<RefCell>` 的代价

双向链表每个节点同时有 `prev` 和 `next`，链表本身还要有 `head` 和 `tail`：

```rust
use std::cell::RefCell;
use std::rc::Rc;

type Link<T> = Option<Rc<RefCell<Node<T>>>>;

struct Node<T> {
    elem: T,
    prev: Link<T>,
    next: Link<T>,
}

pub struct List<T> {
    head: Link<T>,
    tail: Link<T>,
}

impl<T> Node<T> {
    fn new(elem: T) -> Rc<RefCell<Self>> {
        Rc::new(RefCell::new(Node {
            elem,
            prev: None,
            next: None,
        }))
    }
}

impl<T> List<T> {
    pub fn new() -> Self {
        List {
            head: None,
            tail: None,
        }
    }

    pub fn push_front(&mut self, elem: T) {
        let new_head = Node::new(elem);

        match self.head.take() {
            Some(old_head) => {
                old_head.borrow_mut().prev = Some(new_head.clone());
                new_head.borrow_mut().next = Some(old_head);
                self.head = Some(new_head);
            }
            None => {
                self.tail = Some(new_head.clone());
                self.head = Some(new_head);
            }
        }
    }
}
```

`push_front` 需要同时更新旧头的 `prev`、新头的 `next` 和链表的 `head`。空链表还要把 `tail` 一起指向新节点。

这段代码能编译，但运行时仍然有成本：

- `Rc<RefCell<T>>` 每次借用都做运行时检查，两个可变借用同时存在会 panic。
- `Ref` 和 `RefMut` 的生命周期绑在借用上，`peek` 不能直接返回 `&T`，只能返回 `Ref<T>` 或再包一层。
- `Rc` 处理不了引用循环。双向链表本身就是一圈循环，删除时两个端节点的计数可能永远不归零。

常见做法是把 `prev` 改成 `Weak<T>`，让前向指针不拥有节点；或者实现 `Drop`，反复 `pop_front` 把节点逐个拆掉。`Weak` 的升级要处理 `None`，代码会多出一层匹配。

这也是为什么实际项目里，双向链表通常不会作为默认容器。需要两端进出时先用 `VecDeque`，需要稳定地址和侵入式链接时再考虑专门结构。标准库的 `LinkedList` 是双向链表，但按索引访问和遍历的缓存局部性都不如 `Vec`。

## LeetCode 里的 `ListNode` 和 `TreeNode`

刷题时见到的链表定义通常长这样：

```rust
#[derive(PartialEq, Eq, Clone, Debug)]
pub struct ListNode {
    pub val: i32,
    pub next: Option<Box<ListNode>>,
}

impl ListNode {
    #[inline]
    fn new(val: i32) -> Self {
        ListNode { val, next: None }
    }
}

fn reverse_list(mut head: Option<Box<ListNode>>) -> Option<Box<ListNode>> {
    let mut prev = None;

    while let Some(mut node) = head.take() {
        head = node.next.take();
        node.next = prev;
        prev = Some(node);
    }

    prev
}

fn from_vec(values: &[i32]) -> Option<Box<ListNode>> {
    let mut head = None;

    for &val in values.iter().rev() {
        head = Some(Box::new(ListNode { val, next: head }));
    }

    head
}

fn main() {
    let head = from_vec(&[1, 2, 3, 4, 5]);
    let reversed = reverse_list(head);

    assert_eq!(reversed, from_vec(&[5, 4, 3, 2, 1]));
}
```

反转链表的核心是三个指针：`prev`、当前节点和下一个节点。`head.take()` 把当前节点从链表里摘出来，`node.next.take()` 保存剩余部分，再把 `node.next` 指向 `prev`。

`Option<Box<ListNode>>` 和前面的 `Link<T>` 是同一个套路。`take` 用来转移所有权，`as_ref` 用来只读遍历，`as_mut` 用来原地修改。

树节点的定义会复杂一截：

```rust
use std::cell::RefCell;
use std::rc::Rc;

#[derive(Debug, PartialEq, Eq)]
pub struct TreeNode {
    pub val: i32,
    pub left: Option<Rc<RefCell<TreeNode>>>,
    pub right: Option<Rc<RefCell<TreeNode>>>,
}

impl TreeNode {
    #[inline]
    pub fn new(val: i32) -> Self {
        TreeNode {
            val,
            left: None,
            right: None,
        }
    }
}

fn preorder(root: Option<Rc<RefCell<TreeNode>>>) -> Vec<i32> {
    fn walk(node: &Option<Rc<RefCell<TreeNode>>>, out: &mut Vec<i32>) {
        if let Some(node) = node {
            let node = node.borrow();
            out.push(node.val);
            walk(&node.left, out);
            walk(&node.right, out);
        }
    }

    let mut out = Vec::new();
    walk(&root, &mut out);
    out
}

fn main() {
    let root = Rc::new(RefCell::new(TreeNode::new(1)));
    let left = Rc::new(RefCell::new(TreeNode::new(2)));
    let right = Rc::new(RefCell::new(TreeNode::new(3)));

    root.borrow_mut().left = Some(left);
    root.borrow_mut().right = Some(right);

    assert_eq!(preorder(Some(root)), vec![1, 2, 3]);
}
```

树节点用 `Rc<RefCell<TreeNode>>`，因为树节点需要在多处持有同一份所有权，而且树结构需要在构造后修改。`borrow()` 拿到不可变借用，`borrow_mut()` 拿到可变借用。

递归遍历时不要同时持有多个 `borrow_mut()`。`preorder` 只读，持有 `borrow()` 递归没问题；如果要修改节点，先把子节点克隆出来，结束借用后再改。

## 用 Cargo 建一个链表 crate

先创建库项目：

```bash
cargo new --lib list-study
cd list-study
```

目录结构：

```text
list-study/
├── Cargo.toml
├── src
│   └── lib.rs
└── tests
    └── list.rs
```

`Cargo.toml` 是清单，描述包元数据、依赖、特性和构建配置。一个能用的版本大概是这样：

```toml
[package]
name = "list-study"
version = "0.1.0"
edition = "2024"
rust-version = "1.85"
description = "Singly and persistent linked lists for learning Rust ownership"
license = "MIT OR Apache-2.0"
keywords = ["linked-list", "data-structure"]
categories = ["data-structures"]
publish = false

[dependencies]
serde = { version = "1", features = ["derive"], optional = true }

[dev-dependencies]
proptest = "1"

[features]
default = []
serde = ["dep:serde"]

[profile.release]
lto = "thin"
codegen-units = 1
strip = "symbols"
```

`name` 和 `version` 是必填字段。`edition` 决定语言版次，`rust-version` 是最低编译器版本，这两个字段能避免用户在过旧的工具链上遇到一堆莫名其妙的错误。

`description`、`license`、`repository`、`keywords`、`categories` 主要给 crates.io 和 docs.rs 用。`publish = false` 可以防止误发布，内部项目建议加上。

`keywords` 最多 5 个，`categories` 必须从 crates.io 的固定分类里选。`license` 用 SPDX 表达式，双许可写成 `MIT OR Apache-2.0`。

`[dependencies]` 是运行时依赖，`[dev-dependencies]` 只给测试、示例和基准使用，不会传给下游。`[build-dependencies]` 给 `build.rs` 使用。

依赖可以写版本、路径、Git 仓库，也可以按平台引入：

```toml
[dependencies]
serde = { version = "1", features = ["derive"] }
list-core = { path = "../list-core" }
regex = { git = "https://github.com/rust-lang/regex.git", tag = "1.11.1" }

[target.'cfg(windows)'.dependencies]
windows-sys = "0.61"
```

版本号遵循 SemVer。`"1"` 表示 `>=1.0.0, <2.0.0`，`"1.2"` 表示 `>=1.2.0, <2.0.0`。需要精确锁定时写 `"=1.2.3"`，但库 crate 不建议把版本钉死，否则下游很难和你共用依赖。

`features` 用来做条件编译。把 `serde` 声明为可选依赖后，`serde = ["dep:serde"]` 让用户可以通过 `--features serde` 打开它：

```bash
cargo build --features serde
cargo test --all-features
cargo check --no-default-features
```

`dep:` 语法只启用依赖本身，不会额外生成一个同名特性。老项目里常见的 `serde = ["serde"]` 会把特性名和依赖名混在一起，容易冲突。

## workspace：把库和命令行拆开

链表库写完，通常还要一个命令行工具来演示。可以在仓库根目录建一个虚拟 workspace：

```toml
[workspace]
members = ["crates/list", "crates/list-cli"]
resolver = "3"

[workspace.package]
version = "0.1.0"
edition = "2024"
rust-version = "1.85"
license = "MIT OR Apache-2.0"

[workspace.dependencies]
list = { path = "crates/list" }
```

成员包的清单继承公共字段：

```toml
[package]
name = "list-cli"
version.workspace = true
edition.workspace = true
rust-version.workspace = true
license.workspace = true

[dependencies]
list.workspace = true
```

workspace 里的包共享一个 `Cargo.lock` 和一个 `target` 目录。`cargo check --workspace` 会检查所有成员，`cargo test -p list` 只测指定包，`cargo run -p list-cli` 运行命令行工具。

`resolver = "3"` 对应 edition 2024 的依赖解析规则。虚拟 workspace 没有 `package.edition` 可以推断，必须显式写 `resolver`。

公共依赖放在 `[workspace.dependencies]`，成员用 `workspace = true` 继承。版本只在根清单改一次，多个 crate 不会各自漂移。

`[profile.*]` 只在 workspace 根清单生效，成员里的 profile 会被忽略。发布配置、LTO、调试符号这些统一放在根目录。

## 构建配置和常用命令

release 配置可以按项目类型调整：

```toml
[profile.release]
lto = "thin"
codegen-units = 1
strip = "symbols"
```

`lto = "thin"` 做跨 crate 的轻量优化，编译时间比 `"fat"` 短。`codegen-units = 1` 让 LLVM 在一个单元里做更多优化，编译会慢一些。`strip = "symbols"` 去掉符号表，减小二进制体积。

需要区分开发和生产时，可以自定义 profile：

```toml
[profile.profiling]
inherits = "release"
debug = true
strip = "none"
```

然后用 `cargo build --profile profiling` 构建。性能分析需要符号，发布包不需要，这两个场景不要共用一套配置。

常用命令按用途分：

```bash
cargo check
cargo build
cargo run
cargo test
cargo test --doc
cargo clippy --all-targets -- -D warnings
cargo fmt --check
cargo doc --no-deps --open
cargo tree -e features
cargo tree -d
cargo package --list
cargo publish --dry-run
```

`cargo check` 只做类型检查，不生成可执行文件，开发时比 `build` 快。`cargo test` 跑单元测试、集成测试和文档测试；`cargo test --doc` 只跑文档里的示例。

`cargo tree -e features` 看特性从哪来，`cargo tree -d` 找重复依赖。依赖树膨胀时，这两个命令比猜有用。

`cargo package --list` 检查发布包会带哪些文件，`cargo publish --dry-run` 在本地走一遍发布流程，不真正上传。

## `Cargo.toml` 和 `Cargo.lock`

`Cargo.toml` 由人维护，写的是依赖范围和项目元数据。`Cargo.lock` 由 Cargo 生成，记录这次构建实际用了哪个版本、哪个校验和。

应用、命令行工具和 workspace 应该提交 `Cargo.lock`，保证 CI 和部署环境装到同一组版本。库 crate 是否提交按团队约定，至少要在 CI 里固定依赖解析结果，避免今天能过、明天被上游小版本改坏。

`cargo update` 会更新 `Cargo.lock`，但不会改 `Cargo.toml` 里的版本范围。只想升级某个依赖时用 `cargo update -p serde`，不要直接手改 lock 文件。

`Cargo.toml` 里的 `[patch]` 可以临时把某个依赖指向本地路径或 Git 分支，常用于同时改上游库和当前项目。验证完后记得删掉，别把临时覆盖带进发布。

`build.rs` 用于生成代码、编译 C 库、写链接参数。普通链表库不需要它，提前加只会让构建变慢。

## 把链表拆成模块

库 crate 的 `src/lib.rs` 只负责模块声明和对外导出：

```rust
pub mod persistent;
pub mod singly;

pub use persistent::List as PersistentList;
pub use singly::List as SinglyList;
```

`src/singly.rs` 放 `Box` 版单向链表，`src/persistent.rs` 放 `Rc` 版共享链表。外部使用时：

```rust
use list_study::{PersistentList, SinglyList};

fn main() {
    let mut stack = SinglyList::new();
    stack.push(1);
    stack.push(2);

    let history = PersistentList::new().prepend(1).prepend(2);
    assert_eq!(history.head(), Some(&2));
}
```

集成测试放在 `tests/` 下，只能使用库的公开 API。单元测试放在各模块的 `#[cfg(test)] mod tests` 里，可以访问私有字段。

示例放在 `examples/` 下，用 `cargo run --example basic` 运行。示例会被 `cargo test` 编译，适合当活文档：

```text
list-study/
├── Cargo.toml
├── examples
│   └── basic.rs
├── src
│   ├── lib.rs
│   ├── persistent.rs
│   └── singly.rs
└── tests
    └── public_api.rs
```

发布前跑一遍 `cargo package --list`，确认 `target`、临时文件和私有测试数据没有被打进包里。`include` 和 `exclude` 可以精确控制打包内容。

## 检查清单

- 递归类型必须加间接层，`Box`、`Rc` 或引用都可以。
- `Option<Box<Node<T>>>` 能利用空指针优化，空链表不需要额外标签。
- `push` 和 `pop` 用 `take` 转移所有权，不要用 `clone` 绕开借用检查。
- 长链表要手写迭代式 `Drop`，默认递归析构可能爆栈。
- `Rc` 适合共享尾部，`Rc::try_unwrap` 可以在析构时判断节点是否独占。
- 双向链表用 `Rc<RefCell<Node<T>>>` 会有运行时借用检查和引用循环，优先考虑 `VecDeque`。
- LeetCode 的 `ListNode` 是 `Option<Box<ListNode>>`，`TreeNode` 是 `Option<Rc<RefCell<TreeNode>>>`。
- `Cargo.toml` 写依赖范围和元数据，`Cargo.lock` 锁实际版本。
- workspace 共享 `Cargo.lock`、`target` 和根级 profile，成员通过 `workspace = true` 继承公共字段。
- `features` 用 `dep:` 控制可选依赖，发布前用 `--all-features` 和 `--no-default-features` 各跑一遍。
- 发布前跑 `cargo package --list` 和 `cargo publish --dry-run`，确认包内容与版本号。

链表练的是所有权怎么在节点之间移动，Cargo 练的是这些代码怎么被别人使用。两件事都跑通，一个 Rust 库才算真正成形。

## 相关链接

- [Cargo 官方手册](https://doc.rust-lang.org/cargo/)
