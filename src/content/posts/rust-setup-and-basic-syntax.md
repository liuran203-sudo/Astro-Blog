---
title: "Rust 的环境配置与基础语法"
date: 2026-12-12T00:00:00+08:00
description: "从安装 rustup、跑通第一个 cargo 项目，到变量、数据类型、运算符、字符串、类型转换和整数溢出，把 Rust 的基础语法串一遍。"
cover: "https://img.liuranblog.top/file/post_07.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "环境配置", "基础语法"]
series: ["Rust语言初步"]
aliases: ["/p/rust-huan-jing-pei-zhi-yu-ji-chu-yu-fa/"]
reprint: false
---

上一篇聊了 Rust 是一门什么样的语言，这一篇开始动手。把 Rust 装好，跑通第一个项目，然后把变量、类型、运算符、字符串、类型转换和整数溢出这些基础语法过一遍。内容偏入门，示例都可以直接放进 `main.rs` 里运行。

## 先把工具装好

Rust 官方推荐的安装方式是 `rustup`。它负责安装编译器 `rustc`、构建工具 `cargo`，也负责后续的版本更新和工具链切换。打开 [rustup.rs](https://rustup.rs/)，按系统对应的说明操作即可。

Windows 上运行 `rustup-init.exe`，一路接受默认选项。Rust 在最后链接程序时需要 C++ 构建工具，安装程序一般会提示你安装 Visual Studio 的「使用 C++ 的桌面开发」工作负载。把它勾上，链接器和 Windows SDK 就都有了。

macOS 和 Linux 可以直接在终端里执行：



```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

macOS 先运行 `xcode-select --install` 安装命令行工具，Linux 上则需要 C 编译器和链接器。Debian 或 Ubuntu 可以先装 `build-essential`，Fedora 用 `gcc`。这些东西平时不会直接出现在 Rust 代码里，但编译的最后一步离不开它们。

装完之后，关掉终端重新打开，检查两个命令：



```bash
rustc --version
cargo --version
```

能看到版本号就说明装好了。`rustc` 是底层编译器，`cargo` 是日常真正会一直用的那个工具，创建项目、构建、运行、测试、添加依赖都靠它。以后隔一段时间运行一次 `rustup update`，把工具链和 cargo 更新到最新稳定版。

## 第一个 cargo 项目

不用手动建目录和文件，直接让 cargo 搭好：



```bash
cargo new hello_rust
cd hello_rust
```

生成的结构很简单：



```text
hello_rust/
├── Cargo.toml
└── src/
    └── main.rs
```

`Cargo.toml` 描述项目本身，包含名称、版本、Rust edition 和依赖。`src/main.rs` 是程序入口，cargo 已经写好了第一段代码：



```rust
fn main() {
    println!("Hello, world!");
}
```

在项目目录里运行：



```bash
cargo run
```

cargo 会先编译，再执行，终端里会打印 `Hello, world!`。如果只想编译不运行，用 `cargo build`；准备发布时用 `cargo build --release`，优化后的程序会放在 `target/release/` 里。

日常开发中还有几条命令很常用：



```bash
cargo check    # 只检查错误，不生成可执行文件，速度比 build 快
cargo fmt      # 按官方风格格式化代码
cargo clippy   # 代码检查，指出可疑写法和更简单的替代方案
```

`cargo check` 适合写完一小段就运行一次，`cargo fmt` 可以设置成保存时自动执行。`cargo clippy` 给出的建议不一定每条都要照做，但它指出的问题通常很具体，读几条就能学到不少地道的写法。

编辑器方面，VS Code 装 `rust-analyzer` 就够了，自动补全、类型提示、跳转定义和实时报错都靠它。需要断点调试再装一个 `CodeLLDB`。其他编辑器大多也支持 rust-analyzer，配置方式在各自文档里都能找到。

## 程序从 main 开始

每个 Rust 可执行程序都从 `main` 函数开始：



```rust
fn main() {
    let x = 5;
    let y = 10;

    println!("{}", x + y);
}
```

`fn` 用来定义函数，`main` 是程序入口，`()` 里放参数，这里没有参数，所以是空的。花括号包住函数体，大多数语句以分号结尾。

`println!` 后面的感叹号表示它是一个宏。现在不用理解宏的完整机制，只要记住 `println!`、`format!`、`vec!` 这些带 `!` 的调用属于宏，普通函数没有感叹号。

Rust 里语句和表达式的区别比较重要。语句执行一个操作，表达式产生一个值。用花括号包起来的代码块也是表达式，它的值来自最后一行，而且那一行不写分号：



```rust
fn main() {
    let x = 5;

    let y = {
        let doubled = x * 2;
        doubled + 1
    };

    println!("y 是 {y}");
}
```

这里 `doubled + 1` 没有分号，所以它的值会成为整个代码块的值，`y` 最终等于 `11`。如果在后面加上分号，代码块返回的就是空元组 `()`，类型对不上，编译会报错。

## 输出和注释

`println!` 打印后会换行，`print!` 不会：



```rust
fn main() {
    print!("你好，");
    print!("Rust");
    println!("！");
}
```

输出会拼成一行：`你好，Rust！`。实际写代码时 `println!` 用得最多，`print!` 主要用来一点点拼出同一行内容。

占位符有两种常见写法：



```rust
fn main() {
    let name = "Ferris";
    let age = 10;

    println!("{} 今年 {} 岁", name, age);
    println!("{name} 今年 {age} 岁");
}
```

两种写法输出一样。变量名直接写进花括号里通常更好读。遇到元组、结构体这类用 `{}` 打印不了的值，换成 `{:?}`：



```rust
fn main() {
    let point = (3, 7);
    println!("{:?}", point);
    println!("{:#?}", point);
}
```

`{:?}` 是调试格式，`{:#?}` 会带缩进，适合看比较大的值。数字格式化也有不少写法，比如 `{:.2}` 保留两位小数，`{:08.2}` 用零补齐到固定宽度。

`format!` 和 `println!` 的占位符规则一样，区别在于它返回一个 `String`，不会直接打印：



```rust
fn main() {
    let name = "Ferris";
    let message = format!("你好，{name}！");
    println!("{message}");
}
```

注释用 `//`，可以单独占一行，也可以放在代码末尾。多行注释用 `/* ... */`，Rust 的块注释可以嵌套。文档注释用 `///`，写给函数和类型看，`cargo doc` 会把它们生成文档页面。普通说明用 `//` 就够了，文档注释留给真正需要对外说明的接口。

## 变量默认不可变

Rust 用 `let` 创建变量：



```rust
fn main() {
    let age = 30;
    println!("我今年 {age} 岁");
}
```

大多数时候不用写类型，Rust 会根据右边的值推断。需要明确指定时，在变量名后面加冒号和类型：



```rust
let score: i32 = 95;
```

Rust 的变量默认不可变。下面这段代码编译不过：



```rust
fn main() {
    let count = 1;
    count = 2;
    println!("{count}");
}
```

编译器会提示 `cannot assign twice to immutable variable`。需要修改时加上 `mut`：



```rust
fn main() {
    let mut count = 1;
    count = 2;
    println!("{count}");
}
```

这个设计刚开始会让人觉得麻烦，习惯之后会省掉很多 “值在某个地方被悄悄改掉” 的问题。写代码时可以先不加 `mut`，等编译器提示需要修改时再补上。

同名变量还可以重新声明，这叫遮蔽：



```rust
fn main() {
    let spaces = "   ";
    let spaces = spaces.len();

    println!("空格的个数：{spaces}");
}
```

第二个 `spaces` 是一个全新的变量，类型从 `&str` 变成了 `usize`。`mut` 修改的是同一个变量，遮蔽创建的是新变量，两者不一样。

常量用 `const`，必须在声明时写类型，命名习惯用全大写加下划线：



```rust
const MAX_SCORE: u32 = 100;

fn main() {
    println!("最高分是 {MAX_SCORE}");
}
```

常量在整个作用域内都有效，不能加 `mut`，也不能绑定到运行时才算出来的值。

## 数据类型

Rust 的每个值都有类型。常见的基础类型不多，先把最常用的几个记住。

整数有有符号和无符号两类。`i` 开头表示可以为负，`u` 开头表示只能为零或正数。`i32` 是默认整数类型，`u32` 常用于计数，`usize` 常用于集合索引。



```rust
fn main() {
    let temperature = -5;      // 默认 i32
    let count: u32 = 100;
    let index: usize = 0;

    println!("{temperature} 度，计数 {count}，索引 {index}");
}
```

整数默认是十进制，也可以写十六进制 `0xff`、八进制 `0o77`、二进制 `0b1111_0000`。下划线只是分隔符，`1_000` 和 `1000` 是同一个值。

浮点数有 `f32` 和 `f64`，默认是 `f64`。现代机器上 `f64` 的精度更高，速度也基本一样，除非确实需要更小的内存占用，否则直接用默认值就行。



```rust
fn main() {
    let pi = 3.14159;       // f64
    let price: f32 = 9.99;
    println!("{pi} / {price}");
}
```

布尔类型是 `bool`，只有 `true` 和 `false`。比较运算的结果就是布尔值：



```rust
fn main() {
    let age = 20;
    let can_vote = age >= 18;
    println!("可以投票：{can_vote}");
}
```

字符类型 `char` 用单引号，存放一个 Unicode 标量值，占 4 个字节。字符串用双引号，这一点刚开始很容易写混：



```rust
fn main() {
    let letter = 'R';
    let crab = '🦀';
    let greeting = "你好";

    println!("{letter} {crab} {greeting}");
}
```

字符串有两种常见类型。`&str` 是借用的字符串切片，通常用来表示写在代码里的字面量；`String` 拥有所有权，可以在运行时增长和修改。



```rust
fn main() {
    let literal = "hello";                 // &str
    let mut owned = String::from("hello"); // String

    owned.push_str(", Rust");
    owned.push('!');

    println!("{literal} / {owned}");
}
```

元组可以把几个不同类型的值放在一起，长度固定，用 `.0`、`.1` 访问，也可以解构：



```rust
fn main() {
    let point: (i32, i32) = (3, 7);
    let (x, y) = point;

    println!("x = {x}, y = {y}, 原来的 y = {}", point.1);
}
```

数组的长度也固定，元素类型必须一致：



```rust
fn main() {
    let numbers = [1, 2, 3, 4, 5];
    println!("第一个数：{}", numbers[0]);
}
```

数组越界会在运行时 panic。日常需要可变长度的列表时，用得更多的是 `Vec`，那属于后面集合类型的内容。

## 运算符

算术运算符和大多数语言一样：



```rust
fn main() {
    let a = 10;
    let b = 3;

    println!("{}", a + b); // 13
    println!("{}", a - b); // 7
    println!("{}", a * b); // 30
    println!("{}", a / b); // 3
    println!("{}", a % b); // 1
}
```

两个整数相除得到的是整数除法，小数部分直接丢掉。`10 / 3` 等于 `3`，想要小数结果，至少把一边转成浮点数。

比较运算符返回 `bool`：



```rust
fn main() {
    let a = 5;
    let b = 8;

    println!("{}", a == b); // false
    println!("{}", a != b); // true
    println!("{}", a < b);  // true
}
```

逻辑运算符是 `&&`、`||` 和 `!`，分别表示与、或、非。它们支持短路求值：`a && b` 里如果 `a` 已经是 `false`，右边的 `b` 不会执行；`a || b` 里如果 `a` 已经是 `true`，右边同样会跳过。

这个特性可以用来保护右边的表达式，比如先判断分母是否为零，再做除法：



```rust
fn main() {
    let count = 0;
    let total = 50;

    let average_is_big = count != 0 && total / count > 10;
    println!("平均值很大：{average_is_big}");
}
```

赋值简写 `+=`、`-=`、`*=`、`/=` 也可以用在 `mut` 变量上。Rust 没有 `++` 和 `--`，计数器加一就写 `count += 1`。

运算符有优先级，`*`、`/`、`%` 先于 `+`、`-`，比较运算又排在算术之后，最后才是 `&&` 和 `||`。拿不准顺序时直接加括号，括号不会带来运行时开销。

比较运算不能连着写。`1 < x < 5` 在 Rust 里编译不过，要写成 `1 < x && x < 5`。

## 类型转换

Rust 不会在数字类型之间自动转换。`i32` 和 `f64` 放在同一个表达式里会直接报类型不匹配，需要自己写清楚：



```rust
fn main() {
    let a = 10;
    let b = 3;

    println!("{}", a / b);                 // 3
    println!("{}", a as f64 / b as f64);   // 3.3333333333333335
}
```

`as` 可以在数字类型之间转换，也可以处理 `char` 和 `bool`。转换到更小的类型时会截断，而且不会报错：



```rust
fn main() {
    let big: i32 = 300;
    let small = big as u8;

    println!("{small}"); // 44
}
```

浮点数转整数会直接砍掉小数部分，不会四舍五入。想要更接近的整数，先调用 `.round()`：



```rust
fn main() {
    println!("{}", 3.99_f64 as i32);        // 3
    println!("{}", 3.99_f64.round() as i32); // 4
}
```

浮点数超出目标整数范围时，`as` 会停在边界上。`300.0_f64 as u8` 得到 `255`，`-5.0_f64 as u8` 得到 `0`。整数之间的 `as` 则会绕回，`300_i32 as u8` 得到 `44`。

字符串转数字用 `.parse()`：



```rust
fn main() {
    let text = "42";
    let number: i32 = text.parse().expect("不是有效的数字");

    println!("{}", number + 8);
}
```

`.parse()` 可能失败，所以返回 `Result`。这里的 `.expect()` 表示失败时带着提示信息退出，等学到错误处理时再换成更完整的处理方式。

数字转字符串用 `.to_string()`：



```rust
fn main() {
    let number = 42;
    let text = number.to_string();

    println!("{text}!");
}
```

## 整数溢出

每种整数类型都有固定范围。`u8` 只能放 `0` 到 `255`，到顶之后再加就会溢出。

在 `cargo run` 的 debug 构建里，Rust 会检查溢出，发现问题直接 panic。在 `cargo run --release` 的 release 构建里，为了性能会关掉这些检查，结果按二进制补码绕回：`250u8 + 10` 会变成 `4`。

如果数字是直接写在代码里的，编译器有时在编译阶段就能发现：



```rust
fn main() {
    let level: u8 = 255 + 1;
    println!("{level}");
}
```

这段代码会得到 `this arithmetic operation will overflow`，连编译都过不去。

真正需要处理溢出时，不要依赖默认行为，可以按场景选择方法：



```rust
fn main() {
    let score: u8 = 250;

    println!("{:?}", score.checked_add(10));     // None
    println!("{}", score.saturating_add(10));    // 255
    println!("{}", score.wrapping_add(10));      // 4
    println!("{:?}", score.overflowing_add(10)); // (4, true)
}
```

`checked_add` 放不下就返回 `None`，适合金额、数量这类算错会出问题的值。`saturating_add` 到边界就停住，适合血量、音量、库存。`wrapping_add` 明确表示允许绕回，哈希和循环计数器会用到。`overflowing_add` 同时给出结果和是否溢出。

从更大的类型转到更小的类型时，如果值来自外部输入，用 `u8::try_from` 更稳妥：



```rust
fn main() {
    let big: i32 = 300;

    match u8::try_from(big) {
        Ok(value) => println!("转换成功：{value}"),
        Err(error) => println!("放不下：{error}"),
    }
}
```

## 字符串的常用操作

`String` 可以增长，常用 `push_str` 追加一段文本，`push` 追加一个字符。它在栈上保存指针、长度和容量，真正的字符数据放在堆上：

![Rust String 在栈和堆上的结构，切片借用其中一段字节](https://rusttutorial.org/zh-cn/diagrams/string-stack-heap.svg)

*图：`String` 在栈上保存指针、长度、容量，堆上保存 UTF-8 字节；切片只借用其中一段。*

```rust
fn main() {
    let mut greeting = String::from("Hello");

    greeting.push_str(", Rust");
    greeting.push('!');

    println!("{greeting}");
}
```

拼接字符串可以用 `+`，也可以用 `format!`。`+` 会移动左边的 `String`，右边只接受 `&str`，拼多段时写起来别扭。`format!` 不移动任何值，通常更清楚：



```rust
fn main() {
    let first = String::from("Hello, ");
    let second = String::from("Rust!");

    let combined = format!("{first}{second}");
    println!("{combined}");
}
```

常用方法还有 `trim`、`to_uppercase`、`to_lowercase`、`contains`、`replace`：



```rust
fn main() {
    let text = " Hello, Rust! ";

    println!("{}", text.trim());
    println!("{}", text.to_lowercase());
    println!("{}", text.contains("Rust"));
    println!("{}", text.trim().replace("Rust", "World"));
}
```

Rust 的字符串是 UTF-8 编码，不能直接用 `text[0]` 取字符，因为一个字符可能占多个字节。要逐个处理字符，用 `.chars()`：



```rust
fn main() {
    for c in "Rust🦀".chars() {
        println!("{c}");
    }
}
```

`.len()` 返回的是字节数。一个汉字在 UTF-8 里通常占 3 个字节，所以中文文本的长度和字符个数经常对不上。需要字符数量时，用 `.chars().count()`。

## 布尔值与条件

`bool` 只有两个值，比较运算和逻辑运算都会产生布尔值。`if` 的条件必须是真正的 `bool`，Rust 不会把 `0`、空字符串或者 `null` 当成假值：



```rust
fn main() {
    let is_raining = true;

    if is_raining {
        println!("带上伞");
    } else {
        println!("伞放家里就行");
    }
}
```

这个限制看起来严格，实际能挡掉不少类型混淆导致的 bug。写条件时也不需要 `== true` 或 `== false`，直接用变量或者加 `!` 就行。

## 串起来写一个小程序

把变量、字符串、类型转换、布尔值和格式化输出放在一起：



```rust
fn main() {
    let name = "Ferris";
    let price: f64 = 19.9;
    let count: u32 = 3;

    let total = price * count as f64;
    let free_shipping = total >= 50.0;

    println!("{name} 买了 {count} 件，总价 {total:.2} 元");
    println!("包邮：{free_shipping}");
}
```

这里 `count as f64` 不能省，`f64` 和 `u32` 不会自动混算。`{total:.2}` 保留两位小数，`{free_shipping}` 直接打印布尔值。

再试一个带溢出处理的库存示例：



```rust
fn main() {
    let stock: u8 = 250;
    let incoming: u8 = 10;

    let after = stock.saturating_add(incoming);
    println!("入库后的库存：{after}");
}
```

`250 + 10` 超过了 `u8` 的上限，`saturating_add` 会停在 `255`。如果业务上应该拒绝这次入库，换成 `checked_add`，再把 `None` 当成错误处理。

## 常见报错怎么看

Rust 的编译器报错信息通常很长，但结构很清楚。先看第一行的错误类型，再看 `-->` 指向的文件和行号，最后看 `help:` 给出的修改建议。

几个新手常遇到的：



* `cannot find function println`：漏了 `!`，`println` 是宏，要写成 `println!`。

* `cannot assign twice to immutable variable`：变量没有加 `mut`。

* `mismatched types`：类型对不上，常见于 `i32` 和 `f64` 混用。

* `attempt to add with overflow`：整数溢出，debug 构建会直接 panic。

* `doesn't implement Display`：这个类型不能用 `{}` 打印，试试 `{:?}`。

遇到不认识的错误码，可以运行 `rustc --explain E0384` 这样的命令，编译器会给出更完整的解释和示例。

## 接下来学什么

基础语法过一遍之后，下一步是所有权、借用和生命周期。它们才是 Rust 真正和其他语言拉开差距的地方，也是前面 `&str` 和 `String` 为什么要有区别的答案。

再往后是结构体、枚举、模式匹配、错误处理、模块和测试。先把 `cargo run`、`cargo check`、`cargo fmt`、`cargo clippy` 这几条命令用熟，再慢慢加新东西，学习曲线会平缓很多。



***

参考资料：[Rust 官方文档](https://rust-lang.org/zh-CN/learn/)
