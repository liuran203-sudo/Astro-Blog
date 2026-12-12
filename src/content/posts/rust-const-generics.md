---
title: "Const 泛型与类型级编程"
date: 2027-02-25T10:00:00+08:00
description: "从固定容量缓冲区、const fn 和矩阵维度讲到 PhantomData 单位、typestate 与稳定版的 const 泛型限制。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "const 泛型", "类型系统", "泛型", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

普通泛型把类型当参数，const 泛型把值当参数。`[u8; 4]` 和 `[u8; 8]` 是不同类型，`Buffer<4>` 和 `Buffer<8>` 也是。长度、维度、容量这些编译期已知的数字，可以直接写进类型。

这让“固定大小”从注释和运行时检查，变成编译器能验证的约束。

## 固定容量缓冲区

先看一个不分配堆的缓冲区：

```rust
struct Buffer<const N: usize> {
    data: [u8; N],
    len: usize,
}

impl<const N: usize> Buffer<N> {
    fn new() -> Self {
        Self { data: [0; N], len: 0 }
    }

    fn push(&mut self, byte: u8) -> Result<(), u8> {
        if self.len == N {
            return Err(byte);
        }
        self.data[self.len] = byte;
        self.len += 1;
        Ok(())
    }

    fn as_slice(&self) -> &[u8] {
        &self.data[..self.len]
    }
}

fn main() {
    let mut buffer = Buffer::<3>::new();
    assert!(buffer.push(1).is_ok());
    assert!(buffer.push(2).is_ok());
    assert!(buffer.push(3).is_ok());
    assert_eq!(buffer.push(4), Err(4));
    assert_eq!(buffer.as_slice(), &[1, 2, 3]);
}
```

`Buffer<3>` 的 `data` 是 `[u8; 3]`，容量在类型里。`Buffer<4>` 是另一个类型，不能把前者赋给后者。`N` 在编译期确定，结构体本身大小固定，可以放在栈上，也可以嵌进其他结构体。

`impl<const N: usize> Buffer<N>` 为每个具体 `N` 生成一份实现。`Buffer<3>` 和 `Buffer<4>` 各自单态化，运行时不保存 `N` 字段。

固定容量适合嵌入式、协议帧、实时系统和小型缓存。容量是业务约束的一部分时，让类型承载它，比在运行时检查 `len < capacity` 更难写错。

## const fn：编译期算出来的值

`const fn` 可以在编译期求值，也可以当普通函数调用：

```rust
const fn clamp<const N: usize>(value: usize) -> usize {
    if value > N { N } else { value }
}

const LIMIT: usize = clamp::<8>(12);

fn main() {
    assert_eq!(LIMIT, 8);
    assert_eq!(clamp::<8>(3), 3);
}
```

`clamp::<8>(12)` 在编译期得到 `8`。`const fn` 里能用 `if`、`match`、循环和大多数算术；不能做堆分配，不能调用非 const 函数。

const 泛型和 `const fn` 经常一起用：

```rust
const fn buffer_size<const N: usize>() -> usize {
    N * 2
}

const SIZE: usize = buffer_size::<16>();

fn main() {
    assert_eq!(SIZE, 32);
}
```

`const fn` 里的 panic 会变成编译错误。需要保证某个值非零时，可以在 const 上下文里 `assert!`，让错误提前到构建阶段。

## 多维矩阵

多个 const 参数可以表达维度：

```rust
struct Matrix<const R: usize, const C: usize> {
    data: [[f64; C]; R],
}

impl<const R: usize, const C: usize> Matrix<R, C> {
    fn zeros() -> Self {
        Self { data: [[0.0; C]; R] }
    }

    fn get(&self, row: usize, col: usize) -> f64 {
        self.data[row][col]
    }
}

fn main() {
    let matrix = Matrix::<2, 3>::zeros();
    assert_eq!(matrix.get(1, 2), 0.0);
}
```

`Matrix<2, 3>` 是两行三列，`Matrix<3, 2>` 是三行两列，类型不同。矩阵乘法要求左矩阵列数等于右矩阵行数，这个约束可以写进函数签名，让维度不匹配在编译期失败。

稳定版的限制在这里出现：函数的返回类型不能直接写 `Matrix<R, C2>` 之外的 `R * C` 这类表达式。比如把两个矩阵相乘，结果维度是 `(R, C2)`，这本身可以写；但中间如果要用 `R + 1`、`C * 2` 这种泛型常量表达式，就需要 nightly 的 `generic_const_exprs`。

稳定版能表达“维度是参数”，不能自由表达“维度由参数计算”。需要复杂维度运算时，用 `typenum` 把数字提升到类型层，或者把计算放到运行时并检查。

## 数组初始化

`std::array::from_fn` 可以按索引初始化非 `Copy` 元素：

```rust
fn make<const N: usize>() -> [String; N] {
    std::array::from_fn(|i| format!("item-{i}"))
}

fn main() {
    let items = make::<3>();
    assert_eq!(items[0], "item-0");
    assert_eq!(items[2], "item-2");
}
```

`[String::new(); N]` 不行，因为 `String` 不是 `Copy`；`from_fn` 对每个位置调用一次闭包，能生成不同的值。它适合初始化固定大小的表、句柄数组和测试数据。

`MaybeUninit` 可以逐元素初始化大数组，但需要 `unsafe` 保证每个元素都被写入、不会读取未初始化内存。安全代码优先用 `from_fn`，性能确实不够时再考虑 `MaybeUninit`。

## 类型级单位：`PhantomData`

const 泛型管数字，`PhantomData` 管“类型标签”。单位换算可以用一个零大小的类型参数区分：

```rust
use std::marker::PhantomData;

struct Meters;
struct Feet;

#[derive(Debug, PartialEq)]
struct Quantity<U> {
    value: f64,
    _unit: PhantomData<U>,
}

impl<U> Quantity<U> {
    fn new(value: f64) -> Self {
        Self {
            value,
            _unit: PhantomData,
        }
    }
}

impl Quantity<Meters> {
    fn add(self, other: Self) -> Self {
        Self::new(self.value + other.value)
    }
}

fn main() {
    let a = Quantity::<Meters>::new(1.0);
    let b = Quantity::<Meters>::new(2.0);
    let total = a.add(b);
    assert_eq!(total.value, 3.0);

    let _feet = Quantity::<Feet>::new(3.0);
    // let _ = _feet.add(b); // 类型不匹配
}
```

`Quantity<Meters>` 和 `Quantity<Feet>` 是不同类型。`add` 只定义在 `Quantity<Meters>` 上，米和英尺不能直接相加。`PhantomData<U>` 不占空间，`Quantity<U>` 的大小仍然是一个 `f64`。

需要跨单位换算时，写显式的 `From` 或方法：

```rust
impl Quantity<Feet> {
    fn to_meters(self) -> Quantity<Meters> {
        Quantity::new(self.value * 0.3048)
    }
}
```

这样换算发生在明确的方法调用里，不会因为两个 `f64` 碰巧相加而静默出错。

## typestate：用类型表示状态

同一套思路可以表示状态机：

```rust
use std::marker::PhantomData;

struct Disconnected;
struct Connected;

struct Client<S> {
    _state: PhantomData<S>,
}

impl Client<Disconnected> {
    fn new() -> Self {
        Self { _state: PhantomData }
    }

    fn connect(self) -> Client<Connected> {
        Client { _state: PhantomData }
    }
}

impl Client<Connected> {
    fn send(&self, message: &str) {
        println!("send: {message}");
    }
}

fn main() {
    let client = Client::<Disconnected>::new();
    let client = client.connect();
    client.send("hello");
}
```

`send` 只存在于 `Client<Connected>` 上。未连接的 client 调用 `send` 会编译失败，不需要运行时 `if connected` 检查。

typestate 适合状态少、转换顺序固定的流程，比如连接握手、构建器、协议阶段。状态一多，类型组合会膨胀；开放状态集合用枚举更合适。

## const 泛型 trait

trait 里也可以有 const 参数：

```rust
trait FixedSize {
    const LEN: usize;
}

struct Packet<const N: usize>;

impl<const N: usize> FixedSize for Packet<N> {
    const LEN: usize = N;
}

fn main() {
    assert_eq!(Packet::<16>::LEN, 16);
}
```

`FixedSize` 把长度暴露成关联常量，泛型代码可以按 `T::LEN` 分配缓冲区。和关联类型一样，每个实现只能有一个 `LEN`；需要多个长度时，把长度放到 trait 参数上。

## 稳定版的边界

截至本文写作时，稳定版 const 泛型支持这些参数类型：

- 整数类型，比如 `usize`、`u32`、`i64`。
- `bool`。
- `char`。

不支持的类型和表达式：

- 浮点数不能做 const 参数。
- `String`、`Vec`、普通结构体不能直接做 const 参数。
- `&'static str` 和自定义类型需要 nightly 的 `adt_const_params`。
- 泛型常量表达式，比如 `[u8; N + 1]`，需要 `generic_const_exprs`。
- 依赖泛型参数的复杂 `where` 约束，stable 下经常写不出来。

需要这些能力时，有三条路：

- 用 `typenum` 把数字编码成类型，在 stable 上做类型级算术。
- 用 `generic-array`、`heapless`、`arrayvec` 这类已经封装好的库。
- 把长度改成运行时 `usize`，在构造函数里检查，接受一次运行时分支。

`typenum` 的表达能力强，错误信息也更绕；`heapless::Vec<T, N>` 提供固定容量 Vec，接口接近标准库；`arrayvec::ArrayVec<T, N>` 类似。选择标准是“约束是否值得写进类型”，不是“能不能用 const 泛型”。

## 单态化与代码体积

每个 const 参数组合都会生成一份单态化代码。`Buffer<16>`、`Buffer<32>`、`Buffer<64>` 是三份 `push` 和 `as_slice`。组合多、函数大时，二进制会膨胀。

控制方法：

- 只把容量作为类型参数，把大部分逻辑放进接收 `&mut [u8]` 的内部函数。
- 用 `&[T]` 或 `Vec<T>` 处理运行时长度，避免为每个长度生成代码。
- 限制 const 参数的取值集合，不要让它成为开放集合。
- 用 `cargo llvm-lines` 看单态化带来的 LLVM IR 行数。

const 泛型适合“长度是类型身份”的场景：矩阵维度、协议帧、固定缓冲、编译期表。长度只是运行时数据时，切片和 `Vec` 更简单。

## 检查清单

- 固定容量、固定维度的数据用 const 泛型，让长度进入类型。
- 需要编译期计算时用 `const fn`，把错误提前到构建阶段。
- 多维数组用多个 const 参数，维度不匹配在编译期失败。
- 非 `Copy` 数组用 `std::array::from_fn` 初始化。
- 单位、状态标签用 `PhantomData`，不占运行时空间。
- typestate 只用于状态少、顺序固定的流程。
- trait 里的长度用关联常量，多个长度用 trait 参数。
- stable 不支持泛型常量表达式，复杂维度运算用 `typenum` 或运行时检查。
- 注意单态化带来的代码体积，逻辑尽量下沉到切片函数。
- const 泛型不是默认选项，运行时长度更简单时用 `&[T]` 或 `Vec<T>`。

const 泛型把“这个长度必须是多少”从文档搬到类型里。类型级编程再往前走一步，把单位、状态和维度也变成类型。代价是更复杂的签名和更多的单态化代码，收益是编译期就能排除一整类错误。

## 相关链接

- [Rust Reference: Generic parameters](https://doc.rust-lang.org/reference/items/generics.html#const-generics)
