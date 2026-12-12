---
title: "控制流、模式匹配与集合选择"
date: 2028-01-10T10:00:00+08:00
description: "补上 if、match、loop 的表达式规则，if let、let else、while let 的适用边界，元组、数组、切片与结构体的模式匹配，以及 Vec、HashMap、BTreeMap、VecDeque、BinaryHeap 和排序比较器的选择。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "控制流", "模式匹配", "集合类型", "排序"]
series: ["Rust相关补充"]
reprint: false
---

基础篇已经演示过 `if`、`match`、循环和常用容器的基本写法。这一篇把边界收紧：哪些控制流能返回值，`if let`、`let else`、`while let` 各自适合什么形状的代码，`match` 的穷尽性从哪里来，切片和结构体怎么拆，容器在什么场景下会选错，排序比较器为什么必须满足全序。

这些细节单独看都不复杂，混在一起却很容易写出“能编译但行为不对”的代码。下面按控制流、模式、数据布局、容器、排序、类型建模的顺序展开。

## if 是表达式，分支必须同型

`if` 可以作为表达式给变量赋值：

```rust
fn main() {
    let count = 0;
    let label = if count == 0 {
        "empty".to_string()
    } else {
        format!("{count} items")
    };

    assert_eq!(label, "empty");
}
```

两个分支都返回 `String`，所以 `if` 表达式的类型是 `String`。如果一个分支返回 `i32`，另一个返回 `&str`，编译器会报 E0308。

没有 `else` 的 `if` 只能作为语句，类型是 `()`：

```rust
fn main() {
    let mut count = 0;

    if count == 0 {
        count = 1;
    }

    assert_eq!(count, 1);
}
```

这里不能写 `let value = if count == 0 { 1 };`，因为缺少 `else` 时整个表达式的类型是 `()`，而分支返回 `i32`。

### if let：只关心一个模式

`if let` 适合只匹配一个模式、其余情况不处理或走 `else` 的场景：

```rust
fn main() {
    let input = Some("42");

    if let Some(text) = input {
        if let Ok(value) = text.parse::<i32>() {
            assert_eq!(value, 42);
        }
    }
}
```

`if let` 不要求穷尽。上面的代码没有处理 `None` 和解析失败，因为这两条路径在这里不需要动作。需要给失败路径一个明确结果时，用 `match` 或 `let else`。

`if let` 也可以带 `else`：

```rust
fn main() {
    let input: Option<i32> = None;

    if let Some(value) = input {
        println!("{value}");
    } else {
        println!("missing");
    }
}
```

嵌套 `if let` 一多，缩进会迅速变深。能提前返回的地方，`let else` 通常更平。

### let else：把失败路径提前踢出去

`let else` 在模式匹配成功时绑定变量，失败时执行一个必须发散（diverge）的块：

```rust
fn parse_port(input: &str) -> Option<u16> {
    let Ok(port) = input.parse::<u16>() else {
        return None;
    };

    if port == 0 {
        return None;
    }

    Some(port)
}

fn main() {
    assert_eq!(parse_port("8080"), Some(8080));
    assert_eq!(parse_port("0"), None);
    assert_eq!(parse_port("70000"), None);
}
```

`else` 块必须以 `return`、`break`、`continue`、`panic!`、`unreachable!` 这类控制流结束，不能正常落到底。绑定出来的 `port` 在 `let else` 之后可直接使用，作用域覆盖当前块剩余部分。

`let else` 适合“正常路径继续往下写，异常路径立刻退出”的结构。它比 `match` 少一层缩进，也比 `unwrap` 多一条明确的失败路径。

### while let：一直消费到没有

`while let` 在模式匹配成功时继续循环，失败时退出：

```rust
fn main() {
    let mut stack = vec![1, 2, 3];
    let mut sum = 0;

    while let Some(value) = stack.pop() {
        sum += value;
    }

    assert_eq!(sum, 6);
    assert!(stack.is_empty());
}
```

`stack.pop()` 每次都会移除一个元素，循环一定会结束。如果循环体没有消费掉让模式继续匹配的值，`while let` 可能变成死循环：

```rust
fn main() {
    let values = vec![1, 2, 3];
    let mut index = 0;

    while let Some(value) = values.get(index) {
        println!("{value}");
        // index += 1; // 忘记递增就会一直打印第一个元素
    }
}
```

这段代码会无限打印 `1`。`while let` 只负责判断模式，不负责推进状态；索引、迭代器、队列的消费都要在循环体里完成。

### matches!：只要一个布尔结果

`matches!` 把一个值和模式比较，返回 `bool`：

```rust
fn main() {
    let value = Some(3);

    assert!(matches!(value, Some(1..=5)));
    assert!(!matches!(value, Some(6..=10)));
}
```

它适合在 `if` 条件里做简单判断，不值得为一次匹配展开整个 `match`。`matches!` 也支持守卫和 `|`：

```rust
fn main() {
    let value = Some(-3);

    assert!(matches!(value, Some(n) if n < 0));
    assert!(matches!(value, Some(-3 | -2 | -1)));
}
```

## match：穷尽性与模式

`match` 要求所有可能的值都被覆盖。编译器会检查枚举变体、`Option` 的 `Some`/`None`、布尔值的 `true`/`false`；漏掉分支会直接报错。

```rust
enum Command {
    Quit,
    Move { x: i32, y: i32 },
    Write(String),
}

fn run(command: Command) -> String {
    match command {
        Command::Quit => "quit".to_string(),
        Command::Move { x: 0, y: 0 } => "stay".to_string(),
        Command::Move { x, y } if x == y => format!("diagonal {x}"),
        Command::Move { x, y } => format!("move {x},{y}"),
        Command::Write(text) => text,
    }
}

fn main() {
    assert_eq!(run(Command::Quit), "quit");
    assert_eq!(run(Command::Move { x: 0, y: 0 }), "stay");
    assert_eq!(run(Command::Move { x: 2, y: 2 }), "diagonal 2");
    assert_eq!(run(Command::Move { x: 2, y: 3 }), "move 2,3");
    assert_eq!(run(Command::Write("hello".to_string())), "hello");
}
```

几个要点：

- 每个分支返回同一类型。上面的分支都返回 `String`。
- `Command::Move { x: 0, y: 0 }` 只匹配原点，`x`、`y` 在这里是字面量模式。
- `if x == y` 是守卫（guard），守卫不参与穷尽性判断。
- `Command::Move { x, y }` 兜住剩下的 `Move`，`Command::Write(text)` 绑定内部 `String`。
- `Command::Quit` 没有数据，直接匹配变体。

### 范围模式与字符

范围模式可以匹配整数和字符：

```rust
fn classify(ch: char) -> &'static str {
    match ch {
        'a'..='z' => "lower",
        'A'..='Z' => "upper",
        '0'..='9' => "digit",
        _ => "other",
    }
}

fn main() {
    assert_eq!(classify('q'), "lower");
    assert_eq!(classify('Q'), "upper");
    assert_eq!(classify('7'), "digit");
    assert_eq!(classify('?'), "other");
}
```

范围模式用 `..=` 表示闭区间，也可以用 `..` 表示右开区间；字符范围常用闭区间。字符按 Unicode 标量值比较，`'a'..='z'` 只覆盖 ASCII 小写字母，不包含重音字符或其他语言的字母。

### @ 绑定与 or 模式

`@` 在匹配范围的同时把值绑定出来：

```rust
fn main() {
    let value = 3;

    let label = match value {
        n @ 1..=5 => format!("small {n}"),
        _ => "other".to_string(),
    };

    assert_eq!(label, "small 3");
}
```

`|` 把多个模式合并到一个分支：

```rust
fn main() {
    let value = Some(2);

    match value {
        Some(1 | 2 | 3) => {}
        _ => panic!("unexpected"),
    }
}
```

`Some(1 | 2 | 3)` 和 `Some(1) | Some(2) | Some(3)` 等价。绑定变量时，每个分支绑定的类型和名字要一致。

### 解构元组、结构体和枚举

```rust
struct Point {
    x: i32,
    y: i32,
}

fn main() {
    let pair = (1, "two");
    let (number, word) = pair;
    assert_eq!(number, 1);
    assert_eq!(word, "two");

    let point = Point { x: 3, y: 4 };
    let Point { x, y } = point;
    assert_eq!((x, y), (3, 4));

    let point = Point { x: 3, y: 4 };
    match point {
        Point { x: 0, y } => assert_eq!(y, 4),
        Point { x, y: 0 } => assert_eq!(x, 3),
        Point { .. } => {}
    }
}
```

`..` 忽略剩余字段。字段多、只关心其中一两个时，用 `..` 比把所有字段列一遍更清楚。

枚举的解构和结构体类似：

```rust
enum Shape {
    Circle { radius: f64 },
    Rect { width: f64, height: f64 },
}

fn area(shape: Shape) -> f64 {
    match shape {
        Shape::Circle { radius } => std::f64::consts::PI * radius * radius,
        Shape::Rect { width, height } => width * height,
    }
}

fn main() {
    assert_eq!(area(Shape::Rect { width: 3.0, height: 4.0 }), 12.0);
}
```

### 切片模式

切片模式按长度和位置拆 `&[T]`：

```rust
fn main() {
    let values = [1, 2, 3, 4];
    let slice: &[i32] = &values;

    match slice {
        [] => assert!(slice.is_empty()),
        [only] => assert_eq!(*only, 1),
        [first, .., last] => assert_eq!((*first, *last), (1, 4)),
    }
}
```

`[first, .., last]` 匹配长度至少为 2 的切片，`..` 吸收中间任意多个元素。匹配 `&[i32]` 时，`first`、`last` 默认绑定为 `&i32`，比较时要解引用。

切片模式适合解析固定形状的协议帧、命令行参数和路径分段。长度不固定时，`match` 仍然要求覆盖所有长度；上面的 `[]`、`[only]`、`[first, .., last]` 已经覆盖长度 0、1、2 及以上。

### match 与 if let 的分工

| 场景 | 推荐写法 |
| --- | --- |
| 只关心一个模式，其余忽略 | `if let` |
| 一个模式，失败要提前返回 | `let else` |
| 多个分支，需要穷尽检查 | `match` |
| 只需要布尔判断 | `matches!` |
| 循环消费直到模式失败 | `while let` |

`match` 的优势是编译器帮你检查遗漏，`if let` 的优势是代码短。分支超过两三个，或者枚举以后可能加变体，直接用 `match`，让编译器在加变体时提醒你补分支。

## loop、while、for：返回值和标签

`loop` 可以用 `break` 带一个值返回：

```rust
fn main() {
    let mut n = 0;

    let result = loop {
        n += 1;
        if n == 3 {
            break n * 2;
        }
    };

    assert_eq!(result, 6);
}
```

`while` 和 `for` 的 `break` 不能带值，它们的循环表达式类型是 `()`：

```rust
fn main() {
    let mut n = 3;

    while n > 0 {
        n -= 1;
    }

    assert_eq!(n, 0);
}
```

`for` 遍历任何实现了 `IntoIterator` 的值：

```rust
fn main() {
    let mut total = 0;

    for value in (1..=10).step_by(2) {
        total += value;
    }

    assert_eq!(total, 25);

    let values = vec![10, 20, 30];
    for (index, value) in values.iter().enumerate() {
        assert_eq!(*value, (index + 1) * 10);
    }
}
```

`step_by(2)` 取 1、3、5、7、9。`enumerate()` 给每个元素配一个从 0 开始的索引。`for value in &values` 借用元素，`for value in values` 会把 `Vec` 移进循环，循环结束后原变量不能再用。

### 循环标签

嵌套循环里，`break` 和 `continue` 默认只作用于最内层。需要跳出外层时加标签：

```rust
fn main() {
    let mut count = 0;

    'outer: for i in 0..3 {
        for j in 0..3 {
            if i == 1 && j == 1 {
                break 'outer;
            }
            count += 1;
        }
    }

    assert_eq!(count, 4);

    let mut visited = 0;

    'outer: for _i in 0..3 {
        for j in 0..3 {
            if j == 1 {
                continue 'outer;
            }
            visited += 1;
        }
    }

    assert_eq!(visited, 3);
}
```

标签名以单引号开头，`'outer` 是常见写法。`break 'outer` 直接结束外层循环，`continue 'outer` 跳到外层循环的下一次迭代。

### while let 处理队列

`VecDeque` 和 `while let` 搭配，可以一直处理到队列为空：

```rust
use std::collections::VecDeque;

fn main() {
    let mut queue = VecDeque::from([1, 2, 3]);
    let mut sum = 0;

    while let Some(value) = queue.pop_front() {
        sum += value;
    }

    assert_eq!(sum, 6);
    assert!(queue.is_empty());
}
```

`pop_front` 返回 `Option<T>`，队列空时给 `None`，循环自然结束。需要保留队列内容时用 `front()`，它只返回引用，不取走元素。

## 元组、数组、切片：长度与借用

元组把几个不同类型的值临时放在一起：

```rust
fn main() {
    let pair = (1, "two");
    let (number, word) = pair;
    assert_eq!(number, 1);
    assert_eq!(word, "two");

    let mut x = 0;
    let mut y = 0;
    (x, y) = (1, 2);
    assert_eq!((x, y), (1, 2));
}
```

`(x, y) = (1, 2)` 是解构赋值，不是重新声明。`()` 是单元类型，函数没有有意义的返回值时返回它。

元组结构体是带名字的元组：

```rust
struct Meters(i32);

fn main() {
    let distance = Meters(12);
    let Meters(value) = distance;
    assert_eq!(value, 12);
}
```

`Meters` 和 `(i32,)` 不是同一种类型，不能互相赋值。需要语义区分时，用元组结构体包一层。

### 数组：长度是类型的一部分

```rust
fn main() {
    let values = [10, 20, 30];
    let zeros = [0u8; 4];

    assert_eq!(values.len(), 3);
    assert_eq!(zeros, [0, 0, 0, 0]);

    for value in values {
        println!("{value}");
    }
}
```

`[i32; 3]` 和 `[i32; 4]` 是不同类型。数组长度在编译期确定，`for value in values` 会按值复制 `i32`；元素类型没有实现 `Copy` 时，这个循环会移动整个数组。

需要把数组借给函数时，用切片：

```rust
fn sum(values: &[i32]) -> i32 {
    values.iter().sum()
}

fn main() {
    let values = [1, 2, 3];
    assert_eq!(sum(&values), 6);
}
```

`&[T; N]` 可以强转成 `&[T]`，`&Vec<T>` 也可以。函数参数写成 `&[T]` 后，数组和 `Vec` 都能传。

### 切片：范围、拆分和窗口

```rust
fn main() {
    let values = [10, 20, 30, 40, 50];

    assert_eq!(&values[1..4], &[20, 30, 40]);
    assert_eq!(values.get(10), None);

    let (left, right) = values.split_at(2);
    assert_eq!(left, &[10, 20]);
    assert_eq!(right, &[30, 40, 50]);

    for window in values.windows(2) {
        assert_eq!(window.len(), 2);
    }

    for chunk in values.chunks(2) {
        assert!(chunk.len() <= 2);
    }
}
```

`&values[1..4]` 是左闭右开区间，包含索引 1、2、3。越界索引会 panic，`get` 返回 `Option<&T>`。

`windows(n)` 生成滑动窗口，`chunks(n)` 按固定大小分块。需要同时修改不相交的两段时用 `split_at_mut`：

```rust
fn main() {
    let mut values = [1, 2, 3, 4];
    let (left, right) = values.split_at_mut(2);

    left[0] = 9;
    right[0] = 8;

    assert_eq!(values, [9, 2, 8, 4]);
}
```

### Vec 的增删与容量

```rust
fn main() {
    let mut values = Vec::with_capacity(4);
    values.extend_from_slice(&[1, 2, 3, 4, 5]);
    values.retain(|value| value % 2 == 1);
    assert_eq!(values, vec![1, 3, 5]);

    let removed = values.swap_remove(0);
    assert_eq!(removed, 1);
    assert_eq!(values, vec![5, 3]);

    let drained: Vec<_> = values.drain(..).collect();
    assert_eq!(drained, vec![5, 3]);
    assert!(values.is_empty());
}
```

- `with_capacity` 预分配空间，减少扩容搬移。
- `retain` 保留满足条件的元素，原地压缩。
- `swap_remove(index)` 用最后一个元素填补被删位置，O(1)，但会打乱顺序。
- `remove(index)` 保持顺序，后面的元素要整体前移，O(n)。
- `drain(range)` 取走一段元素，原 `Vec` 留下剩余部分。

## 集合选择：先看访问方式

| 容器 | 访问方式 | 顺序 | 典型场景 |
| --- | --- | --- | --- |
| `Vec<T>` | 按索引、末尾增删 | 插入顺序 | 列表、栈、需要连续内存 |
| `VecDeque<T>` | 两端进出 | 插入顺序 | 队列、滑动窗口、BFS |
| `HashMap<K, V>` | 按键查找 | 不保证 | 计数、索引、缓存 |
| `BTreeMap<K, V>` | 按键查找和范围查询 | 键有序 | 需要稳定遍历、区间查询 |
| `HashSet<T>` | 判断存在 | 不保证 | 去重、集合运算 |
| `BinaryHeap<T>` | 取最大或最小 | 堆序 | 优先队列、Top-K |

选择顺序通常是：先确定按位置还是按键访问，再确定是否需要有序，最后看是否只需要两端或堆顶。

### HashMap 的 Entry API

`entry` 把“查找”和“插入”合成一次操作：

```rust
use std::collections::HashMap;

fn main() {
    let mut groups: HashMap<&str, Vec<&str>> = HashMap::new();

    for (kind, target) in [("build", "linux"), ("test", "linux"), ("build", "windows")] {
        groups.entry(kind).or_default().push(target);
    }

    assert_eq!(groups["build"], vec!["linux", "windows"]);
}
```

`or_default()` 在键不存在时插入 `Vec::new()`，存在时直接返回可变引用。`or_insert(value)` 插入指定值，`or_insert_with(|| ...)` 延迟创建值，`and_modify` 在插入前修改已有值：

```rust
use std::collections::HashMap;

fn main() {
    let mut counts: HashMap<&str, usize> = HashMap::new();

    for word in ["a", "b", "a"] {
        counts.entry(word).and_modify(|count| *count += 1).or_insert(1);
    }

    assert_eq!(counts["a"], 2);
    assert_eq!(counts["b"], 1);
}
```

需要区分“已有键”和“空位”时，直接匹配 `Entry`：

```rust
use std::collections::hash_map::Entry;
use std::collections::HashMap;

fn main() {
    let mut groups: HashMap<&str, Vec<&str>> = HashMap::new();
    groups.insert("deploy", vec!["staging"]);

    match groups.entry("deploy") {
        Entry::Occupied(mut entry) => entry.get_mut().push("prod"),
        Entry::Vacant(entry) => {
            entry.insert(vec!["prod"]);
        }
    }

    assert_eq!(groups["deploy"], vec!["staging", "prod"]);
}
```

`HashMap` 的键必须实现 `Eq + Hash`。自定义结构体要当键时，派生 `PartialEq`、`Eq`、`Hash`；如果键包含浮点数，不能直接派生 `Eq`/`Hash`，需要换一种表示。

### BTreeMap 与范围查询

`BTreeMap` 保持键有序，适合范围查询和稳定输出：

```rust
use std::collections::BTreeMap;

fn main() {
    let mut timeline = BTreeMap::new();
    timeline.insert(30, "deploy");
    timeline.insert(10, "build");
    timeline.insert(20, "test");

    let range: Vec<_> = timeline.range(10..=20).map(|(time, name)| (*time, *name)).collect();
    assert_eq!(range, vec![(10, "build"), (20, "test")]);
}
```

`range(10..=20)` 返回键在闭区间内的键值对，按升序排列。`BTreeMap` 的键需要 `Ord`，操作复杂度通常是 O(log n)。

### HashSet 与集合运算

`HashSet` 的 `insert` 返回 `bool`，可以同时完成插入和去重判断：

```rust
use std::collections::HashSet;

fn main() {
    let mut seen = HashSet::new();

    assert!(seen.insert("rust"));
    assert!(!seen.insert("rust"));
    assert!(seen.contains("rust"));
}
```

集合运算返回迭代器：

```rust
use std::collections::HashSet;

fn main() {
    let a: HashSet<_> = [1, 2, 3].into_iter().collect();
    let b: HashSet<_> = [3, 4].into_iter().collect();

    let mut both: Vec<_> = a.intersection(&b).copied().collect();
    both.sort_unstable();

    assert_eq!(both, vec![3]);
}
```

`union`、`intersection`、`difference`、`symmetric_difference` 都不分配新集合，需要结果时再 `collect`。

### VecDeque：两端进出

```rust
use std::collections::VecDeque;

fn main() {
    let mut queue = VecDeque::from([3, 4, 1, 2]);

    queue.push_front(0);
    queue.push_back(5);
    assert_eq!(queue.pop_front(), Some(0));
    assert_eq!(queue.pop_back(), Some(5));

    queue.rotate_left(2);
    assert_eq!(queue.make_contiguous(), &[1, 2, 3, 4]);
}
```

`VecDeque` 用环形缓冲区，两端插入和删除都是 O(1)。`make_contiguous` 把内部元素整理成连续切片，之后可以按切片访问；这个操作可能搬移元素。

### BinaryHeap：优先队列

`BinaryHeap` 默认是最大堆，`pop` 每次取最大值：

```rust
use std::cmp::Reverse;
use std::collections::BinaryHeap;

fn main() {
    let mut heap = BinaryHeap::from([1, 3, 2]);
    assert_eq!(heap.peek(), Some(&3));
    assert_eq!(heap.pop(), Some(3));

    let mut min_heap = BinaryHeap::new();
    min_heap.push(Reverse(3));
    min_heap.push(Reverse(1));
    min_heap.push(Reverse(2));

    assert_eq!(min_heap.pop(), Some(Reverse(1)));
}
```

`BinaryHeap` 只保证堆顶是最大或最小，内部元素没有整体排序。需要完整有序结果时用 `into_sorted_vec`，或者不断 `pop`。`peek_mut` 可以在不弹出堆顶的情况下修改它，修改后堆会自动调整：

```rust
use std::collections::BinaryHeap;

fn main() {
    let mut heap = BinaryHeap::from([1, 3, 2]);

    if let Some(mut top) = heap.peek_mut() {
        *top = 0;
    }

    assert_eq!(heap.pop(), Some(2));
}
```

`Reverse` 把比较顺序反过来，所以 `BinaryHeap<Reverse<T>>` 是小顶堆。需要自定义优先级时，给元素实现 `Ord`，或者把排序键放在元组前面。

## 排序：比较器必须满足全序

切片和 `Vec` 提供 `sort` 和 `sort_unstable`：

- `sort` 是稳定排序，相等元素的相对顺序保持。
- `sort_unstable` 通常更快，不保证相等元素的顺序，也不分配额外内存。
- 元素类型需要 `Ord`，或者用 `sort_by` 提供比较器。

```rust
fn main() {
    let mut players = vec![("Lin", 88), ("Mia", 95), ("Kai", 88)];

    players.sort_by(|left, right| {
        right.1.cmp(&left.1).then_with(|| left.0.cmp(right.0))
    });

    assert_eq!(players, vec![("Mia", 95), ("Kai", 88), ("Lin", 88)]);
}
```

`right.1.cmp(&left.1)` 让分数从高到低；分数相同时，`then_with` 再按名字升序。`sort_by` 的比较器必须满足全序：自反、反对称、传递。比较器不一致时，排序结果不可预测，标准库实现可能 panic。

`sort_by_key` 适合 key 很短、能直接计算的场景：

```rust
use std::cmp::Reverse;

fn main() {
    let mut items = vec![("a", 2), ("b", 3)];

    items.sort_by_key(|(_, count)| Reverse(*count));

    assert_eq!(items, vec![("b", 3), ("a", 2)]);
}
```

`Reverse` 把 key 的顺序反过来，于是按计数从大到小排。`sort_by_key` 每次比较都会调用 key 函数；key 计算很贵时，先算好 key 再排序，或者用 `sort_by_cached_key`。

浮点数没有实现 `Ord`，不能直接用 `sort`。需要处理 `NaN` 时用 `total_cmp`：

```rust
fn main() {
    let mut values = [3.0, f64::NAN, -1.0, 2.0];

    values.sort_by(|left, right| left.total_cmp(right));

    assert_eq!(values[0], -1.0);
    assert_eq!(values[1], 2.0);
    assert_eq!(values[2], 3.0);
    assert!(values[3].is_nan());
}
```

`total_cmp` 给出一个对所有 `f64` 值都成立的全序，`NaN` 也有确定位置。不要用 `partial_cmp(...).unwrap()` 排浮点数组，遇到 `NaN` 会 panic。

## 结构体与枚举：让模式有东西可拆

结构体有三种常见形态：

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Config {
    name: String,
    retries: u8,
}

impl Config {
    fn new(name: &str, retries: u8) -> Self {
        Self { name: name.to_string(), retries }
    }

    fn with_retries(&self, retries: u8) -> Self {
        Self { retries, ..self.clone() }
    }
}

struct Meters(i32);

struct Marker;

fn main() {
    let base = Config::new("api", 3);
    let updated = base.with_retries(5);

    assert_eq!(updated, Config { name: "api".to_string(), retries: 5 });
    assert_eq!(base.retries, 3);

    assert_eq!(Meters(12), Meters(12));
    let _marker = Marker;
}
```

- 命名字段结构体适合字段多、需要可读性的记录。
- 元组结构体适合单个值的语义包装，比如 `Meters(i32)`。
- 单元结构体没有字段，适合做标记类型或实现 trait 的载体。
- `..self.clone()` 是结构体更新语法，未写的字段从 `self.clone()` 取。

派生 trait 的用途：

| trait | 用途 |
| --- | --- |
| `Debug` | `{:?}` 输出，测试和日志 |
| `Clone` | 显式复制 |
| `Copy` | 按位复制，约束所有字段都是 `Copy` |
| `PartialEq` / `Eq` | 相等比较，`HashMap` 键和 `HashSet` 元素需要 |
| `Hash` | 哈希，`HashMap` 键和 `HashSet` 元素需要 |
| `PartialOrd` / `Ord` | 排序、`BTreeMap` 键、`BinaryHeap` 元素 |

枚举的每个变体可以带不同数据：

```rust
#[derive(Debug, PartialEq)]
enum State {
    Idle,
    Running { pid: u32 },
    Done,
}

fn main() {
    let states = [State::Idle, State::Running { pid: 7 }, State::Done];

    for state in states {
        match state {
            State::Idle => {}
            State::Running { pid } => assert!(pid > 0),
            State::Done => {}
        }
    }
}
```

枚举适合表达“多个固定选项之一”。`Option<T>` 就是一个枚举，`Some(T)` 和 `None` 分别表示有值和无值。给枚举派生 `Ord` 时，变体的声明顺序就是排序顺序；需要自定义顺序时手写 `Ord`。

## 综合示例：任务调度

把结构体、枚举、`match`、`HashMap`、`VecDeque`、`BinaryHeap` 和排序放在一个例子里：

```rust
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, VecDeque};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum Kind {
    Build,
    Test,
    Deploy,
}

#[derive(Debug)]
struct Task {
    id: u32,
    kind: Kind,
    priority: u8,
}

impl Task {
    fn new(id: u32, kind: Kind, priority: u8) -> Self {
        Self { id, kind, priority }
    }
}

fn main() {
    let tasks = vec![
        Task::new(1, Kind::Build, 2),
        Task::new(2, Kind::Deploy, 1),
        Task::new(3, Kind::Test, 3),
        Task::new(4, Kind::Build, 1),
    ];

    let mut counts: HashMap<Kind, usize> = HashMap::new();
    let mut retry: VecDeque<u32> = VecDeque::new();
    let mut work: BinaryHeap<Reverse<(u8, u32, Kind)>> = BinaryHeap::new();

    for task in &tasks {
        *counts.entry(task.kind).or_insert(0) += 1;

        match task.kind {
            Kind::Deploy => retry.push_back(task.id),
            Kind::Build | Kind::Test => {
                work.push(Reverse((task.priority, task.id, task.kind)));
            }
        }
    }

    while let Some(id) = retry.pop_front() {
        println!("retry {id}");
    }

    while let Some(Reverse((priority, id, kind))) = work.pop() {
        println!("priority={priority} id={id} kind={kind:?}");
    }

    let mut summary: Vec<_> = counts.into_iter().collect();
    summary.sort_by_key(|(kind, count)| (Reverse(*count), *kind));

    for (kind, count) in &summary {
        println!("{kind:?}: {count}");
    }

    assert_eq!(summary, vec![(Kind::Build, 2), (Kind::Test, 1), (Kind::Deploy, 1)]);
}
```

输出：

```text
retry 2
priority=1 id=4 kind=Build
priority=2 id=1 kind=Build
priority=3 id=3 kind=Test
Build: 2
Test: 1
Deploy: 1
```

几个设计点：

- `Kind` 同时派生 `Hash` 和 `Ord`，可以当 `HashMap` 的键，也能参与排序。
- `Task` 只存数据，调度逻辑留在 `main`；规模变大时可以把 `counts`、`retry`、`work` 收进 `Scheduler` 结构体。
- `BinaryHeap<Reverse<(u8, u32, Kind)>>` 是小顶堆，元组先按优先级、再按 id、最后按类型比较。
- `while let Some(Reverse(...))` 直接把堆弹出的结构拆开。
- `summary.sort_by_key` 先按数量降序，数量相同时按 `Kind` 的声明顺序升序。
- `Deploy` 任务进重试队列，`Build` 和 `Test` 进优先队列；真实系统里还要处理失败次数、超时和取消。

## 检查清单

- `if` 作为表达式时，两个分支返回同一类型；没有 `else` 的 `if` 返回 `()`。
- 只关心一个模式用 `if let`，失败要提前返回用 `let else`，多分支用 `match`。
- `let else` 的 `else` 块必须以 `return`、`break`、`continue` 或 `panic!` 结束。
- `while let` 的循环体要推进状态，否则可能死循环。
- `match` 必须穷尽；守卫不参与穷尽性判断。
- 范围模式用 `..=` 或 `..`，注意右端点是否包含；`@` 同时绑定值；`|` 合并多个模式。
- 切片模式 `[first, .., last]` 只适用于长度至少为 2 的切片。
- `loop` 可以用 `break value` 返回值，`while` 和 `for` 不能。
- 嵌套循环用 `'label` 配合 `break 'label`、`continue 'label`。
- 数组长度是类型的一部分，函数参数优先用 `&[T]`。
- `Vec` 头部删除用 `VecDeque`；中间删除考虑 `swap_remove` 是否可接受乱序。
- `HashMap` 键需要 `Eq + Hash`，`BTreeMap` 键需要 `Ord`。
- `BinaryHeap` 只保证堆顶，完整排序用 `into_sorted_vec` 或全部 `pop`。
- 排序比较器必须满足全序；浮点数用 `total_cmp`，不要对 `partial_cmp` 直接 `unwrap`。
- 结构体派生 `Hash`、`Ord` 前先确认字段类型支持这些 trait。
- 枚举的 `Ord` 默认按变体声明顺序，需要其他顺序时手写实现。

控制流决定代码往哪走，模式决定数据怎么拆，容器决定数据放在哪。三件事分开确认，代码会比“先写出来再让编译器猜”稳得多。

## 相关链接

- [Rust 标准库：集合类型索引](https://doc.rust-lang.org/std/collections/index.html)
