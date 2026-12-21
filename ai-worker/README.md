# 站内 AI 问答 Worker（Workers AI）

基于 Cloudflare Workers AI 的博客问答后端：从博客构建产物 `/ai-index.json` 读取已发布文章，按关键词挑出最相关的几篇交给 Workers AI，回答时附带原文链接。

它不依赖任何密钥（使用 Workers AI 绑定），也不使用 Vectorize：小体量博客（几十到几百篇）用关键词检索已经够用，部署成本最低。

## 接口

`POST /ask`

```json
{
  "question": "有哪些关于 Minecraft 的文章？",
  "history": [{ "role": "user", "content": "..." }, { "role": "assistant", "content": "..." }],
  "stream": true
}
```

- `stream: true`：返回 SSE，事件依次为
  - `sources`：`[{ "title": "…", "url": "…" }]`
  - `delta`：`{ "text": "增量文本" }`（多次）
  - `done`：`{ "ok": true }`
  - `error`：`{ "message": "…" }`（生成中断时）
- 省略 `stream` 或 `stream: false`：返回 JSON `{ "answer": "…", "sources": [...] }`，方便 curl 调试。
- 没有检索到相关文章、或只是打招呼时，会直接返回固定回复，不消耗 Workers AI 额度。

`GET /` 或 `GET /health`：返回服务状态（`hasAI` 表示 AI 绑定是否生效）。

## 部署

```sh
cd ai-worker
npm install
npx wrangler login
npx wrangler deploy
```

> 需要 Cloudflare 账号已开通 Workers AI，且当前账号有 Workers AI 免费额度。部署时 Wrangler 会自动创建 `[ai]` 绑定。

部署完成后会得到 `https://liuranblog-ai.<子域>.workers.dev`。修改博客根目录 `site.config.ts`：

```ts
ai: {
  enable: true,
  endpoint: 'https://liuranblog-ai.<子域>.workers.dev', // 末尾不要带 /ask
  maxHistory: 6,
},
```

然后重新构建部署博客（`corepack pnpm build` + 部署 `dist/`）。前端检测到 `enable: true` 且 `endpoint` 是 http(s) 地址后，会在右下角显示「问博客」悬浮按钮和对话面板；按钮文案、欢迎语、推荐问题、提示语都在 `site.config.ts` 的 `ai` 配置里覆盖（默认值见 `src/config/defaults.json`）。

如果博客域名不是 `https://astro.liuranblog.top`，同步修改 `wrangler.toml` 里的 `SITE_URL` 与 `ALLOWED_ORIGINS`（支持逗号分隔多个域名；`SITE_URL` 的同源地址会自动放行）。

### 本地调试

```sh
npx wrangler dev    # 模拟 Workers AI 与索引请求
npm test            # 无需联网的单元测试（mock AI 与索引）
```

用 curl 验证（非流式）：

```sh
curl -s -X POST "https://liuranblog-ai.<子域>.workers.dev/ask" \
  -H "Content-Type: application/json" \
  -d '{"question":"有哪些关于 Minecraft 的文章？","stream":false}'
```

## 调优

- `MODEL`：默认 `@cf/meta/llama-3.1-8b-instruct`（便宜、快）。账号支持的话可换成更强的模型，如 `@cf/meta/llama-3.3-70b-instruct-fp8-fast`；不同模型计费不同，以 Cloudflare 控制台为准。
- `TOP_K`：每次送进模型的文章数（默认 4，最多 8）。
- `MAX_TOKENS`：回答长度上限（默认 700）。
- `SITE_URL` / `INDEX_PATH`：索引地址；索引由博客的 `src/pages/ai-index.json.ts` 在构建时生成，更新文章后需重新部署博客并等待 Worker 缓存过期（模块缓存最长 5 分钟，`cf` 缓存 300 秒）。
- `RATE_LIMIT` / `RATE_WINDOW_MS`：单 IP 内存限流（默认每分钟 20 次）。多 isolate 下不严格，若公开运营建议在 Cloudflare 控制台再加一层 Rate limiting 规则。

## 说明

- 对话记录只保存在当前浏览器页面的内存里，刷新或切换页面即清空；Worker 不保存任何用户问题。
- 参考文章来自博客自身内容，Worker 仅把文章片段拼进系统提示并要求模型附带 `[n]` 引用，降低幻觉；但小模型仍可能答非所问，回答仅供参考。
- 若索引加载失败（博客尚未部署 `/ai-index.json` 或域名错误），接口会返回 502 并提示“站内索引加载失败”。
