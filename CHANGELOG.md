# Changelog

## 0.4.0 — 2026-12-29

### Added

- **外部浏览器登录**：`magpie plugin login teleagent` 的选项 1 改为 OAuth `method:"code"` 流程，
  宿主展示登录 URL，用户在客户端浏览器完成天翼账号登录后把 Cookie 粘回终端。
  不再依赖本机 Chromium / CDP，magpie 跑在容器 / 远程环境里也能登录。
- `lib/cookie.mjs`：解析整行 Cookie（`name=value; ...`）、单个 `operationToken` 值、
  Cookie 扩展导出的 JSON 数组 / 对象；同时得出聊天 token 与门户 jar。
- 数据目录回退：`~/.local/share/magpie-teleagent-login` 不可写时，依次尝试
  `<XDG_CONFIG_HOME>/magpie/teleagent-login` 与 `<cwd>/.magpie-teleagent-login`。

### Changed

- `keyOf()` 同时识别旧的 `{ key }` 与 oauth 账号的 `metadata.scope`；
- `successOf()` / `auth.refresh()` 返回 oauth 可保存的形状（`access` / `refresh` / `expires` / `metadata`）。

### Tests

- 新增 `test/cookie.test.mjs`（11 例）；更新 `test/plugin.test.mjs` 的登录方式断言并补外部登录用例。
- 全量 93 个用例通过（`bun test test/`）。

### Verified

- 用真实 `cookie.txt` 经 `magpie plugin login teleagent` 登录成功；`magpie quota` 读出积分；
  `magpie provider test teleagent` 走真实宿主 + loader 签发请求成功（`chat-pro`）。

## 0.3.0 — 2026-12-25

独立维护版，fork 自 [goodtome/magpie-teleagent-login](https://github.com/goodtome/magpie-teleagent-login) 0.2.1（提交 `e5c137e`）。

### Added

- 4 个「尝鲜」模型：`deepseek-v4.1-flash-1214-53zmyk`、`kimi-k3.1-pro-a`、
  `qwen4-max`、`xing4.1-preview`（来自上游动态目录 `GET /api/v1/model-options`）。
- `scripts/list-models.mjs`：只读拉取上游动态模型目录（表格 / `--json`）。
- `docs/PROTOCOL.md` 第八节：动态模型目录接口的鉴权头、查询参数与响应字段。

### Fixed

- 积分配率：`chat-pro` x0.6 → x0.3，`chat-flash` x0.2 → x0.1（按目录的 `points_multiplier`）。
- 聊天 token 选取：按名称优先级选 `operationToken`，不再优先 `sso` 类型的 claim
  （上游聊天网关现在认 `operationToken`）。

### Unchanged

- 登录、两步 HMAC 签名、token 续期、门户积分与每日签到（`auth.checkin`）与上游一致。
