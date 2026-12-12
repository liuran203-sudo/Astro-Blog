---
title: "Miri、Fuzz 与供应链"
date: 2027-02-22T10:00:00+08:00
description: "用 Miri 检查 unsafe 的未定义行为，用 cargo-fuzz 把解析器打穿，再用 cargo-audit、cargo-deny 和锁定依赖守住供应链。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "unsafe", "Miri", "模糊测试", "供应链", "安全", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

`unsafe` 代码能通过编译，不代表行为正确。测试能覆盖你想到的输入，覆盖不了别名规则、未初始化内存和越界指针。依赖能装上，也不代表它没有漏洞、许可证问题或恶意构建脚本。

这一篇补三道检查：Miri 检查未定义行为，fuzz 找运行时崩溃，供应链工具检查依赖。

## Miri：在解释器里跑 MIR

Miri 是 Rust 的 MIR 解释器。它按 Rust 的内存模型执行代码，能发现越界访问、use-after-free、未初始化读取、无效指针、别名违规和数据竞争。

安装：

```bash
rustup toolchain install nightly
rustup +nightly component add miri
cargo +nightly miri setup
```

跑测试：

```bash
cargo +nightly miri test
```

Miri 比正常测试慢几个数量级。它适合跑单元测试和小型集成测试，不适合跑完整基准或大文件处理。

一个合法的裸指针测试：

```rust
#[cfg(test)]
mod tests {
    #[test]
    fn raw_pointer_roundtrip() {
        let mut data = [1u8, 2, 3];
        let ptr = data.as_mut_ptr();

        unsafe {
            assert_eq!(*ptr.add(1), 2);
            *ptr.add(1) = 9;
        }

        assert_eq!(data, [1, 9, 3]);
    }
}
```

`ptr.add(1)` 仍在数组范围内，写入后通过安全切片读回，Miri 不会报错。把 `add(1)` 改成 `add(3)`，Miri 会指出越界访问；普通测试可能恰好读到相邻内存，什么也不报。

Miri 默认使用 Stacked Borrows 检查别名。启用的检查越严格，越容易发现潜在问题：

```bash
MIRIFLAGS="-Zmiri-strict-provenance -Zmiri-symbolic-alignment-check" \
  cargo +nightly miri test
```

`-Zmiri-strict-provenance` 禁止把整数随意转成指针，适合检查 FFI 边界。`-Zmiri-symbolic-alignment-check` 检查未对齐访问。需要 Tree Borrows 时加 `-Zmiri-tree-borrows`，它和 Stacked Borrows 是两套别名模型，结果可能不同。

Miri 的边界：

- FFI 调用、内联汇编、平台相关系统调用通常不支持。
- 某些 crate 依赖的 syscall 或硬件特性在 Miri 下不可用。
- 多线程支持有限，弱内存序模拟不完整。
- 运行慢，不能替代集成测试和压力测试。

遇到不支持的代码，用 `#[cfg(miri)]` 跳过，或者把平台相关部分隔离到单独模块。不要为了让 Miri 通过而删掉真正需要检查的测试。

## 别名违规比越界更隐蔽

下面这段代码能编译，但用 Miri 跑会暴露问题：

```rust
fn main() {
    let mut value = 1;
    let ptr = &mut value as *mut i32;
    let shared = unsafe { &*ptr };
    let exclusive = unsafe { &mut *ptr };

    *exclusive = 2;
    println!("{shared}");
}
```

`shared` 和 `exclusive` 同时存在，一个共享引用和一个可变引用指向同一块内存。普通运行可能打印 `2`，看起来正常；Miri 会指出违反别名规则。

这类问题在 `unsafe` 抽象里很常见：把 `&T` 和 `&mut T` 同时交给外部、在 `Vec` 扩容后继续使用旧指针、用 `transmute` 改生命周期。Miri 不能证明代码正确，但能把“看起来能跑”的未定义行为提前暴露出来。

## cargo-fuzz：用覆盖率找崩溃

Fuzz 和单元测试的目标不同。单元测试验证已知输入，fuzz 用覆盖率引导生成输入，寻找 panic、越界、死循环和解析器状态错误。

安装并初始化：

```bash
cargo install cargo-fuzz
cargo fuzz init
```

`cargo fuzz init` 会创建 `fuzz` crate。写一个解析器目标：

```rust
#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let _ = my_crate::parse(text);
    }
});
```

`fuzz_target!` 的闭包接收原始字节。先把字节转成 UTF-8，再交给解析器。解析器返回 `Result` 时，错误是正常路径；panic、越界和无限循环才是 fuzz 要找的问题。

运行：

```bash
cargo fuzz run parse -- -max_total_time=300 -rss_limit_mb=2048
```

`-max_total_time` 限制运行秒数，`-rss_limit_mb` 防止内存失控。崩溃样本写到 `fuzz/artifacts/parse/`，下次可以直接复现：

```bash
cargo fuzz run parse fuzz/artifacts/parse/crash-...
```

语料库在 `fuzz/corpus/parse/`。每次运行都会把新覆盖的输入加进去，积累起来就是回归测试集。语料太大时用 `cargo fuzz cmin parse` 做最小化。

结构化输入比原始字节更容易命中深层逻辑：

```rust
use arbitrary::Arbitrary;

#[derive(Debug, Arbitrary)]
struct Input {
    name: String,
    age: u8,
    tags: Vec<String>,
}

fuzz_target!(|input: Input| {
    let _ = my_crate::validate(input);
});
```

`arbitrary` 负责从字节生成结构体。它适合协议消息、配置文件和 AST，不适合直接测试“任意字节都不能 panic”的解析入口。

Fuzz 的工程约束：

- 目标函数必须无副作用，不写数据库、不发网络请求。
- 单次执行要快，否则覆盖增长很慢。
- 崩溃样本要进仓库或单独保存，修复后用它做回归。
- 在 CI 里跑短时间 fuzz，长时间 fuzz 放在独立任务。
- `cargo fuzz` 依赖 nightly 的 sanitizer 支持，CI 要装 nightly。

`cargo fuzz` 默认用 AddressSanitizer 找越界和 use-after-free。需要 UndefinedBehaviorSanitizer 时用 `--sanitizer undefined`，需要 MemorySanitizer 时用 `--sanitizer memory`，后者要求所有依赖都用相同 sanitizer 编译，配置成本更高。

## 供应链：依赖也是代码

`cargo build` 会执行依赖的 `build.rs`，过程宏会在编译期运行。一个恶意 crate 不需要出现在你的 `main.rs` 里，也能在构建时读环境变量、写文件、发网络请求。

先看依赖树：

```bash
cargo tree -d
cargo tree -i openssl
cargo tree --edges normal,build
```

`-d` 找重复版本，`-i` 反查某个 crate 被谁引入，`--edges` 区分普通依赖、构建依赖和开发依赖。重复版本不一定错，但会增加编译时间和二进制体积，也可能让安全补丁只修到其中一份。

`cargo audit` 检查 RustSec 漏洞库：

```bash
cargo install cargo-audit --locked
cargo audit
```

它读取 `Cargo.lock`，对已知漏洞、已撤回版本和未维护 crate 给出报告。`cargo audit fix` 可以尝试升级，但它会改 lockfile，执行前先确认变更范围。

`cargo deny` 把检查写成配置：

```bash
cargo install cargo-deny --locked
cargo deny init
cargo deny check advisories licenses bans sources
```

`deny.toml` 里至少配三件事：

```toml
[licenses]
allow = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC"]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
```

许可证白名单按项目法务要求调整。`sources` 拒绝未知 registry 和 git 源，防止依赖从非预期地址拉取。`bans` 可以禁止特定 crate 或多版本共存，`advisories` 控制漏洞和未维护依赖的策略。

`cargo vet` 走另一条路：它记录每个依赖的审计结论，适合需要人工审查供应链的团队。`cargo vet init` 生成配置，`cargo vet` 检查缺口，`cargo vet diff` 看版本差异。它的维护成本比 `cargo audit` 高，但能覆盖“没有已知 CVE 但没人看过源码”的依赖。

## 锁定与可复现构建

二进制项目提交 `Cargo.lock`，CI 用 `--locked`：

```bash
cargo build --release --locked
cargo test --locked
```

`--locked` 要求 lockfile 不需要更新，依赖解析结果和本地一致。`--frozen` 更严格，还会禁止访问网络。

`cargo update` 要单独提交， review 变更的 crate 和版本。不要在日常功能提交里顺手升级全部依赖，否则安全修复和功能变更混在一起，回滚很困难。

需要离线构建时用 `cargo vendor`：

```bash
cargo vendor vendor/
```

把依赖源码放进仓库或构建缓存，配置 `.cargo/config.toml` 指向 vendor 目录。它适合内网构建和审计，不适合所有项目，因为仓库体积会明显增大。

SBOM 和可审计二进制：

```bash
cargo install cargo-cyclonedx --locked
cargo cyclonedx --format json
```

`cargo auditable` 把依赖列表嵌入二进制，出事时可以用 `cargo audit bin` 检查已发布产物。SBOM 适合交给安全团队做资产盘点，不能替代漏洞扫描。

## CI 里的分工

一个可落地的流水线：

```yaml
name: security
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - run: cargo test --locked
      - run: cargo audit
      - run: cargo deny check advisories licenses bans sources

  miri:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@nightly
        with:
          components: miri
      - run: cargo miri test

  fuzz:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@nightly
      - run: cargo install cargo-fuzz --locked
      - run: cargo fuzz run parse -- -max_total_time=60
```

Miri 和 fuzz 跑 nightly，时间成本高，可以只在定时任务或发布前跑。`cargo audit` 和 `cargo deny` 应该每次 lockfile 变化都跑，成本低，能挡住已知漏洞和许可证问题。

## 检查清单

- `unsafe` 代码至少跑一次 `cargo miri test`。
- Miri 失败时先判断是代码问题还是工具不支持，不要直接删测试。
- 裸指针、`transmute`、手动生命周期延长是 Miri 的重点检查对象。
- 解析器、协议解码器、压缩器要有 fuzz 目标。
- fuzz 目标无副作用，单次执行快，崩溃样本要保留。
- CI 里短跑 fuzz，长期 fuzz 放独立任务。
- 二进制项目提交 `Cargo.lock`，CI 用 `--locked`。
- 每次依赖变更跑 `cargo audit` 和 `cargo deny`。
- 许可证白名单和来源限制写进 `deny.toml`，不要只靠人工记忆。
- 高风险项目用 `cargo vet` 或 SBOM 补人工审计和资产盘点。

Miri 检查“这段 unsafe 有没有踩内存模型”，fuzz 检查“没想到的输入会不会打崩”，供应链工具检查“装进来的代码是否可信”。三道检查覆盖三个不同的失败面，不能互相替代。

## 相关链接

- [Miri 官方仓库](https://github.com/rust-lang/miri)
