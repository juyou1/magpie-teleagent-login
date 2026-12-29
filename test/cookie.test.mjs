/**
 * 离线测试：Cookie 串解析（容器里外部浏览器登录的回传格式）。
 * 红线：不联网、不打印真实 token。
 */
import { test, expect } from 'bun:test'
import crypto from 'node:crypto'
import {
  parseCookieInput, credentialsFromJar, credentialsFromPaste,
} from '../lib/cookie.mjs'

function mkJwt(claims) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${h}.${p}.${crypto.randomBytes(8).toString('base64url')}`
}

const SSO = mkJwt({ tokenType: 'uc_auth_token_ty', 'x-aicloud-account-id': 'a1' })
const PORTAL = mkJwt({ exp: Math.floor(Date.now() / 1000) + 86400, userInfo: { name: 'x' } })
const PREFIXED = `Em9xR4:${PORTAL}`

test('parseCookieInput：解析整行 Cookie 串（F12 复制）', () => {
  const { jar, rawCount } = parseCookieInput(`acw_tc=0a37; operationToken=${PREFIXED}; consoleDataKey=abc==; cna=xyz`)
  expect(rawCount).toBe(4)
  expect(jar.acw_tc).toBe('0a37')
  expect(jar.operationToken).toBe(PREFIXED)
  expect(jar.consoleDataKey).toBe('abc==')
  expect(jar.cna).toBe('xyz')
})

test('parseCookieInput：容忍 "Cookie:" 前缀，按分号切分', () => {
  const { jar } = parseCookieInput(`Cookie: operToken=${SSO}; operationToken=${PREFIXED}`)
  expect(jar.operToken).toBe(SSO)
  expect(jar.operationToken).toBe(PREFIXED)
})

test('parseCookieInput：纯 token 值（operationToken 的值）当成 operationToken', () => {
  const { jar } = parseCookieInput(PREFIXED)
  expect(jar.operationToken).toBe(PREFIXED)
})

test('parseCookieInput：Cookie 扩展 JSON 数组，按域名与过期过滤', () => {
  const future = Math.floor(Date.now() / 1000) + 86400
  const past = Math.floor(Date.now() / 1000) - 86400
  const { jar } = parseCookieInput(JSON.stringify([
    { name: 'operationToken', value: PREFIXED, domain: '.teleai.com.cn', expires: future },
    { name: 'operToken', value: SSO, domain: 'agent.teleai.com.cn', expires: future },
    { name: 'evil', value: 'x', domain: '.evil.test', expires: future },
    { name: 'expired', value: 'y', domain: '.teleai.com.cn', expires: past },
  ]))
  expect(jar.operationToken).toBe(PREFIXED)
  expect(jar.operToken).toBe(SSO)
  expect(jar.evil).toBeUndefined()
  expect(jar.expired).toBeUndefined()
})

test('parseCookieInput：{"name":"value"} 对象也接受', () => {
  const { jar } = parseCookieInput(JSON.stringify({ operationToken: PREFIXED, acw_tc: 'abc' }))
  expect(jar.operationToken).toBe(PREFIXED)
  expect(jar.acw_tc).toBe('abc')
})

test('credentialsFromJar：聊天 token 取 operationToken，门户 token 取非 SSO 的那份', () => {
  const cred = credentialsFromJar({
    operationToken: PREFIXED, operToken: SSO, acw_tc: 'waf',
  })
  expect(cred.token).toBe(PREFIXED)
  expect(cred.operationToken).toBe(PREFIXED)
  expect(cred.operToken).toBe(SSO)
  expect(cred.jar.acw_tc).toBe('waf')
})

test('credentialsFromJar：只有 operToken（SSO）时兜底当聊天 token 与门户 token', () => {
  const cred = credentialsFromJar({ operToken: SSO })
  expect(cred.token).toBe(SSO)
  expect(cred.operationToken).toBe(SSO)
  expect(cred.operToken).toBe(SSO)
})

test('credentialsFromJar：没有可识别的 token 时返回 null', () => {
  expect(credentialsFromJar({ acw_tc: 'x' })).toBeNull()
  expect(credentialsFromJar(null)).toBeNull()
  expect(credentialsFromJar({})).toBeNull()
})

test('credentialsFromPaste：空串/无 token 给出可操作错误', () => {
  expect(credentialsFromPaste('').ok).toBe(false)
  expect(credentialsFromPaste('   ').error).toContain('Cookie')
  const r = credentialsFromPaste('foo=bar; baz=1')
  expect(r.ok).toBe(false)
  expect(r.error).toContain('operationToken')
})

test('credentialsFromPaste：整行 Cookie、裸 token 值、JSON 三条路径都通', () => {
  const a = credentialsFromPaste(`acw_tc=x; operationToken=${PREFIXED}; operToken=${SSO}`)
  expect(a.ok).toBe(true)
  expect(a.cred.token).toBe(PREFIXED)
  expect(a.cred.operToken).toBe(SSO)

  const b = credentialsFromPaste(PREFIXED)
  expect(b.ok).toBe(true)
  expect(b.cred.token).toBe(PREFIXED)

  const c = credentialsFromPaste(JSON.stringify([{ name: 'operationToken', value: PREFIXED, domain: '.teleai.com.cn' }]))
  expect(c.ok).toBe(true)
  expect(c.cred.token).toBe(PREFIXED)
})

test('credentialsFromPaste：危险字符不会进 jar', () => {
  const r = credentialsFromPaste(`operationToken=${PREFIXED}; bad\u0000name=1`)
  expect(r.ok).toBe(true)
  for (const k of Object.keys(r.cred.jar)) {
    expect(k).toMatch(/^[A-Za-z0-9_.-]{1,64}$/)
  }
})
