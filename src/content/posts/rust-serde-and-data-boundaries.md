---
title: "Serde 与数据边界"
date: 2027-02-10T10:00:00+08:00
description: "把 Serde 当成数据边界来用：derive、字段属性、枚举表示、反序列化校验、零拷贝借用、NDJSON 流式解析和错误定位。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "Serde", "序列化", "JSON", "数据边界", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

序列化代码常被当成“加个 derive 就完了”。真正出问题的地方在边界：外部 JSON 的字段名变了，枚举多了一个变体，数字超出范围，字符串里带转义，配置文件缺字段。

Serde 把类型和数据格式分开。类型通过 `Serialize` 和 `Deserialize` 描述结构，格式 crate 负责具体字节。边界上的校验、默认值、兼容策略，都要在类型上写清楚。

## derive 与 JSON 往返

最常见的起点：

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct User {
    id: u64,
    name: String,
    email: Option<String>,
    active: bool,
}

fn main() {
    let user = User {
        id: 1,
        name: "Ada".to_string(),
        email: None,
        active: true,
    };

    let json = serde_json::to_string(&user).unwrap();
    assert_eq!(
        json,
        r#"{"id":1,"name":"Ada","email":null,"active":true}"#
    );

    let back: User = serde_json::from_str(&json).unwrap();
    assert_eq!(back, user);
}
```

`Serialize` 负责把结构体写成 JSON 对象，`Deserialize` 负责从 JSON 读回。`Option` 默认写成 `null`，缺失字段也能读成 `None`。

`serde_json::to_string` 输出紧凑 JSON，`to_string_pretty` 带缩进。读取用 `from_str`，从字节读用 `from_slice`。错误类型 `serde_json::Error` 带行列号，后面会用到。

## 字段属性：改名、默认值、别名

外部 API 常用 camelCase，Rust 字段习惯 snake_case。逐个写 `rename` 很啰嗦，可以在容器上加 `rename_all`：

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Account {
    user_id: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    display_name: Option<String>,
    #[serde(alias = "mail")]
    email: String,
}

fn main() {
    let account: Account = serde_json::from_str(
        r#"{"userId":7,"mail":"a@b.c"}"#,
    )
    .unwrap();

    assert_eq!(account.display_name, None);
    assert_eq!(
        serde_json::to_string(&account).unwrap(),
        r#"{"userId":7,"email":"a@b.c"}"#
    );
}
```

几个属性各自管一件事：

- `rename_all = "camelCase"`：所有字段按 camelCase 读写。
- `deny_unknown_fields`：输入出现未声明字段时直接报错，适合严格 API。
- `default`：字段缺失时用 `Default::default()`，`Option` 字段本身缺失也会得到 `None`。
- `skip_serializing_if = "Option::is_none"`：值为 `None` 时不输出该字段。
- `alias = "mail"`：读取时接受旧字段名，写出时仍用新名字。

`deny_unknown_fields` 和 `flatten` 不能一起用。Serde 不支持这个组合，`flatten` 会把剩余字段收集进 map，未知字段检查也就失去意义。需要严格校验时，不要同时用 `flatten`。

## TOML 配置

同一个类型可以换格式。配置文件常用 TOML：

```rust
use serde::Deserialize;

#[derive(Debug, Deserialize, PartialEq)]
struct Config {
    name: String,
    port: u16,
    #[serde(default)]
    features: Vec<String>,
}

fn main() {
    let config: Config = toml::from_str(
        r#"
name = "api"
port = 8080
"#,
    )
    .unwrap();

    assert_eq!(config.name, "api");
    assert_eq!(config.features, Vec::<String>::new());
}
```

`features` 缺失时得到空 `Vec`。`port` 写成 `70000` 会超出 `u16` 范围，反序列化直接失败，不会截断。

`serde_json` 和 `toml` 都实现同一组 Serde trait，类型定义可以复用。需要 YAML、MessagePack、CBOR 时，换格式 crate 即可，结构体不用改。

## 枚举的四种表示

Serde 默认使用 externally tagged，枚举变体名作为外层 key：

```json
{"Circle": {"radius": 1.5}}
```

内部标签更贴近常见 API：

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Shape {
    Circle { radius: f64 },
    Rectangle { width: f64, height: f64 },
}

fn main() {
    let shape = Shape::Circle { radius: 1.5 };
    let json = serde_json::to_string(&shape).unwrap();

    assert_eq!(json, r#"{"type":"circle","radius":1.5}"#);
    assert_eq!(serde_json::from_str::<Shape>(&json).unwrap(), shape);
}
```

四种表示的区别：

| 表示 | 写法 | 适用场景 |
| --- | --- | --- |
| externally tagged | `{"Circle":{"radius":1.5}}` | 默认，结构清晰 |
| internally tagged | `{"type":"circle","radius":1.5}` | 事件、消息、API 多态 |
| adjacently tagged | `{"type":"circle","data":{"radius":1.5}}` | 标签和内容要分开 |
| untagged | `{"radius":1.5}` | 只看结构匹配，容易歧义 |

内部标签要求变体是结构体或 map，不能是 tuple 变体或 newtype 包着非 map 类型。无标签枚举按声明顺序尝试，字段重叠时容易匹配到错误变体。

## 反序列化时校验

`derive` 只检查结构，不检查业务规则。邮箱、手机号、范围限制这类约束要放在 `TryFrom` 里：

```rust
use serde::{Deserialize, Serialize};
use std::convert::TryFrom;

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "String")]
struct Email(String);

impl TryFrom<String> for Email {
    type Error = String;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        if value.contains('@') {
            Ok(Self(value))
        } else {
            Err("missing @".to_string())
        }
    }
}

#[derive(Debug, Deserialize)]
struct Signup {
    email: Email,
}

fn main() {
    let ok: Signup = serde_json::from_str(r#"{"email":"a@b.c"}"#).unwrap();
    assert_eq!(ok.email.0, "a@b.c");

    let err = serde_json::from_str::<Signup>(r#"{"email":"nope"}"#).unwrap_err();
    assert!(err.to_string().contains("missing @"), "{err}");
}
```

`#[serde(try_from = "String")]` 让反序列化先读成 `String`，再调用 `TryFrom<String>`。校验失败时，Serde 把错误包装成反序列化错误，调用方拿到的仍是 `serde_json::Error`。

这个模式适合 newtype。类型一旦构造出来就保证合法，后续函数不用重复检查。`Serialize` 仍按 newtype 的内部值写出，不需要额外实现。

## 零拷贝借用

JSON 里的字符串默认会被复制进 `String`。如果解析后马上使用、不需要持有，可以借用输入：

```rust
use serde::Deserialize;

#[derive(Debug, Deserialize, PartialEq)]
struct Message<'a> {
    #[serde(borrow)]
    text: &'a str,
    id: u64,
}

fn main() {
    let input = String::from(r#"{"id":1,"text":"hello"}"#);
    let message: Message<'_> = serde_json::from_str(&input).unwrap();

    assert_eq!(message.text, "hello");
    assert_eq!(message.id, 1);
}
```

`&'a str` 直接指向输入缓冲区，不分配新字符串。代价是 `Message` 的生命周期不能超过 `input`，并且输入里不能有需要反转义的字符。

带转义的字符串没法借用：

```rust
let input = String::from(r#"{"id":1,"text":"a\nb"}"#);
let message: Message<'_> = serde_json::from_str(&input).unwrap();
```

`\n` 需要解码成换行符，无法直接指向原缓冲区，Serde 会报 “invalid type: string, expected a borrowed string”。需要兼容转义时，把字段改成 `Cow<'a, str>`，或者直接使用 `String`。

`#[serde(borrow)]` 也可以标在 `Cow<'a, str>` 上。没有转义时借用，有转义时分配。

## NDJSON：一行一个对象

日志和批量导入常用 NDJSON。把整个文件读成一个 `Vec` 会占内存，`StreamDeserializer` 可以逐个解析：

```rust
use serde::Deserialize;

#[derive(Debug, Deserialize, PartialEq)]
struct Event {
    id: u64,
}

fn main() {
    let data = "{\"id\":1}\n{\"id\":2}\n";
    let stream = serde_json::Deserializer::from_str(data).into_iter::<Event>();

    let events: Vec<Event> = stream.map(|item| item.unwrap()).collect();
    assert_eq!(events, vec![Event { id: 1 }, Event { id: 2 }]);
}
```

`StreamDeserializer` 按空白分隔连续 JSON 值，不要求严格的换行。每个 `item` 是 `Result<Event, Error>`，某一行坏掉时可以记录行号后继续，也可以直接终止。

处理大文件时，把 `from_str` 换成 `from_reader`，配合 `BufReader` 逐段读取。`into_iter` 仍然是惰性的，内存里只保留当前对象。

## 错误定位

`serde_json::Error` 带 `line()` 和 `column()`：

```rust
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct Event {
    id: u64,
}

fn main() {
    let err = serde_json::from_str::<Event>("{\n  \"id\": \"x\"\n}").unwrap_err();
    assert_eq!(err.line(), 2);
    assert!(err.column() > 1);
}
```

错误信息包含期望类型和实际类型。对外返回错误时，把行列号和原始片段带上，比只返回 “invalid JSON” 更容易排查。

`serde_path_to_error` 可以进一步给出字段路径，比如 `items[3].price`。它适合嵌套很深的配置或 API 请求，标准库的 `Error` 只给最内层的位置。

## schema 演进

数据边界一旦发布，字段就会开始变化。几条实用规则：

- 新增字段用 `Option<T>` 或 `#[serde(default)]`，老数据仍能读。
- 重命名字段用 `alias` 保留旧名，等调用方迁移完再删。
- 删除字段前先确认没有旧客户端；严格 API 可以保留 `deny_unknown_fields` 让旧字段尽早暴露。
- 枚举新增变体时，客户端要能处理未知变体；内部标签可以加一个 `Unknown` 兜底，或者把枚举放在 `#[serde(other)]` 的 catch-all 变体里。
- 版本号放在顶层字段，比靠字段是否存在推断版本可靠。
- 金额、时间、ID 这类值在边界上明确单位、时区和精度，不要依赖字段名暗示。

`#[serde(other)]` 只能用于内部标签或相邻标签的 unit 变体，用来接住不认识的标签：

```rust
#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Event {
    Created { id: u64 },
    #[serde(other)]
    Unknown,
}
```

这样服务端新增 `deleted` 事件时，老客户端不会直接反序列化失败。

## 检查清单

- 外部字段名和 Rust 字段名不一致时，用 `rename_all` 统一处理，零星差异用 `rename`。
- 严格 API 加 `deny_unknown_fields`；需要 `flatten` 时不要同时开。
- 新增可选字段用 `Option` 或 `default`，保证老数据能读。
- 业务校验放在 `TryFrom` 或自定义 `deserialize_with` 里，不要留给调用方。
- 枚举多态优先用内部标签；tuple 变体不适合内部标签。
- 需要零拷贝时用 `&str` 或 `Cow`，并接受“带转义就不能借用”的限制。
- 大文件用 `StreamDeserializer` 或 `from_reader`，不要一次性读成 `String`。
- 错误返回带上 `line()`、`column()`，嵌套结构再加字段路径。
- 枚举留 `#[serde(other)]` 兜底，避免新增变体打挂老客户端。

Serde 的边界设计，最后都落在类型上：哪些字段可缺失，哪些值必须校验，哪些字符串可以借用，哪些变体是未知的。把这些写进类型，反序列化才会在错误发生的地方失败。

## 相关链接

- [Serde 官方文档](https://serde.rs/)
