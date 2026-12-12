---
title: "Axum 与 SQLx"
date: 2027-02-19T10:00:00+08:00
description: "用 Axum 0.8 和 SQLx 0.8 搭一个可运行的 HTTP 服务：路由、状态、提取器、查询、事务、错误映射、中间件和优雅关闭。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Rust", "编程语言", "Axum", "SQLx", "Web", "数据库", "进阶"]
series: ["Rust语言进阶"]
reprint: false
---

前面几篇都在语言和运行时内部。这一篇把代码放到服务边界：HTTP 请求进来，经过路由和提取器，落到 PostgreSQL，再把结果变成 JSON。

Axum 负责 HTTP 层，SQLx 负责数据库层。两者都建立在 Tokio 上，但职责分得很清：Axum 不管理连接池，SQLx 不关心请求。

## 项目骨架

`Cargo.toml`：

```toml
[package]
name = "axum-sqlx-demo"
version = "0.1.0"
edition = "2024"

[dependencies]
axum = "0.8"
tokio = { version = "1", features = ["full"] }
sqlx = { version = "0.8", features = ["runtime-tokio", "postgres", "macros", "migrate"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
thiserror = "2"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
tower-http = { version = "0.6", features = ["trace", "timeout"] }
tower = { version = "0.5", features = ["util"] }
```

Axum 0.8 的路径参数用花括号：`/users/{id}`。0.7 及以前的 `/users/:id` 会在构建 Router 时 panic，迁移时先全局替换路径写法。

`src/main.rs` 先放最小骨架：

```rust
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::{postgres::PgPoolOptions, FromRow, PgPool};
use std::time::Duration;
use tower_http::{timeout::TimeoutLayer, trace::TraceLayer};

#[derive(Clone)]
struct AppState {
    pool: PgPool,
}

#[derive(Debug, Serialize, FromRow)]
struct User {
    id: i64,
    name: String,
    email: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL")?;
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(3))
        .connect(&database_url)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;

    let app = Router::new()
        .route("/health", get(health))
        .route("/users/{id}", get(get_user))
        .route("/users", get(list_users).post(create_user))
        .with_state(AppState { pool })
        .layer(TraceLayer::new_for_http())
        .layer(TimeoutLayer::new(Duration::from_secs(10)));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    Ok(())
}

async fn shutdown_signal() {
    tokio::signal::ctrl_c()
        .await
        .expect("failed to install Ctrl+C handler");
}

async fn health() -> StatusCode {
    StatusCode::OK
}
```

`AppState` 只放连接池。`PgPool` 内部是 `Arc`，克隆成本很低，`with_state` 会为每个请求克隆一次状态。

`max_connections` 按数据库上限和实例数分配。十个连接乘以十个副本就是一百个连接，超过 PostgreSQL 的 `max_connections` 会直接拒绝。`acquire_timeout` 防止请求无限等待连接。

## 迁移与表结构

`migrations/0001_users.sql`：

```sql
CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE
);
```

`sqlx::migrate!("./migrations")` 在编译期把迁移文件嵌进二进制，启动时按版本号执行。迁移文件一旦发布就不要改内容，新增变更用新的编号文件。

生产环境通常把迁移放在部署步骤里单独执行，应用只负责连接。启动时自动迁移适合单实例或开发环境；多副本同时启动时，需要迁移锁或独立的 migration job。

## Router、State 与提取器

路由把路径和方法映射到 handler：

```rust
let app = Router::new()
    .route("/health", get(health))
    .route("/users/{id}", get(get_user))
    .route("/users", get(list_users).post(create_user))
    .with_state(AppState { pool });
```

handler 的参数都是提取器。Axum 按参数顺序执行它们，规则是：

- `State`、`Path`、`Query`、`HeaderMap` 这类 `FromRequestParts` 可以放在前面。
- `Json`、`String`、`Bytes` 这类消耗请求体的 `FromRequest` 必须放在最后，而且只能有一个。
- 提取器失败会直接返回响应，handler 不会执行。

`State` 取出共享状态：

```rust
async fn get_user(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Json<User>, AppError> {
    let user = sqlx::query_as::<_, User>(
        "SELECT id, name, email FROM users WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await?;

    user.map(Json).ok_or(AppError::NotFound)
}
```

`query_as::<_, User>` 用 `FromRow` 把列映射到结构体。`fetch_optional` 在没找到时返回 `None`，比 `fetch_one` 更适合“可能不存在”的查询。

`Json` 放在最后：

```rust
#[derive(Debug, Deserialize)]
struct CreateUser {
    name: String,
    email: String,
}

async fn create_user(
    State(state): State<AppState>,
    Json(payload): Json<CreateUser>,
) -> Result<(StatusCode, Json<User>), AppError> {
    if payload.name.trim().is_empty() {
        return Err(AppError::BadRequest("name is required"));
    }

    let user = sqlx::query_as::<_, User>(
        "INSERT INTO users (name, email) VALUES ($1, $2) \
         RETURNING id, name, email",
    )
    .bind(payload.name.trim())
    .bind(payload.email.trim())
    .fetch_one(&state.pool)
    .await?;

    Ok((StatusCode::CREATED, Json(user)))
}
```

`RETURNING` 让插入和读取一次完成，避免再查一遍。`bind` 按位置对应 `$1`、`$2`，不要用字符串拼接 SQL。

## 查询与分页

列表接口用 `Query` 解析查询参数：

```rust
#[derive(Debug, Deserialize)]
struct PageQuery {
    limit: Option<i64>,
    offset: Option<i64>,
}

async fn list_users(
    State(state): State<AppState>,
    Query(query): Query<PageQuery>,
) -> Result<Json<Vec<User>>, AppError> {
    let limit = query.limit.unwrap_or(20).clamp(1, 100);
    let offset = query.offset.unwrap_or(0).clamp(0, 1_000_000);

    let users = sqlx::query_as::<_, User>(
        "SELECT id, name, email FROM users ORDER BY id LIMIT $1 OFFSET $2",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(users))
}
```

`LIMIT` 和 `OFFSET` 在数据量大时越翻越慢，因为数据库仍然要扫描前面的行。需要稳定分页时用 keyset：

```sql
SELECT id, name, email
FROM users
WHERE id > $1
ORDER BY id
LIMIT $2;
```

客户端把上一页最后一个 `id` 传回来。它不依赖偏移量，翻到深处也不会变慢，但只能按有序键翻页。

## 事务：要么全成功，要么全失败

转账这类操作必须放在事务里：

```rust
async fn transfer(
    state: &AppState,
    from: i64,
    to: i64,
    amount: i64,
) -> Result<(), sqlx::Error> {
    let mut tx = state.pool.begin().await?;

    let result = sqlx::query(
        "UPDATE accounts SET balance = balance - $1 \
         WHERE id = $2 AND balance >= $1",
    )
    .bind(amount)
    .bind(from)
    .execute(&mut *tx)
    .await?;

    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }

    sqlx::query("UPDATE accounts SET balance = balance + $1 WHERE id = $2")
        .bind(amount)
        .bind(to)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(())
}
```

`&mut *tx` 把事务引用借给 SQLx 的 executor。任何一步返回错误，`tx` 在 drop 时回滚，不会留下半完成的更新。

`rows_affected() == 0` 表示余额不足或账户不存在。继续执行会创建负余额，所以在第一条更新后就检查。

高并发转账还需要锁顺序或 `SELECT ... FOR UPDATE`，避免两个事务互相等待。数据库层的事务只保证 ACID，不保证业务上的顺序和幂等。

## 错误映射

handler 返回 `Result<T, AppError>`，`AppError` 实现 `IntoResponse`：

```rust
use axum::response::{IntoResponse, Response};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("not found")]
    NotFound,
    #[error("bad request: {0}")]
    BadRequest(&'static str),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            AppError::NotFound => (StatusCode::NOT_FOUND, "not found".to_string()),
            AppError::BadRequest(message) => (StatusCode::BAD_REQUEST, message.to_string()),
            AppError::Database(error) => {
                tracing::error!(error = %error, "database error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal server error".to_string(),
                )
            }
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}
```

数据库错误只写日志，不返回给客户端。客户端拿到的是统一错误结构，不会看到表名、SQL 或连接信息。

`#[from] sqlx::Error` 让 handler 里的 `?` 自动转换。需要区分唯一键冲突、外键错误时，再匹配 `sqlx::Error::Database` 里的 `code()`，不要把所有数据库错误都当成 500。

## 中间件与优雅关闭

`TraceLayer` 记录请求方法、路径、状态码和耗时；`TimeoutLayer` 限制整个请求的处理时间：

```rust
let app = Router::new()
    .route("/health", get(health))
    .with_state(state)
    .layer(TraceLayer::new_for_http())
    .layer(TimeoutLayer::new(Duration::from_secs(10)));
```

层顺序会影响行为。需要“超时也进入访问日志”时，把 `TraceLayer` 放在外层；需要“超时后不再执行下游”时，`TimeoutLayer` 放在内层。用 `ServiceBuilder` 可以把顺序写得明确：

```rust
use tower::ServiceBuilder;

let middleware = ServiceBuilder::new()
    .layer(TraceLayer::new_for_http())
    .layer(TimeoutLayer::new(Duration::from_secs(10)));
```

CORS 只在浏览器跨域时需要。开发环境可以用 `CorsLayer::permissive()`，生产环境要写明确的 origin、方法和 header，不要直接放开所有来源。

优雅关闭让已经建立的连接处理完再退出：

```rust
axum::serve(listener, app)
    .with_graceful_shutdown(shutdown_signal())
    .await?;
```

`shutdown_signal` 只监听 Ctrl+C 时，容器里的 `SIGTERM` 不会触发。生产环境要同时处理 `SIGTERM`，并在关闭前给负载均衡器留出摘流时间。上面的最小例子只保留 Ctrl+C，部署到容器时要把两个信号都接上。

## 测试

Axum 的 `Router` 实现了 `tower::Service`，可以用 `oneshot` 直接打请求，不用真的监听端口：

```rust
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

#[tokio::test]
async fn health_returns_ok() {
    let app = Router::new().route("/health", get(health));

    let response = app
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
}
```

数据库测试用 `#[sqlx::test]`，它会为每个测试创建独立数据库并执行迁移。需要固定数据时，在测试里插入，不要依赖开发库的当前状态。

## 上线前检查

- 路由路径用 Axum 0.8 的 `{id}` 写法，不保留 `:id`。
- 连接池上限按数据库容量和副本数计算，设置 `acquire_timeout`。
- 迁移在部署步骤执行，多副本启动时加锁或使用独立 job。
- 查询全部使用 `bind`，不拼接用户输入。
- 列表接口限制 `limit`，深分页改 keyset。
- 写操作需要原子性时使用事务，检查 `rows_affected`。
- 数据库错误只记日志，响应返回统一错误结构。
- 中间件顺序明确，CORS 不放开通配。
- 同时处理 `SIGTERM` 和 Ctrl+C，给在途请求留出时间。
- 测试覆盖健康检查、404、参数错误、数据库失败路径。

Axum 和 SQLx 的组合把 HTTP 与数据库分开：路由和提取器负责请求形状，SQLx 负责查询和事务。边界清楚之后，错误处理、连接池和分页才有地方落。

## 相关链接

- [Axum 官方文档](https://docs.rs/axum/latest/axum/)
