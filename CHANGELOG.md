# Changelog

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
