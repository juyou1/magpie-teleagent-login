#!/usr/bin/env node
/**
 * 列出上游动态模型目录：GET /superCowork/sapi/api/v1/model-options?language=zh-CN
 *
 * 用法：
 *   TELEAGENT_API_KEY=sk-... node scripts/list-models.mjs
 *   TELEAGENT_API_KEY=sk-... node scripts/list-models.mjs --json
 *
 * 需要本机已经用插件登录过（accounts.json 里有当前凭据）。
 * 鉴权与聊天网关同一套两步 HMAC，但安全头是另一组（见 docs/PROTOCOL.md 第八节）：
 *   X-Timestamp / X-Nonce 是独立头，不是 X-Superagent-Timestamp / -Nonce；
 *   设备头是 X-SuperAgent-Device-Id（大写 A）。
 * 这是只读接口，不消耗积分，不触发聊天。
 */
import crypto from 'node:crypto'
import { readAccount } from '../lib/credential.mjs'
import { computeSignature } from '../lib/sign.mjs'
import {
  TELEAI_ORIGIN, TELEAI_API_PREFIX, TELEAI_MODEL_OPTIONS_PATH,
  TELEAI_ROUTE_TARGET, DEFAULT_APP_VERSION,
} from '../lib/models.mjs'

const args = process.argv.slice(2)
const wantJson = args.includes('--json')
const apiKeyArg = (() => {
  const i = args.indexOf('--api-key')
  return i >= 0 ? (args[i + 1] ?? '') : ''
})()
const apiKey = (apiKeyArg || process.env.TELEAGENT_API_KEY || '').trim()

if (!apiKey) {
  console.error('需要网关 apiKey：TELEAGENT_API_KEY=sk-... node scripts/list-models.mjs（或 --api-key sk-...）')
  process.exit(2)
}

const account = readAccount()
if (!account.ok) {
  console.error('读不到 TeleAgent 凭据：', account.detail ?? '请先 magpie plugin login teleagent')
  process.exit(1)
}

const pathname = TELEAI_API_PREFIX + TELEAI_MODEL_OPTIONS_PATH + '?language=zh-CN'
const ts = String(Math.floor(Date.now() / 1000))
const nonce = crypto.randomUUID()
const appVersion = account.appVersion || DEFAULT_APP_VERSION
const { signature } = computeSignature({
  token: account.token,
  installId: account.installId ?? '',
  appVersion,
  method: 'GET',
  pathname,
  ts,
  nonce,
  body: '',
})
const sid = 'ses_' + crypto.randomBytes(10).toString('hex')
const headers = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'X-Token': account.token,
  'X-Timestamp': ts,
  'X-Nonce': nonce,
  'X-SuperAgent-Device-Id': account.deviceId ?? '',
  'X-Superagent-Install-Id': account.installId ?? '',
  'X-Superagent-Sign-Version': 'v1',
  'X-Superagent-Signature': signature,
  'X-OS-Type': 'android',
  'X-Channel-Id': 'official',
  'X-Runtime-Env': 'web',
  'User-Agent': 'super-agent/1.0',
  'X-App-Version': appVersion,
  'X-Route-Target': TELEAI_ROUTE_TARGET,
  Authorization: 'Bearer ' + apiKey,
  'X-Client-Platform': 'web',
  'Accept-Language': 'zh-CN',
  'X-Request-Id': crypto.randomUUID(),
  'X-Session-Id': sid,
  'X-Message-Id': 'msg_' + crypto.randomBytes(10).toString('hex'),
  'X-Teleai-Root-Session-Id': sid,
  'X-Teleai-Run-Unit-Type': 'agent_loop',
  'X-Teleai-Upstream-Request-Id': crypto.randomUUID(),
  'Cache-Control': 'no-cache',
}

const res = await fetch(TELEAI_ORIGIN + pathname, { headers })
const text = await res.text()
let json = null
try { json = JSON.parse(text) } catch { /* keep raw */ }

if (!res.ok || !json || json.code !== 0) {
  console.error('拉取模型目录失败: HTTP ' + res.status)
  console.error((text || '').slice(0, 500))
  process.exit(1)
}

if (wantJson) {
  console.log(JSON.stringify(json.data, null, 2))
  process.exit(0)
}

const data = json.data || {}
const models = data.models || []
console.log('目录版本 version:', data.version)
console.log('语言 language:', data.language, '| 模型数:', models.length)
console.log()
for (const m of models) {
  const ctx = m.context_limit || {}
  const rate = String(m.points_multiplier ?? '').trim()
  const image = !!(m.capabilities && m.capabilities.input && m.capabilities.input.image)
  console.log(
    String(m.model).padEnd(34),
    String(m.display_name || '').padEnd(24),
    String(m.category || '').padEnd(9),
    (rate === '' ? '免费' : 'x' + rate).padEnd(6),
    'ctx=' + (ctx.context ?? ctx.input ?? '?') + ' out=' + (ctx.output ?? '?'),
    image ? 'img' : '   ',
    m.is_default ? 'DEFAULT' : '',
  )
}
