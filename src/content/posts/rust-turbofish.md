---
title: "Turbofish 补充"
date: 2027-02-01T10:00:00+08:00
description: "把 `::<...>` 放对位置：从 collect、parse、Into 讲到 LeetCode 的 ListNode 与 TreeNode 构造，顺手拆掉几个常见编译错误。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "泛型", "Turbofish", "语法", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

`turbofish` 是 `::<...>` 的口语名。它和泛型本身不是一回事，只是表达式里显式写泛型参数的语法。

类型标注里写 `Vec<i32>`，表达式里要写 `Vec::<i32>::new()`。多出来的两个冒号不是装饰，它们负责把泛型参数和比较运算符分开。

## 三个最常见的用法

先看三种几乎每天都会遇到的写法：

```rust
use std::collections::HashSet;

fn main() {
    let numbers = Vec::<i32>::new();
    assert!(numbers.is_empty());

    let n = "42".parse::<i32>().unwrap();
    assert_eq!(n, 42);

    let doubled = [1, 2, 3]
        .iter()
        .map(|x| x * 2)
        .collect::<Vec<_>>();

    assert_eq!(doubled, vec![2, 4, 6]);

    let unique = [1, 2, 2, 3]
        .iter()
        .copied()
        .collect::<HashSet<_>>();

    assert_eq!(unique.len(), 3);
}
```

`Vec::<i32>::new()` 指定集合元素类型，`parse::<i32>()` 指定解析目标，`collect::<Vec<_>>()` 指定收集容器。`_` 让编译器根据迭代器元素类型补全剩下的部分。

## `::<...>` 可以挂在哪些位置

turbofish 本质上是泛型参数的显式写法，位置跟着“谁有泛型参数”走：

| 写法 | 泛型参数属于谁 |
| --- | --- |
| `Vec::<i32>::new()` | `Vec<T>` 这个类型 |
| `identity::<i32>(7)` | `identity<T>` 这个函数 |
| `iter.collect::<Vec<_>>()` | `collect<B>` 这个方法 |
| `Into::<String>::into(value)` | `Into<T>` 这个 trait |
| `None::<i32>` | `Option<T>` 这个枚举变体 |
| `mem::size_of::<T>()` | `size_of<T>` 这个函数 |

前三种是类型、自由函数和方法，后三种分别是 trait、枚举变体和标准库函数。

自由函数和类型方法的写法：

```rust
fn identity<T>(value: T) -> T {
    value
}

struct Wrapper<T>(T);

impl<T> Wrapper<T> {
    fn new(value: T) -> Self {
        Wrapper(value)
    }
}

fn main() {
    let n = identity::<i32>(7);
    let w = Wrapper::<String>::new("hello".to_string());

    assert_eq!(n, 7);
    assert_eq!(w.0, "hello");
}
```

`identity` 的泛型参数在函数名后面，`Wrapper` 的泛型参数在类型名后面。`Wrapper::<String>::new()` 先确定 `Wrapper` 的 `T`，再调用没有额外泛型参数的 `new`。

trait 的泛型参数在 trait 名后面：

```rust
fn main() {
    let s = Into::<String>::into("hello");
    assert_eq!(s, "hello");

    let n = i32::from(1u8);
    assert_eq!(n, 1);
}
```

`Into::<String>::into` 指定的是 `Into` 的目标类型。`i32::from` 已经由 `i32` 确定了 `Self`，输入 `1u8` 又确定了参数类型，不需要再写 turbofish。

枚举变体可以直接在变体名后写：

```rust
fn main() {
    let empty: Option<i32> = None::<i32>;
    let value: Option<i32> = Some::<i32>(1);
    let result: Result<i32, ()> = Ok::<_, ()>(5);

    assert!(empty.is_none());
    assert_eq!(value, Some(1));
    assert_eq!(result, Ok(5));
}
```

`None::<i32>` 和 `Some::<i32>(1)` 把类型参数放在变体名后面。`Option::<i32>::None` 也能编译，只是多绕了一层，读起来更啰嗦。

## 为什么不能省掉 `::`

Rust 的 `<` 和 `>` 同时用于泛型和比较。解析器看到：

```text
let a = (b<c, d>(e));
```

它可以理解成元组里的两个比较：

```text
let a = ((b < c), (d > e));
```

也可以理解成一次带两个泛型参数的函数调用：

```text
let a = b::<c, d>(e);
```

两种读法都合法，编译器没法只靠上下文决定。turbofish 里的 `::` 就是用来消除这个歧义的标记。

同样，下面这行会报 `comparison operators cannot be chained`：

```rust
fn main() {
    let v = Vec<i32>::new();
    assert!(v.is_empty());
}
```

编译器把 `Vec < i32 > ::new()` 看成了比较链。改成 `Vec::<i32>::new()` 就正常了。

错误信息通常会直接给出建议：

```text
help: use `::<...>` instead of `<...>` to specify lifetime, type, or const arguments
```

看到这句话，基本就是把类型参数写进了表达式。

## `collect`：推断不出来时再补

`collect` 是 turbofish 出现频率最高的地方。它返回一个泛型 `B`，只靠迭代器本身不知道你要收集成 `Vec`、`HashSet` 还是 `Result`。

可以在变量上标注：

```rust
fn main() {
    let values = [1, 2, 3];
    let doubled: Vec<i32> = values.iter().map(|x| x * 2).collect();
    assert_eq!(doubled, vec![2, 4, 6]);
}
```

也可以把类型写在调用上：

```rust
use std::collections::HashSet;

fn main() {
    let values = ["1", "2", "3", "2"];

    let nums = values
        .iter()
        .map(|s| s.parse::<i32>())
        .collect::<Result<Vec<_>, _>>()
        .unwrap();

    assert_eq!(nums, vec![1, 2, 3, 2]);

    let unique = values
        .iter()
        .map(|s| s.parse::<i32>().unwrap())
        .collect::<HashSet<_>>();

    assert_eq!(unique.len(), 3);
}
```

`collect::<Result<Vec<_>, _>>()` 会在遇到第一个 `Err` 时停止，把成功值装进 `Vec`。这里的 `_` 让编译器补全 `ParseIntError` 和 `Vec` 的元素类型。

`HashMap` 的占位符不能凭空造出类型：

```rust
use std::collections::HashMap;

fn main() {
    let map = HashMap::<_, _>::new();
    assert!(map.is_empty());
}
```

这段会报 `E0282`，因为两个 `_` 都没有上下文。可以写成 `HashMap::<String, u32>::new()`，也可以让后面的插入操作帮助推断：

```rust
use std::collections::HashMap;

fn main() {
    let mut scores = HashMap::new();
    scores.insert("rust".to_string(), 100u32);
    assert_eq!(scores["rust"], 100);
}
```

`_` 只是把类型推断往后拖，不会替编译器做决定。

## `parse`：目标类型写在调用上

`parse` 的签名里有一个泛型 `F: FromStr`。返回类型必须能确定 `F`，否则编译器不知道要解析成 `i32`、`f64` 还是别的类型。

```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: i32 = "42".parse()?;
    let b = "43".parse::<i32>()?;

    assert_eq!(a + b, 85);
    Ok(())
}
```

第一种靠变量标注，第二种靠 turbofish。放进 `map` 时，变量标注往往够不到闭包内部，turbofish 更直接：

```rust
fn main() {
    let values = ["1", "2", "3"];
    let nums: Vec<i32> = values.iter().map(|s| s.parse().unwrap()).collect();
    assert_eq!(nums, vec![1, 2, 3]);
}
```

这里的 `Vec<i32>` 让闭包里的 `parse` 也能推断出 `i32`。如果后面还要接 `collect::<Result<...>>()`，在 `parse::<i32>()` 上写清楚会更稳。

## `into::<String>()` 为什么报错

下面这行看起来和 `collect::<Vec<_>>()` 很像，却无法编译：

```rust
fn main() {
    let s = "hello".into::<String>();
    assert_eq!(s, "hello");
}
```

错误是 `E0107`：`into` 这个关联函数不接受泛型参数。

原因在签名里：

```rust
fn into(self) -> T;
fn collect<B: FromIterator<Self::Item>>(self) -> B;
```

`collect` 自己有一个泛型参数 `B`，所以 `collect::<Vec<_>>()` 合法。`into` 没有方法级泛型参数，目标类型 `T` 属于 `Into<T>` 这个 trait，所以要把 turbofish 放到 trait 后面：

```rust
fn main() {
    let s = Into::<String>::into("hello");
    assert_eq!(s, "hello");

    let t: String = "world".into();
    assert_eq!(t, "world");
}
```

同样的错误还会出现在 `Vec::new::<i32>()` 和 `Default::default::<i32>()` 上。`new` 和 `default` 都没有泛型参数，类型参数属于 `Vec<T>` 或 `Default` 的实现类型：

```text
error[E0107]: associated function takes 0 generic arguments but 1 generic argument was supplied
```

正确写法分别是 `Vec::<i32>::new()` 和 `let x: i32 = Default::default();`。

## LeetCode 结构里的 turbofish

链表和树的定义本身就是嵌套泛型，构造时很容易需要显式类型。

```rust
use std::cell::RefCell;
use std::rc::Rc;

#[derive(Debug)]
struct ListNode {
    val: i32,
    next: Option<Box<ListNode>>,
}

#[derive(Debug)]
struct TreeNode {
    val: i32,
    left: Option<Rc<RefCell<TreeNode>>>,
    right: Option<Rc<RefCell<TreeNode>>>,
}

fn main() {
    let node = Box::<ListNode>::new(ListNode {
        val: 1,
        next: None,
    });

    let empty: Option<Box<ListNode>> = None::<Box<ListNode>>;

    let tree = Rc::<RefCell<TreeNode>>::new(RefCell::<TreeNode>::new(TreeNode {
        val: 2,
        left: None,
        right: None,
    }));

    assert_eq!(node.val, 1);
    assert!(empty.is_none());
    assert_eq!(tree.borrow().val, 2);
}
```

`Box::<ListNode>::new` 指定 `Box` 里的类型，`Rc::<RefCell<TreeNode>>::new` 指定 `Rc` 里的类型，`RefCell::<TreeNode>::new` 再指定内部类型。三层泛型叠在一起，turbofish 把每一层都写清楚。

大多数时候类型能从变量标注推出来，写起来会短很多：

```rust
fn main() {
    let node = Box::new(ListNode {
        val: 1,
        next: None,
    });

    let tree = Rc::new(RefCell::new(TreeNode {
        val: 2,
        left: None,
        right: None,
    }));

    assert_eq!(node.val, 1);
    assert_eq!(tree.borrow().val, 2);
}
```

需要构造空集合或空 `Option` 时，turbofish 才有明显价值：

```rust
use std::collections::VecDeque;

fn main() {
    let empty_list: Option<Box<ListNode>> = None::<Box<ListNode>>;
    let queue = VecDeque::<i32>::new();
    let children = Vec::<i32>::new();

    assert!(empty_list.is_none());
    assert!(queue.is_empty());
    assert!(children.is_empty());
}
```

`VecDeque::<i32>::new()` 和 `Vec::<i32>::new()` 在没有后续操作时，类型只能靠 turbofish 指定。`None::<Box<ListNode>>` 则把链表节点的空指针类型写死。

## 类型位置与表达式位置

同一个泛型类型，在类型位置和表达式位置的写法不同：

```rust
fn main() {
    let a: Vec<i32> = Vec::new();
    let b: Vec::<i32> = Vec::new();

    assert!(a.is_empty());
    assert!(b.is_empty());
}
```

`Vec::<i32>` 放在类型标注里也能编译，但 `::` 是多余的。类型位置本来就没有比较歧义，写 `Vec<i32>` 更符合习惯。

表达式位置则必须带 `::`：

```rust
fn main() {
    let v = Vec::<i32>::new();
    assert!(v.is_empty());
}
```

可以把它记成：类型里写 `Vec<i32>`，值里写 `Vec::<i32>::new()`。

## 常见错误对照

| 写法 | 结果 | 修正 |
| --- | --- | --- |
| `Vec<i32>::new()` | `comparison operators cannot be chained` | `Vec::<i32>::new()` |
| `"42".parse<i32>()` | `comparison operators cannot be chained` | `"42".parse::<i32>()` |
| `"x".into::<String>()` | `E0107`，`into` 没有泛型参数 | `Into::<String>::into("x")` 或类型标注 |
| `Vec::new::<i32>()` | `E0107`，`new` 没有泛型参数 | `Vec::<i32>::new()` |
| `Default::default::<i32>()` | `E0107`，`default` 没有泛型参数 | `let x: i32 = Default::default();` |
| `HashMap::<_, _>::new()` | `E0282`，占位符没有上下文 | 写具体类型或在后续操作中提供上下文 |

`Option::<i32>::None` 这类写法能编译，但不比 `None::<i32>` 短。枚举变体优先把 turbofish 放在变体名后面。

## 检查清单

- 类型位置写 `Vec<i32>`，表达式位置写 `Vec::<i32>::new()`。
- `collect` 推断不出容器时，用 `collect::<Vec<_>>()` 或变量标注。
- `parse` 推断不出目标时，用 `parse::<i32>()` 或变量标注。
- `into::<T>()` 不合法，目标类型属于 `Into<T>`，写 `Into::<T>::into(value)`。
- `Vec::new::<T>()`、`Default::default::<T>()` 不合法，泛型参数属于类型，不属于方法。
- `_` 只是延迟推断，周围没有类型信息时仍然会报 `E0282`。
- 嵌套结构可以逐层写 turbofish，也可以依赖变量标注让编译器一次推完。
- 看到 `comparison operators cannot be chained`，先检查是不是把 `::<...>` 写成了 `<...>`。

turbofish 不难，难的是判断泛型参数属于类型、函数、方法还是 trait。位置放对，剩下的交给类型推断。

## 相关链接

- [Rust Reference: Turbofish](https://doc.rust-lang.org/reference/glossary.html#turbofish)
