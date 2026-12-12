---
title: "Rust 的函数与控制流"
date: 2026-12-15T10:00:00+08:00
description: "从 fn、参数和返回值，到 if、match、循环和闭包，把 Rust 里组织程序逻辑的几种方式串起来。"
cover: "https://img.liuranblog.top/file/post_9.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "函数", "控制流", "模式匹配"]
series: ["Rust语言初步"]
slug: "29108787"
reprint: false
---

上一篇把 Rust 的环境和基础语法过了一遍，这一篇开始写真正能组织逻辑的代码。函数负责把一段操作装起来，`if`、`match` 和循环负责决定程序往哪走、重复多少次，闭包则把一段行为当成值传来传去。

这些内容单独看都不难，放在一起才会显出 Rust 的特点：很多在别的语言里属于“语句”的东西，在 Rust 里是表达式，可以直接产生值。理解这一点，后面读代码会顺很多。

## 用 fn 定义函数

Rust 用 `fn` 定义函数。函数名后面是一对圆括号，圆括号里放参数，花括号里放函数体：

```rust
fn greet() {
    println!("来自函数的问候！");
}

fn main() {
    greet();
    greet();
}
```

`greet` 写在 `main` 前面还是后面都可以。Rust 不要求先声明再使用，只要函数在同一个作用域里，编译器就能找到它。

需要传数据时，每个参数都要写类型：

```rust
fn greet(name: &str) {
    println!("你好，{name}！");
}

fn main() {
    greet("小明");
    greet("小红");
}
```

参数按位置对应。`fn describe(name: &str, age: u32)` 调用时写成 `describe("Ferris", 10)`，第一个值给 `name`，第二个值给 `age`。顺序写反，类型对不上，编译就会失败。

需要返回值时，在参数列表后面写 `-> 类型`：

```rust
fn add(a: i32, b: i32) -> i32 {
    a + b
}

fn main() {
    let sum = add(3, 4);
    println!("3 + 4 = {sum}");
}
```

`a + b` 后面没有分号。这个细节很重要：不带分号的表达式会返回一个值，加上分号就变成语句，返回的是空元组 `()`。函数声明了返回 `i32`，实际却返回 `()`，编译器会直接报错。

如果习惯写 `return`，也可以：

```rust
fn absolute(n: i32) -> i32 {
    if n < 0 {
        return -n;
    }

    n
}
```

`return` 适合提前结束函数。函数最后一行通常直接写表达式，省掉 `return` 和分号，读起来更干净。

## 语句、表达式和代码块

Rust 的函数体由语句和表达式组成。`let` 是语句，用来绑定变量；表达式会求出一个值，可以放在赋值号右边，也可以作为函数最后一行：

```rust
fn main() {
    let x = 5;

    let y = {
        let doubled = x * 2;
        doubled + 1
    };

    println!("x = {x}, y = {y}");
}
```

花括号里是一个代码块。代码块本身也是表达式，最后一行 `doubled + 1` 没有分号，所以整个代码块的值是 `11`，这个值被赋给 `y`。`doubled` 只在代码块里有效，出了右花括号就消失了。

![Rust 代码块作用域：内层代码块可以访问 x 和 y，离开内层后 y 失效](https://rusttutorial.org/zh-cn/diagrams/scope-nesting.svg)

*图：`y` 只活在内层代码块里，右花括号之后再用它会编译报错。*

这条规则在函数里同样成立。函数体可以看成一个代码块，最后一行表达式的值就是返回值。写 Rust 时经常会用到这种“小块计算”的写法，把临时变量关在代码块里，只把结果留下来。

## 参数传递和所有权

函数传参不只是把值递过去。碰到 `String`、`Vec` 这类没有实现 `Copy` 的类型，传参会发生所有权转移：

```rust
fn say_word(value: String) {
    println!("{value}");
}

fn main() {
    let text = String::from("hello");
    say_word(text);

    // println!("{text}"); // text 已经被移走，这里不能用
}
```

`text` 的所有权进了 `say_word`，函数结束后 `value` 被释放，`main` 里的 `text` 已经不能再用。编译器会提示 `value borrowed here after move`。

如果函数只需要读一下，传引用：

```rust
fn say_word(value: &str) {
    println!("{value}");
}

fn main() {
    let text = String::from("hello");
    say_word(&text);
    println!("{text}");
}
```

`&text` 是借用，函数拿到的是 `&String`，可以自动转换成 `&str`。借用不会拿走所有权，函数结束后 `text` 还在。需要修改内容时，参数写成 `&mut String`，调用处也要把变量声明为 `mut`，并传 `&mut text`。

基本类型像 `i32`、`bool`、`char` 实现了 `Copy`，传参时复制一份，原变量仍然可用。判断要不要加引用，先看类型有没有实现 `Copy`，再看函数是否需要修改原值。

## if 和 else

`if` 的条件不用加括号，条件必须是真正的 `bool`：

```rust
fn main() {
    let age = 20;

    if age >= 18 {
        println!("可以投票");
    } else {
        println!("年龄还不够");
    }
}
```

`if age` 这种写法编译不过，因为 `age` 是整数，Rust 不会把它自动当成真假值。需要比较时写出完整条件，比如 `age != 0`。

多个分支用 `else if`：

```rust
let score = 72;

if score >= 90 {
    println!("等级：A");
} else if score >= 75 {
    println!("等级：B");
} else if score >= 60 {
    println!("等级：C");
} else {
    println!("等级：F");
}
```

Rust 从上往下检查，执行第一个成立的分支。条件可以用 `&&` 和 `||` 组合，嵌套太深时，合并条件通常更好读。范围判断要写完整，`15 <= temperature <= 25` 这种链式比较在 Rust 里不合法，得写成 `temperature >= 15 && temperature <= 25`。

`if` 还可以直接产生值：

```rust
let age = 20;
let status = if age >= 18 { "成年人" } else { "未成年人" };
println!("{status}");
```

当成表达式用时，每个分支产生的类型必须一致，而且必须有 `else`。条件为假时，编译器需要一个值来填上，没有 `else` 就不知道该填什么。

## match 和模式匹配

`match` 把一个值和一组模式逐个比较，执行第一个匹配成功的分支：

```rust
let code = 503;

let meaning = match code {
    200 => "成功",
    404 => "未找到",
    400..=499 => "客户端错误",
    500..=599 => "服务器错误",
    _ => "未知",
};

println!("{code}：{meaning}");
```

`match` 要求处理所有可能的值。漏掉一种情况，又没有 `_` 兜底，编译就会报 `non-exhaustive patterns`。`_` 是通配模式，匹配前面没有列出的任何值。

几个常见写法：

- `1 | 2 | 3` 把多个值放进同一个分支。
- `400..=499` 匹配一个闭区间范围。
- `'a'..='z'` 可以匹配字符范围。
- `"start" | "stop"` 可以匹配字符串切片。

分支顺序很重要。精确值要放在范围前面，否则会被范围先接住。比如 `404` 必须写在 `400..=499` 上面，不然 `404` 永远走不到自己的分支。

`match` 也是表达式，可以直接赋给变量：

```rust
let day = 6;

let kind = match day {
    1 | 2 | 3 | 4 | 5 => "工作日",
    6 | 7 => "周末",
    _ => "未知",
};

println!("{kind}");
```

匹配 `String` 时，不能直接拿 `String` 和 `&str` 字面量比较，先调用 `.as_str()`：

```rust
let name = String::from("Ferris");

match name.as_str() {
    "Ferris" => println!("你好，小螃蟹！"),
    _ => println!("你好，{name}！"),
}
```

模式还能看进值里面，把元组、结构体或枚举变体拆开：

```rust
struct Point {
    x: i32,
    y: i32,
}

fn main() {
    let p = Point { x: 0, y: 5 };

    match p {
        Point { x: 0, y } => println!("在 y 轴上，y = {y}"),
        Point { x, y: 0 } => println!("在 x 轴上，x = {x}"),
        Point { x, y } => println!("在 ({x}, {y})"),
    }
}
```

`Point { x: 0, y }` 里的 `0` 是固定值，必须相等才算匹配；`y` 是新变量，会把那个位置的值接住。`Point { x, y }` 是 `Point { x: x, y: y }` 的简写。

需要额外条件时，在模式后面加 `if`，这叫匹配守卫：

```rust
let temperature = 18;

let feeling = match temperature {
    t if t < 0 => "冰冷刺骨",
    0 => "正好零度",
    t if t < 25 => "很舒服",
    _ => "很热",
};
```

带守卫的分支不计入穷尽性检查。编译器不会去推理 `t < 0` 和 `t < 25` 合起来覆盖了哪些值，所以最后通常还要留一个不带守卫的 `_` 分支。

模式里的普通变量名会新建一个绑定，不会拿去和外层变量比较。下面这段代码看起来像在判断 `guess == expected`，实际会匹配任何值：

```rust
let expected = 3;
let guess = 5;

match guess {
    expected => println!("猜对了！"),
    _ => println!("猜错了"),
}
```

第一个分支的 `expected` 新建了一个变量，把 `guess` 接住了。编译器会警告 `unreachable pattern`，因为后面的 `_` 永远走不到。想比较外层变量，写成 `g if g == expected`。

## if let、while let 和 matches!

只关心一种模式时，完整的 `match` 会显得啰嗦。`if let` 可以只处理匹配成功的情况：

```rust
let age: Option<u32> = Some(30);

if let Some(value) = age {
    println!("年龄是 {value}");
} else {
    println!("没有提供年龄");
}
```

`if let` 也能接 `else if let`，按顺序尝试几个模式。变量只在对应的代码块里有效，出了代码块就不能再用。

`while let` 把同样的思路放进循环，只要还能匹配就继续：

```rust
let mut stack = vec![1, 2, 3];

while let Some(top) = stack.pop() {
    println!("{top}");
}
```

`stack.pop()` 返回 `Some(value)` 时循环继续，返回 `None` 时自动结束。处理栈、队列这类会不断取空的数据时很好用。

只想要一个“是或否”的答案，可以用 `matches!`：

```rust
let c = 'k';
println!("{}", matches!(c, 'a'..='z' | 'A'..='Z'));
```

需要“拆开，失败就提前离开”时，用 `let-else`：

```rust
fn parse_age(input: &str) -> Option<u32> {
    let Ok(age) = input.parse::<u32>() else {
        return None;
    };

    Some(age)
}
```

`else` 块必须离开当前作用域，可以用 `return`、`break`、`continue` 或 `panic!`。顺利路径保持在最外层，不用一层层缩进。

## loop、while 和 for

Rust 有三种循环：`loop`、`while` 和 `for`。

`loop` 会一直重复，直到遇到 `break`：

```rust
let mut count = 0;

let result = loop {
    count += 1;

    if count == 10 {
        break count * 2;
    }
};

println!("{result}");
```

`break` 后面可以带一个值，这个值会成为整个 `loop` 表达式的结果。上面这段代码会打印 `20`。

`loop` 是表达“我一直重复，直到某件事发生”的写法。`while true` 也能跑，但编译器会提示改用 `loop`。Rust 知道 `loop` 至少会执行一次，而且唯一的出口是 `break`，这在变量初始化检查上很有用。

`while` 在条件为真时重复，每轮开始前检查一次：

```rust
let mut balance = 100;

while balance < 200 {
    balance += 25;
    println!("余额现在是 {balance}");
}
```

循环体里要有东西最终让条件变成假，否则会一直跑下去。Rust 没有 `do-while`。如果循环体必须至少执行一次，用 `loop`，把检查放在末尾：

```rust
let number = 0;
let mut n = number;
let mut digits = 0;

loop {
    digits += 1;
    n /= 10;

    if n == 0 {
        break;
    }
}

println!("{number} 有 {digits} 位");
```

`for` 用来遍历范围或集合，是日常写得最多的一种：

```rust
for i in 1..=5 {
    println!("{i}");
}
```

`1..=5` 包含两端的 5，`1..5` 只到 4。这个差别很小，却很容易写错。

遍历数组或 `Vec` 时，不需要自己维护索引：

```rust
let fruits = ["苹果", "香蕉", "樱桃"];

for fruit in fruits {
    println!("{fruit}");
}
```

需要索引和值一起用时，加 `.enumerate()`：

```rust
for (index, fruit) in fruits.iter().enumerate() {
    println!("{index}: {fruit}");
}
```

倒着遍历用 `.rev()`，隔几个取一个用 `.step_by(n)`：

```rust
for i in (1..=3).rev() {
    println!("{i}...");
}

for even in (0..=10).step_by(2) {
    print!("{even} ");
}
```

`3..=1` 这种倒过来的范围是空的，不会从 3 数到 1。想倒序，先写正常范围，再调用 `.rev()`。

`for` 遍历集合也涉及所有权。`Copy` 类型会复制，`String` 这类类型会移动：

```rust
let strings = [String::from("a"), String::from("b")];

for s in &strings {
    println!("{s}");
}

println!("{strings:?}");
```

想保留原集合，就遍历 `&strings`；需要修改元素，用 `&mut strings`，同时把原变量声明为 `mut`。

## break、continue 和循环标签

`break` 立刻退出循环，`continue` 跳过本轮剩下的部分，进入下一轮：

```rust
for i in 1..=10 {
    if i == 5 {
        break;
    }

    if i % 2 == 0 {
        continue;
    }

    println!("{i}");
}
```

嵌套循环里，普通的 `break` 只退出最内层。需要直接跳出外层时，给外层循环加标签：

```rust
'outer: for x in 1..=3 {
    for y in 1..=3 {
        if x * y > 4 {
            break 'outer;
        }

        println!("{x} x {y} = {}", x * y);
    }
}
```

`continue 'outer` 可以直接跳到外层循环的下一轮。标签用得不多，但读别人代码时值得认识。

`while` 里用 `continue` 要小心。计数器如果在 `continue` 后面更新，可能永远走不到更新那一步：

```rust
let mut i = 0;

while i < 5 {
    i += 1;

    if i == 3 {
        continue;
    }

    println!("{i}");
}
```

把更新放在 `continue` 之前，循环才能正常结束。只是计数的话，用 `for` 遍历范围更省心。

## 闭包

闭包是一段没有名字的函数，可以存进变量，也可以作为参数传给别的函数。语法用竖线包住参数：

```rust
let add_one = |x: i32| x + 1;
println!("{}", add_one(5));
```

类型通常可以推断，所以常见写法更短：

```rust
let add_one = |x| x + 1;
```

闭包和普通函数最大的区别是能捕获外部变量：

```rust
let discount = 10;
let apply_discount = |price: i32| price - discount;

println!("{}", apply_discount(100));
```

`discount` 没有作为参数传进去，闭包直接用了它所在作用域里的值。需要修改捕获的变量时，原变量和闭包都要加 `mut`：

```rust
let mut count = 0;

let mut increment = || {
    count += 1;
    count
};

println!("{}", increment());
println!("{}", increment());
```

闭包体不止一个表达式时，用花括号包起来。最后一行不带分号的表达式就是闭包的返回值：

```rust
let describe = |n: i32| {
    let kind = if n % 2 == 0 { "偶数" } else { "奇数" };
    format!("{n} 是{kind}")
};
```

闭包最常出现的地方是迭代器方法。`.map()`、`.filter()` 这类方法接收一小段行为，用闭包写很自然：

```rust
let numbers = vec![1, 2, 3, 4, 5];
let doubled: Vec<i32> = numbers.iter().map(|&n| n * 2).collect();

println!("{doubled:?}");
```

需要把闭包交给别的线程，或者从函数里返回闭包时，通常要加 `move`，让闭包拿走它用到的值的所有权。

![Rust 闭包的三种捕获方式：共享借用、可变借用和 move](https://rusttutorial.org/zh-cn/diagrams/closure-capture.svg)

*图：只读时借用，修改时可变借用，`move` 闭包会把值搬进自己里面。*

### Fn、FnMut 和 FnOnce

每个闭包都有自己独有的类型，编译器自动生成，写不出名字。函数想接收闭包时，用 trait 约束来描述“能怎么调用”：

```rust
fn apply<F: Fn(i32) -> i32>(f: F, x: i32) -> i32 {
    f(x)
}
```

闭包对捕获值的处理方式不同，会实现不同的 trait：

- `Fn`：只读取捕获的值，可以调用很多次。
- `FnMut`：会修改捕获的值，可以调用很多次，但绑定需要 `mut`。
- `FnOnce`：会把捕获的值移出去，只能调用一次。

每个 `Fn` 闭包同时也实现了 `FnMut` 和 `FnOnce`。写函数时，要求最宽松的那个 trait 就行：只调用一次就用 `FnOnce`，需要重复调用且会修改状态就用 `FnMut`，只读就用 `Fn`。

接收闭包的参数可以写成泛型约束，也可以直接写 `impl Fn`：

```rust
fn apply_twice(f: impl Fn(i32) -> i32, x: i32) -> i32 {
    f(f(x))
}
```

从函数返回闭包时，返回类型写 `impl Fn(...)`，通常还要配合 `move`：

```rust
fn make_adder(amount: i32) -> impl Fn(i32) -> i32 {
    move |x| x + amount
}
```

`amount` 属于 `make_adder`，函数返回后它就没了。闭包想继续用它，必须用 `move` 把值带走。

需要把不同的闭包放进同一个 `Vec`，或者在 `if` 的两个分支返回不同闭包时，类型对不上。这时用 `Box<dyn Fn(...)>` 把闭包装进堆里：

```rust
let rules: Vec<Box<dyn Fn(f64) -> f64>> = vec![
    Box::new(|total| total * 0.9),
    Box::new(|total| total - 5.0),
];
```

只有一个闭包类型时用 `impl Fn`，需要把多种闭包放在一起时用 `Box<dyn Fn>`。装箱有一点堆分配和指针调用开销，普通业务代码里通常感觉不到。

## 放在一起：成绩统计

把函数、`match`、`for` 和闭包放在一个小例子里：

```rust
fn grade(score: u32) -> &'static str {
    match score {
        90..=100 => "A",
        75..=89 => "B",
        60..=74 => "C",
        _ => "F",
    }
}

fn main() {
    let scores = [92, 81, 58, 100, 75];
    let mut passed = 0;

    for (index, score) in scores.iter().enumerate() {
        let level = grade(*score);
        println!("第 {} 位：{} 分，等级 {level}", index + 1, score);

        if *score >= 60 {
            passed += 1;
        }
    }

    let total: u32 = scores.iter().sum();
    let average = total as f64 / scores.len() as f64;

    println!("及格 {passed} 人，平均分 {average:.1}");
}
```

`grade` 用 `match` 把分数段映射成等级，`for` 配合 `.enumerate()` 同时拿到位置和值，`scores.iter().sum()` 把数组里的分数加起来。`*score` 是因为迭代器给出的是引用，需要把值取出来再比较。

## 几个常见错误

- 函数最后一行多写了分号，返回类型变成 `()`，报 `mismatched types`。把分号去掉。
- 把 `String` 直接传进函数，后面又继续用原变量，报 `use of moved value`。改成传 `&text`。
- `match` 漏了分支，报 `non-exhaustive patterns`。补上缺失的分支，或者用 `_` 兜底。
- `match` 只有带守卫的分支，仍然报不穷尽。守卫不参与穷尽性检查，加一个不带守卫的兜底分支。
- `while` 里的 `continue` 跳过了计数器更新，循环停不下来。把更新移到 `continue` 前面，或者改用 `for`。
- 闭包修改了捕获变量，调用时报 `cannot borrow as mutable`。把闭包变量声明为 `mut`，捕获的变量也要是 `mut`。

遇到不认识的错误码，可以运行 `rustc --explain E0382` 这样的命令，编译器会给出更完整的解释和示例。

## 写在最后

函数负责拆分逻辑，`if` 和 `match` 负责分支，循环负责重复，闭包负责把行为当成参数传递。这几样东西组合起来，已经能写出结构清楚的小程序。

接下来值得花时间的是所有权、借用和生命周期。前面反复出现的 `String` 和 `&str`、传参时的 move、闭包捕获变量，背后都和这套机制有关。把这部分弄明白，Rust 的很多报错会变得可以预测。

***

参考资料：[Rust 官方文档](https://rust-lang.org/zh-CN/learn/)
