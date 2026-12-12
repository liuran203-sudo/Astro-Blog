---
title: "宏：声明宏与过程宏"
date: 2027-01-20T10:00:00+08:00
description: "从 macro_rules! 的模式匹配、重复和卫生性讲到 derive、属性宏与函数式过程宏，理解编译前的代码生成。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "宏", "元编程", "过程宏", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

`println!`、`vec!`、`format!`、`#[derive(Debug)]` 和 `#[tokio::main]` 都属于宏。它们能在编译前生成代码，所以可以接受可变数量的参数，也可以根据类型结构写出整段 `impl`。

这一篇分两部分：`macro_rules!` 负责模式匹配和重复展开，过程宏则是真正运行在编译器里的 Rust 函数。前者适合轻量的语法糖，后者适合 derive、属性和函数式宏。

## 宏在编译前展开

普通函数的参数个数和类型在签名里固定。`println!` 可以没有参数，也可以带一串格式参数，因为它在编译前就被替换成对应的代码。宏展开发生在类型检查之前，展开出来的代码仍然要经过借用检查、类型检查和单态化。

宏可以出现在表达式、语句、模式、类型和项的位置。`vec![1, 2, 3]` 是表达式，`macro_rules!` 可以生成 `struct`、`impl` 和函数，过程宏可以给类型追加实现。函数做不到这些，函数只能在运行时被调用。

宏没有运行时调用栈。调试宏时，断点通常停在展开后的代码里；想看清楚宏到底生成了什么，用 `cargo expand`。

## `macro_rules!`：用模式匹配生成代码

最简单的声明宏接受一个表达式，把它替换成另一段表达式：

```rust
macro_rules! square {
    ($value:expr) => {{
        let value = $value;
        value * value
    }};
}

fn main() {
    println!("{}", square!(2 + 3));
}
```

`$value:expr` 表示匹配一个表达式，并把它绑定为 `$value`。`=>` 右边是展开后的代码。双大括号先创建一个块表达式，把参数求值一次存进 `value`，再计算平方。

如果直接写 `$value * $value`，`square!(2 + 3)` 会展开成 `2 + 3 * 2 + 3`，结果是 `11`；参数里有函数调用时还会执行两次。宏只做文本替换，括号、临时变量和求值次数都要自己控制。

调用宏时名字后面带 `!`，定义时宏名不带 `!`。`macro_rules!` 的规则按书写顺序匹配，第一条匹配成功就停止。

## 多条规则与递归

一个宏可以有多条规则，用分号隔开。下面这个 `max!` 用递归处理任意数量的参数：

```rust
macro_rules! max {
    ($value:expr) => {
        $value
    };
    ($first:expr, $($rest:expr),+) => {{
        let first = $first;
        let biggest = max!($($rest),+);

        if first > biggest {
            first
        } else {
            biggest
        }
    }};
}

fn main() {
    println!("{}", max!(7));
    println!("{}", max!(3, 9, 4));
    println!("{}", max!(2.5, 1.0));
}
```

`max!(3, 9, 4)` 先匹配第二条规则，把 `3` 存进 `first`，再展开 `max!(9, 4)`；下一层继续展开 `max!(4)`，最后匹配第一条规则。基础规则要放在前面，否则单参数调用也能匹配递归规则，展开就停不下来。

`$($rest:expr),+` 里的 `+` 表示一个或多个，`*` 表示零个或多个。逗号是分隔符，`$()` 包住要重复的部分。宏展开有递归深度限制，嵌套太深时编译器会报 `recursion limit`，可以通过 crate 属性调整，但通常说明宏设计得太绕。

## 重复与可选分隔符

`vec!` 的核心就是重复展开。自己写一个简化版本：

```rust
macro_rules! my_vec {
    () => {
        std::vec::Vec::new()
    };
    ($($value:expr),+ $(,)?) => {{
        let mut values = std::vec::Vec::new();
        $(values.push($value);)+
        values
    }};
}

fn main() {
    let empty: Vec<i32> = my_vec![];
    let numbers = my_vec![1, 2, 3,];

    println!("{empty:?} {numbers:?}");
}
```

`$(,)?` 允许末尾多一个逗号，`my_vec![1, 2, 3,]` 和 `my_vec![1, 2, 3]` 都能匹配。展开部分里的 `$(values.push($value);)+` 会按匹配到的元素重复生成语句。

空分支返回 `Vec::new()`，类型需要调用方补上注解，因为空集合没有元素可以推断类型。宏可以用 `()`、`[]` 或 `{}` 调用，`vec!` 习惯用方括号，其他分隔符在语法上同样有效。

## 片段类型与卫生性

`expr` 只匹配表达式，宏还可以匹配其他语法片段：

| 片段 | 匹配内容 | 常见用途 |
| --- | --- | --- |
| `expr` | 表达式 | 计算、函数参数 |
| `ident` | 标识符 | 生成类型名、字段名、函数名 |
| `ty` | 类型 | 生成结构体字段、函数签名 |
| `literal` | 字面量 | 配置值、固定文本 |
| `pat` | 模式 | 生成 `match` 分支 |
| `path` | 路径 | 调用函数、引用类型 |
| `item` | 项 | 生成函数、结构体、`impl` |
| `stmt` | 语句 | 生成语句序列 |
| `block` | 块 | 接受一段 `{ ... }` |
| `tt` | token 树 | 需要自行解析的语法 |
| `meta` | 属性内容 | 处理 `#[...]` 内部 |
| `vis` | 可见性 | 生成 `pub` 或私有项 |

片段后面能跟什么 token 有额外限制。`expr` 后面通常只能接 `=>`、`,` 或 `;`，写成 `$x:expr * 2` 会报错，因为编译器无法判断 `*` 属于表达式还是宏语法。遇到这类报错，把整个表达式包进括号，或者换一个片段类型。

宏有卫生性。宏内部定义的局部变量通常不会和调用处的同名变量冲突：

```rust
macro_rules! make_value {
    () => {{
        let value = 10;
        value
    }};
}

fn main() {
    let value = 3;
    println!("{} {}", value, make_value!());
}
```

宏里的 `value` 和 `main` 里的 `value` 各自独立。跨 crate 导出宏时，路径要写 `$crate::`，它指向定义宏的 crate，不受调用方 `use` 的影响：

```rust
pub mod __private {
    pub use std::vec::Vec;
}

#[macro_export]
macro_rules! make_vec {
    () => {
        $crate::__private::Vec::new()
    };
}
```

`__private` 是 crate 提供给宏使用的公开辅助模块，名称用双下划线提示“不要直接依赖”。`#[macro_export]` 把宏放到 crate 根，调用方可以用 `use crate_name::make_vec;` 引入。旧代码里的 `#[macro_use]` 仍然能工作，新代码优先用路径导入。

宏的卫生性并不覆盖所有名字。宏生成的类型名、函数名和字段名仍然可能和调用方冲突；生成项时带一个独特前缀，或者把实现放进普通函数，让宏只负责薄薄一层转发。

## 常见坑

- 参数重复求值：`$value * $value` 会执行两次，先用 `let` 保存。
- 缺少括号：展开后的运算符优先级可能和调用者预期不同，用块表达式包住结果。
- 片段后接错 token：`expr` 后面接 `*`、`+` 等可能触发 follow-set 错误。
- 定义顺序：`macro_rules!` 按文本顺序生效，宏定义要出现在使用之前；跨 crate 用 `#[macro_export]` 和路径导入。
- 错误位置：宏展开后的错误可能指向调用处，先用 `cargo expand` 看生成代码。
- 过度使用：能用函数、泛型或 trait 解决的重复，不要先写宏。

## 过程宏：编译时运行的 Rust 函数

过程宏是一个在编译期运行的函数，输入 `TokenStream`，输出 `TokenStream`。编译器把输出当作手写代码继续编译。过程宏有三种：

| 类型 | 使用者写法 | 作用 | 例子 |
| --- | --- | --- | --- |
| derive 宏 | `#[derive(Serialize)]` | 在类型旁边追加代码 | serde、thiserror |
| 属性宏 | `#[route(GET, "/")]` | 替换被标注的项 | `#[tokio::main]` |
| 函数式宏 | `sql!(SELECT ...)` | 处理括号里的 token | sqlx、yew |

derive 宏保留原类型，只追加 `impl`；属性宏接收属性参数和原项，返回替换后的项；函数式宏看起来像 `macro_rules!` 调用，但解析逻辑由 Rust 函数决定。

过程宏必须放在单独的 crate 里，并在 `Cargo.toml` 里声明 `proc-macro = true`：

```toml
[lib]
proc-macro = true
```

这个 crate 只能导出宏，不能导出普通函数或 trait。常见做法是准备两个 crate：一个放 trait 和公开 API，另一个放 derive 宏，前者重新导出后者。serde 和 serde_derive 就是这种结构。

## 写一个 derive 宏

先搭一个最小工作空间：

```text
procmacro-demo/
├── Cargo.toml
├── hello_macro/
│   ├── Cargo.toml
│   └── src/lib.rs
├── hello_macro_derive/
│   ├── Cargo.toml
│   └── src/lib.rs
└── shop/
    ├── Cargo.toml
    └── src/main.rs
```

根 `Cargo.toml` 把三个 crate 放进同一个 workspace：

```toml
[workspace]
members = ["hello_macro", "hello_macro_derive", "shop"]
resolver = "2"
```

宏 crate 的依赖：

```toml
[package]
name = "hello_macro_derive"
version = "0.1.0"
edition = "2024"

[lib]
proc-macro = true

[dependencies]
proc-macro2 = "1"
quote = "1"
syn = "2"
```

`syn` 把 token 解析成语法树，`quote` 把类似 Rust 的代码写回 token，`proc-macro2` 提供编译器之外的 token 类型，方便写辅助函数和测试。

`hello_macro/src/lib.rs` 放 trait，并重新导出 derive：

```rust
pub trait HelloMacro {
    fn hello_macro();
}

pub trait Describe {
    fn type_name() -> &'static str;
    fn field_names() -> &'static [&'static str];
}

pub use hello_macro_derive::{Describe, HelloMacro};
```

`hello_macro/Cargo.toml` 需要依赖 `hello_macro_derive`，路径指向同级目录。derive crate 本身不依赖 trait crate，它生成代码时只写完整路径 `hello_macro::HelloMacro`，由使用者提供这个依赖。

derive 的实现：

```rust
use proc_macro::TokenStream;
use quote::quote;
use syn::{parse_macro_input, DeriveInput};

#[proc_macro_derive(HelloMacro)]
pub fn hello_macro_derive(input: TokenStream) -> TokenStream {
    let ast = parse_macro_input!(input as DeriveInput);
    let name = &ast.ident;

    let generated = quote! {
        impl hello_macro::HelloMacro for #name {
            fn hello_macro() {
                println!("Hello, Macro! My name is {}!", stringify!(#name));
            }
        }
    };

    generated.into()
}
```

`parse_macro_input!` 把 token 解析成 `DeriveInput`，解析失败时自动返回编译错误。`ast.ident` 是类型名，`quote!` 里的 `#name` 把这个标识符插入生成的代码，`stringify!(#name)` 在调用方展开成字符串字面量。

这里写的是完整路径 `hello_macro::HelloMacro`。生成的代码会被贴进使用者的文件，不能假设对方 `use` 了哪个 trait。`.into()` 把 `proc_macro2::TokenStream` 转回编译器使用的 `proc_macro::TokenStream`。

使用方：

```rust
use hello_macro::HelloMacro;

#[derive(HelloMacro)]
struct Product;

fn main() {
    Product::hello_macro();
}
```

`#[derive(HelloMacro)]` 只追加 `impl`，`Product` 本身保持不变。宏在编译 `shop` 时运行，运行程序时已经没有宏了。

## 读取字段与返回错误

derive 的价值在于读取类型结构。下面这个 `Describe` 列出结构体的字段名：

```rust
use proc_macro::TokenStream;
use quote::quote;
use syn::{parse_macro_input, Data, DeriveInput, Fields};

#[proc_macro_derive(Describe)]
pub fn describe_derive(input: TokenStream) -> TokenStream {
    let ast = parse_macro_input!(input as DeriveInput);

    expand_describe(&ast)
        .unwrap_or_else(|error| error.to_compile_error())
        .into()
}

fn expand_describe(ast: &DeriveInput) -> syn::Result<proc_macro2::TokenStream> {
    let name = &ast.ident;

    let Data::Struct(data) = &ast.data else {
        return Err(syn::Error::new_spanned(
            name,
            "Describe 只能用于结构体",
        ));
    };

    let field_names: Vec<String> = match &data.fields {
        Fields::Named(fields) => fields
            .named
            .iter()
            .map(|field| field.ident.as_ref().unwrap().to_string())
            .collect(),
        Fields::Unit => Vec::new(),
        Fields::Unnamed(_) => {
            return Err(syn::Error::new_spanned(
                name,
                "Describe 需要具名字段",
            ));
        }
    };

    Ok(quote! {
        impl hello_macro::Describe for #name {
            fn type_name() -> &'static str {
                stringify!(#name)
            }

            fn field_names() -> &'static [&'static str] {
                &[#(#field_names),*]
            }
        }
    })
}
```

`Data::Struct`、`Data::Enum` 和 `Data::Union` 区分类型种类；结构体字段又分 `Fields::Named`、`Fields::Unnamed` 和 `Fields::Unit`。`field.ident.as_ref().unwrap()` 在具名字段里是安全的，元组结构体没有字段名，前面的分支已经拒绝了它。

`#(#field_names),*` 是 quote 的重复语法，把 `Vec<String>` 里的每个名字插进去，用逗号分隔。`String` 会被写成字符串字面量，最终得到 `&["id", "name"]`。

在 `shop` 里给 `Product` 加上字段，再同时派生两个宏：

```rust
use hello_macro::{Describe, HelloMacro};

#[derive(HelloMacro, Describe)]
struct Product {
    id: u32,
    name: String,
}

fn main() {
    Product::hello_macro();
    println!("{} {:?}", Product::type_name(), Product::field_names());
}
```

`Product::field_names()` 返回 `["id", "name"]`，顺序和字段声明一致。字段名由 derive 在编译期读出来，运行时没有反射，也没有额外的字符串查找。

错误用 `syn::Error::new_spanned(name, ...)` 创建，`name` 的 span 指向使用者的类型名，编译器会把下划线标在正确位置。`to_compile_error()` 把错误变成 `compile_error!` 调用，宏函数不需要 panic。

如果 derive 要支持泛型结构体，还要把泛型参数带进 `impl`：

```rust
let (impl_generics, ty_generics, where_clause) = ast.generics.split_for_impl();

quote! {
    impl #impl_generics hello_macro::Describe for #name #ty_generics #where_clause {
        // ...
    }
}
```

漏掉这一步时，`struct Page<T>` 会生成 `impl Describe for Page`，编译器会报缺少泛型参数。

## 属性宏与函数式宏

属性宏接收两部分：属性自己的参数，以及被标注的项。下面这个 `keep` 原样返回项：

```rust
use proc_macro::TokenStream;

#[proc_macro_attribute]
pub fn keep(_attr: TokenStream, item: TokenStream) -> TokenStream {
    item
}
```

真实属性宏会解析 `_attr`，修改或替换 `item`。`#[tokio::main]` 就是把 `async fn main` 改写成启动运行时的普通 `fn main`。

函数式宏只接收括号里的 token，返回替换后的代码：

```rust
use proc_macro::TokenStream;

#[proc_macro]
pub fn make_answer(_input: TokenStream) -> TokenStream {
    "fn answer() -> u32 { 42 }".parse().unwrap()
}
```

在项的位置调用 `make_answer!();`，会生成一个 `answer` 函数。实际宏通常会解析 `_input`，根据参数生成不同的代码；`sqlx::query!` 就是在这里读取 SQL 并在编译期检查。

## 测试与调试

`cargo expand` 能展开所有宏，看到 derive 生成的 `impl`、`macro_rules!` 生成的语句：

```bash
cargo install cargo-expand
cargo expand -p shop
```

过程宏 crate 只能导出宏，直接在里面写单元测试不方便。把使用宏的代码放进普通 crate 的集成测试里，调用生成出来的函数或 trait 方法。需要测试编译错误时，用 `trybuild` 把“应该编译失败”的文件和期望的 `.stderr` 比较。先在 `dev-dependencies` 里加上 `trybuild`：

```rust
#[test]
fn ui() {
    let cases = trybuild::TestCases::new();
    cases.compile_fail("tests/ui/*.rs");
}
```

把解析和生成逻辑拆成普通函数，比如 `expand_describe`，就可以用 `syn::parse_quote!` 构造输入，在宏 crate 的单元测试里直接检查输出的 token。宏函数本身只负责解析、调用辅助函数和转换错误。

## 什么时候值得写宏

先试函数、泛型和 trait。大多数重复代码用这些工具就能消掉，而且错误信息、调试和 IDE 支持都更好。

需要接受可变数量参数、生成语法结构，或者把一段 DSL 展开成 Rust 代码时，考虑 `macro_rules!`。它不需要额外 crate，适合 crate 内部的小型语法糖。

只有当代码取决于类型的结构，比如字段名、变体、属性，并且很多类型都需要同一套生成逻辑时，过程宏才划算。代价是额外的 crate、`syn` 的编译时间、更难的错误定位，以及更弱的编辑器支持。

宏一旦发布就是公开 API。调用语法、生成的名称、错误信息和展开行为都会影响使用者，需要像普通 API 一样写文档、做版本管理和编译测试。

## 检查清单

- `!` 表示宏调用，展开发生在编译前，展开后的代码仍要类型检查。
- `macro_rules!` 按规则顺序匹配，基础规则放前面，递归规则放后面。
- `$()` 负责重复，`*` 是零个或多个，`+` 是一个或多个，`$(,)?` 允许尾随逗号。
- 参数只求值一次，展开结果用块表达式包住，避免优先级问题。
- 跨 crate 的宏用 `#[macro_export]` 和 `$crate::`，生成代码写完整路径。
- 过程宏放在 `proc-macro = true` 的独立 crate，derive 追加代码，属性宏替换项，函数式宏处理 token。
- 用 `syn` 解析、`quote` 生成、`proc-macro2` 写辅助函数。
- 错误用 `syn::Error::new_spanned(...).to_compile_error()`，不要 panic。
- 用 `cargo expand` 检查展开结果，用 `trybuild` 测试编译失败。
- 能用函数、泛型或 trait 解决时，不写宏。

宏把“写代码”变成“写生成代码的代码”。声明宏靠模式匹配，过程宏靠 Rust 函数和 token 流；两者都在编译期工作，最终留下的只有展开后的普通 Rust。

## 相关链接

- [Rust Reference：Macros](https://doc.rust-lang.org/reference/macros.html)
