---
title: "Rust 实战：文件处理与命令行工具"
date: 2027-01-05T10:00:00+08:00
description: "用一个零依赖的任务清单 CLI 串起参数解析、文件读写、错误处理、模式匹配和测试，给 Rust 初步系列收尾。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "命令行工具", "文件处理", "Cargo"]
series: ["Rust语言初步"]
reprint: false
---

前面几篇分别讲了类型、所有权、错误处理、Cargo 和测试。这一篇把它们放进一个能运行的小项目：一个零依赖的任务清单命令行工具，用 `tasks.tsv` 保存任务。

工具支持四个命令：添加任务、列出任务、标记完成、删除任务。代码不长，文件读写、参数解析、错误处理和测试都能落地。

## 项目骨架

```bash
cargo new task_cli
cd task_cli
```

`cargo new` 生成 `Cargo.toml` 和 `src/main.rs`。这个项目不需要第三方依赖，所有功能都用标准库完成。下面按顺序给出代码，最终都放进 `src/main.rs`；项目变大后再拆成 `lib.rs` 和多个模块。

项目本身只有两个文件，第一次运行后会多出一个 `tasks.tsv`：

```text
task_cli/
├── Cargo.toml
├── src/
│   └── main.rs
└── tasks.tsv
```

`tasks.tsv` 在第一次运行后生成，放在项目根目录。文件用制表符分隔，一行一个任务：

| 第一列 | 第二列 |
| --- | --- |
| `todo` 或 `done` | 任务文本 |

## 任务模型

任务只有两个字段：是否完成、文本内容。

```rust
#[derive(Debug, Clone, PartialEq)]
struct Task {
    done: bool,
    text: String,
}

impl Task {
    fn parse(line: &str) -> Option<Self> {
        let (state, text) = line.split_once('\t')?;

        if text.is_empty() {
            return None;
        }

        let done = match state {
            "done" => true,
            "todo" => false,
            _ => return None,
        };

        Some(Self {
            done,
            text: text.to_string(),
        })
    }

    fn render(&self) -> String {
        let state = if self.done { "done" } else { "todo" };
        format!("{state}\t{}", self.text)
    }
}
```

`parse` 把一行文本转成 `Task`，`render` 把 `Task` 写回一行。两个方法放在一起，文件格式的变化就集中在一个地方。

`split_once('\t')` 按第一个制表符切分。状态只接受 `todo` 和 `done`，其他值返回 `None`。任务文本为空也视为损坏行，读取时能及时发现格式问题。

## 错误类型

文件可能不存在、权限不足、内容损坏，命令行参数也可能写错。用一个枚举收拢这些失败：

```rust
use std::error::Error;
use std::fmt;
use std::io;

#[derive(Debug)]
enum AppError {
    Io(io::Error),
    Usage(String),
    CorruptLine(usize),
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AppError::Io(error) => write!(f, "文件操作失败：{error}"),
            AppError::Usage(message) => write!(f, "{message}"),
            AppError::CorruptLine(line) => write!(f, "第 {line} 行格式损坏"),
        }
    }
}

impl Error for AppError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            AppError::Io(error) => Some(error),
            _ => None,
        }
    }
}

impl From<io::Error> for AppError {
    fn from(error: io::Error) -> Self {
        AppError::Io(error)
    }
}
```

`Io` 保存底层文件错误，`Usage` 保存参数提示，`CorruptLine` 记录出错行号。`From<io::Error>` 让 `?` 能把文件错误自动转成 `AppError`。

## 读取和保存

```rust
use std::fs;
use std::path::Path;

fn load(path: &Path) -> Result<Vec<Task>, AppError> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Vec::new());
        }
        Err(error) => return Err(AppError::Io(error)),
    };

    let mut tasks = Vec::new();

    for (index, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }

        let task = Task::parse(line)
            .ok_or(AppError::CorruptLine(index + 1))?;

        tasks.push(task);
    }

    Ok(tasks)
}

fn save(path: &Path, tasks: &[Task]) -> Result<(), AppError> {
    let mut data = tasks
        .iter()
        .map(Task::render)
        .collect::<Vec<_>>()
        .join("\n");

    if !data.is_empty() {
        data.push('\n');
    }

    fs::write(path, data)?;
    Ok(())
}
```

`load` 在文件不存在时返回空列表，第一次运行不需要手动创建文件。其他读取错误继续向上返回。`lines()` 按行遍历，空行跳过，格式错误带上行号。

`save` 把全部任务拼成文本，末尾补一个换行，再写回文件。直接覆盖写入适合小工具；正式项目可以写临时文件再重命名，降低写入中途崩溃导致文件损坏的风险。

## 解析参数

`std::env::args()` 的第一个元素是程序名，用 `skip(1)` 去掉。剩下的参数按位置解析：

```rust
use std::env;

fn parse_index(value: &str, len: usize) -> Result<usize, AppError> {
    let number: usize = value
        .parse()
        .map_err(|_| AppError::Usage(format!("索引必须是数字：{value}")))?;

    if number == 0 || number > len {
        return Err(AppError::Usage(format!(
            "索引超出范围：{number}"
        )));
    }

    Ok(number - 1)
}
```

用户看到的是从 1 开始的序号，内部向量从 0 开始，所以返回 `number - 1`。`0` 和超过任务总数的值都直接报错。

参数解析没有引入 clap。四个命令用 `match` 足够，等命令变多、需要短选项和帮助页时再换 clap。

## 主流程

```rust
fn run() -> Result<(), AppError> {
    let args: Vec<String> = env::args().skip(1).collect();

    if args.is_empty() {
        print_help();
        return Ok(());
    }

    let path = Path::new("tasks.tsv");
    let mut tasks = load(path)?;

    match args.as_slice() {
        [command, rest @ ..] if command.as_str() == "add" => {
            let text = rest.join(" ");

            if text.trim().is_empty() {
                return Err(AppError::Usage(String::from(
                    "用法：cargo run -- add <任务>",
                )));
            }

            tasks.push(Task {
                done: false,
                text: text.trim().to_string(),
            });

            save(path, &tasks)?;
            println!("已添加 #{}", tasks.len());
            Ok(())
        }
        [command] if command.as_str() == "list" => {
            if tasks.is_empty() {
                println!("还没有任务");
            } else {
                for (index, task) in tasks.iter().enumerate() {
                    let mark = if task.done { "x" } else { " " };
                    println!("{:>2}. [{}] {}", index + 1, mark, task.text);
                }
            }
            Ok(())
        }
        [command, index] if command.as_str() == "done" => {
            let index = parse_index(index, tasks.len())?;
            tasks[index].done = true;
            save(path, &tasks)?;
            println!("已完成 #{}：{}", index + 1, tasks[index].text);
            Ok(())
        }
        [command, index] if command.as_str() == "remove" => {
            let index = parse_index(index, tasks.len())?;
            let task = tasks.remove(index);
            save(path, &tasks)?;
            println!("已删除 #{}：{}", index + 1, task.text);
            Ok(())
        }
        _ => Err(AppError::Usage(String::from(
            "未知命令，运行 cargo run 查看用法",
        ))),
    }
}

fn print_help() {
    println!("用法：");
    println!("  cargo run -- add <任务>");
    println!("  cargo run -- list");
    println!("  cargo run -- done <序号>");
    println!("  cargo run -- remove <序号>");
}

fn main() {
    if let Err(error) = run() {
        eprintln!("错误：{error}");
        std::process::exit(1);
    }
}
```

`args.as_slice()` 让匹配按切片进行。`add` 允许任务文本分成多个参数，`rest.join(" ")` 再把它们拼回来。

`run` 返回 `Result`，`main` 负责打印错误并设置退出码。命令成功返回 0，失败返回非零，脚本和终端都能判断执行结果。

## 跑起来

```bash
cargo run -- add "写第十篇"
cargo run -- add "跑一遍测试"
cargo run -- list
cargo run -- done 1
cargo run -- remove 2
```

输出大致如下：

```text
已添加 #1
已添加 #2
 1. [ ] 写第十篇
 2. [ ] 跑一遍测试
已完成 #1：写第十篇
已删除 #2：跑一遍测试
```

`cargo run --` 里的 `--` 用来分隔 Cargo 参数和程序参数。任务文本带空格时用引号包住；不加引号也能工作，参数会被拼回一句话。

`tasks.tsv` 在项目根目录生成。用 `cargo run` 从项目根目录运行时，路径就是当前目录；换到其他目录运行二进制，文件也会跟着换位置。

## 给解析器加测试

文件读写和命令行入口放在外层，`Task::parse` 与 `Task::render` 是纯逻辑，适合直接写单元测试：

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_todo_task() {
        let task = Task::parse("todo\t写测试").unwrap();
        assert_eq!(task.text, "写测试");
        assert!(!task.done);
    }

    #[test]
    fn renders_done_task() {
        let task = Task {
            done: true,
            text: String::from("发布"),
        };

        assert_eq!(task.render(), "done\t发布");
    }

    #[test]
    fn rejects_unknown_state() {
        assert!(Task::parse("doing\t任务").is_none());
    }

    #[test]
    fn parses_one_based_index() {
        assert_eq!(parse_index("1", 3).unwrap(), 0);
        assert!(parse_index("0", 3).is_err());
        assert!(parse_index("4", 3).is_err());
    }
}
```

这些测试不碰文件系统，运行快，失败时也容易定位。`load`、`save` 和 `run` 可以用临时目录做集成测试，测试之间使用不同路径，避免并行执行时互相覆盖。

```bash
cargo test
cargo test parses
```

## 文件处理的边界

- `read_to_string` 要求文件是 UTF-8。处理二进制文件时改用 `fs::read` 和字节切片。
- 文件不存在返回空列表，其他读取错误继续上报。不要把所有 `io::Error` 都当成“没有任务”。
- 任务文本里出现制表符会让文件多出列，其他工具解析时容易错位；当前解析器只按第一个制表符切分。
- 直接覆盖写入简单，写入过程中崩溃可能留下半个文件。需要更强保障时写临时文件，再用 `fs::rename` 替换。
- 任务序号基于当前列表。删除一项后，后面的序号会前移，脚本调用时要注意。
- 当前目录不一定是家目录。需要固定位置时，用 `HOME`（Unix）或 `USERPROFILE`（Windows），或者平台目录 API 拼路径。
- 命令行工具的错误写到 `stderr`，正常结果写到 `stdout`，管道和脚本才好处理。

## 下一步

这个工具还可以继续扩展：

| 方向 | 需要引入的内容 |
| --- | --- |
| 更完整的参数解析 | `clap` 的 derive API |
| JSON 或 TOML 存储 | `serde`、`serde_json`、`toml` |
| 截止日期和优先级 | 新的枚举字段、排序 |
| 原子写入 | 临时文件 + `rename` |
| 集成测试 | 临时目录、进程调用、输出断言 |

添加依赖前先想清楚需求。四个命令用标准库能维护，引入 clap 和 serde 会增加编译时间和依赖面。命令数量、配置格式和平台兼容性真正变复杂时再迁移。

## 收尾

这个项目把前面几篇的内容放在一起：结构体和枚举表达数据，`Result` 和自定义错误处理失败，`match` 解析命令，`fs` 读写文件，测试固定解析行为。

写 CLI 时，把纯逻辑和 I/O 分开，参数解析只做一次，文件读写集中在 `load` 和 `save`。错误信息写清楚是用法问题、文件问题还是数据问题，使用者才能自己解决。代码能跑之后，再补测试和边界检查，工具才算真正可用。

## 相关链接

- [Rust 官方文档：I/O 项目](https://doc.rust-lang.org/book/ch12-00-an-io-project.html)
