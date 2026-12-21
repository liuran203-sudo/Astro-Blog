# 自托管 Meting 接口（网易云）

替代博客原先依赖的第三方 `api.qijieya.cn`，避免公共接口失效导致音乐页与音乐胶囊无法播放。

## 支持的请求

`GET /?server=netease&type=<playlist|song|url|lrc>&id=<数字 ID>`

- `playlist`：歌单列表（`name / artist / url / pic / lrc`），`pic` 直接返回网易封面地址，`url`、`lrc` 指回本 Worker 域名。
- `song`：单曲，返回结构同上。
- `url`：302 跳转到网易官方外链播放地址。
- `lrc`：返回歌词文本。

## 部署

```sh
cd meting-worker
npm install
npx wrangler login
npm run deploy
```

部署完成后记下输出的 `https://liuranblog-meting.<子域>.workers.dev`，修改博客根目录 `site.config.ts`：

```ts
meting_api:
  'https://liuranblog-meting.<子域>.workers.dev/?server=:server&type=:type&id=:id',
```

> 说明：网易云 VIP / 版权受限歌曲的外链播放地址可能为空，属于网易接口限制；歌单列表与歌词不受影响。
