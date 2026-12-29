/**
 * Cookie 串解析：把浏览器里「复制出来的 Cookie」还原成插件能用的凭据。
 *
 * 容器里跑 magpie 时无法启动本地 Chromium，所以「浏览器登录」改成：
 * 宿主（magpie）把登录 URL 交给客户端的浏览器打开 → 用户登录完，从
 * F12 / 扩展里复制 agent.teleai.com.cn 的 Cookie → 粘贴回终端。
 *
 * 支持三种输入：
 *   1. `name=value; name2=value2`（F12 里整行复制 / 请求头里的 Cookie）
 *   2. 只粘 `operationToken` 的值本身（带不带 `Em9xR4:` 前缀都行）
 *   3. Cookie 扩展导出的 JSON 数组 `[{name, value, domain, path}]`，或 `{"name":"value"}` 对象
 *
 * 解析只做形状与域名/过期筛选，不做签名校验（签名校验交给上游）。
 */

/** 接受 cookie 的域名（必须是 teleai 域，防止把别站的同名 cookie 误当凭据）。 */
const TELEAI_DOMAIN_RE = /(^|\.)teleai\.com\.cn$/i

/** 同 pickCredentials 的优先级：聊天 token 取这几个里最靠前的。 */
const CHAT_TOKEN_NAMES = ['operationToken', 'operToken', 'accessToken', 'x-token']

/** 看起来像 JWT（带可选 `tenant:` 前缀）。 */
const JWT_RE = /^(?:[A-Za-z0-9_-]+:)?[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/

/** cookie 名只允许这些字符（与 credential.mjs 的 normalizeJar 一致）。 */
const COOKIE_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/

function isTeleaiDomain(domain) {
  if (typeof domain !== 'string' || domain.length === 0) return true // 纯 `name=value` 串没有域名，视为来自登录页
  const d = domain.replace(/^\./, '')
  return TELEAI_DOMAIN_RE.test(d)
}

/** 去掉 `name=` 前缀（有些扩展导出成 `operationToken=Em9xR4:...`）。 */
function unwrapTokenValue(raw) {
  let v = String(raw ?? '').trim()
  const eq = v.indexOf('=')
  if (eq > 0 && eq < 40 && /^[A-Za-z0-9_.-]+$/.test(v.slice(0, eq))) v = v.slice(eq + 1).trim()
  return v
}

/** 是否已经过期（cookie 的 expires 可能是秒或毫秒；没有就是会话 cookie，不算过期）。 */
function isExpired(expires) {
  if (typeof expires !== 'number' || !Number.isFinite(expires) || expires <= 0) return false
  const ms = expires < 1e12 ? expires * 1000 : expires
  return ms < Date.now()
}

function addToJar(jar, name, value) {
  if (typeof name !== 'string' || !COOKIE_NAME_RE.test(name)) return
  if (typeof value !== 'string' || value.length === 0 || value.length > 8192) return
  if (/[;\r\n]/.test(value)) return
  jar[name] = value
}

/**
 * 把粘贴内容解析成 `{ jar, rawCount }`。
 * @returns {{ jar: Record<string,string>, rawCount: number }}
 */
export function parseCookieInput(text) {
  const jar = {}
  const src = typeof text === 'string' ? text.trim() : ''
  if (!src) return { jar, rawCount: 0 }

  // 1) JSON：扩展导出的数组，或 { name: value } 对象
  if (src.startsWith('[') || src.startsWith('{')) {
    try {
      const parsed = JSON.parse(src)
      const list = Array.isArray(parsed) ? parsed : null
      if (list) {
        let rawCount = 0
        for (const item of list) {
          if (!item || typeof item !== 'object') continue
          if (!isTeleaiDomain(item.domain ?? item.host ?? '')) continue
          if (isExpired(item.expires ?? item.expirationDate ?? item.expires_at)) continue
          addToJar(jar, String(item.name ?? ''), String(item.value ?? ''))
          rawCount++
        }
        return { jar, rawCount }
      }
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') addToJar(jar, k, v)
        }
      }
      return { jar, rawCount: Object.keys(jar).length }
    } catch { /* 不是 JSON，按普通字符串继续 */ }
  }

  // 2) 纯 token 值（直接粘 operationToken 的值，而不是整行 Cookie）
  if (JWT_RE.test(src) && !src.includes('=') && !src.includes(';')) {
    addToJar(jar, 'operationToken', src)
    return { jar, rawCount: 1 }
  }

  // 3) `name=value; name2=value2`，允许前面带 "Cookie:" 头
  const body = src.replace(/^cookie\s*:\s*/i, '')
  let rawCount = 0
  for (const part of body.split(/;\s*/)) {
    const seg = part.trim()
    if (!seg) continue
    const eq = seg.indexOf('=')
    if (eq <= 0) continue
    const name = seg.slice(0, eq).trim()
    let value = seg.slice(eq + 1).trim()
    // 有些复制内容会在值后面带属性（; path=/ ...），上面按 ; 切分已经隔离
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (!COOKIE_NAME_RE.test(name)) continue
    addToJar(jar, name, value)
    rawCount++
  }
  return { jar, rawCount }
}

/**
 * 从解析出的 jar 里选凭据，形状与 login.mjs 的 `pickCredentials` 返回一致。
 *
 * 规则（与 CDP 路径的 pickCredentials 相同）：
 *   - 聊天 token：按名字优先级 operationToken → operToken → accessToken → x-token；
 *   - 门户 token：优先「非 SSO」形态（带 userInfo 的门户 JWT），其次同名字；
 *   - 整包 jar 原样保留，门户请求要带上。
 *
 * @param {Record<string,string>} jar
 * @returns {{token:string, operationToken:string, operToken:string, jar:Record<string,string>, userId:string} | null}
 */
export function credentialsFromJar(jar) {
  if (!jar || typeof jar !== 'object') return null
  const clean = {}
  for (const [k, v] of Object.entries(jar)) addToJar(clean, k, v)
  const cands = []
  for (const name of CHAT_TOKEN_NAMES) {
    const v = clean[name]
    if (typeof v === 'string' && v.length > 0) cands.push({ name, value: unwrapTokenValue(v), kind: kindOf(v) })
  }
  if (cands.length === 0) return null
  const nameOrder = (n) => { const i = CHAT_TOKEN_NAMES.indexOf(n); return i < 0 ? 99 : i }
  // 聊天 token：名字优先级
  const chat = [...cands].sort((a, b) => nameOrder(a.name) - nameOrder(b.name))[0]
  // 门户 token：非 sso 优先，其次名字优先级
  const portal = [...cands].sort((a, b) => (a.kind === 'sso' ? 1 : 0) - (b.kind === 'sso' ? 1 : 0) || nameOrder(a.name) - nameOrder(b.name))[0]
  const opValue = unwrapTokenValue(clean.operationToken ?? clean.operToken ?? '')
  return {
    token: chat.value,
    operationToken: portal?.value ?? opValue ?? chat.value,
    operToken: typeof clean.operToken === 'string' ? unwrapTokenValue(clean.operToken) : '',
    jar: clean,
    userId: typeof clean.userId === 'string' ? clean.userId : '',
  }
}

/** `Object.entries` 的兼容转发（保持代码可读）。 */
function entriesOf(obj) {
  return Object.entries(obj)
}

/** 与 login.mjs 的 tokenKind 一致，但在此模块内独立实现，避免循环依赖。 */
function kindOf(value) {
  const t = String(value ?? '')
  const jwt = t.includes(':') ? t.slice(t.indexOf(':') + 1) : t
  const payload = jwt.split('.')[1]
  if (!payload) return 'opaque'
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (claims?.tokenType === 'uc_auth_token_ty') return 'sso'
    return 'portal'
  } catch { return 'opaque' }
}

/**
 * 一步到位：把粘贴文本解析成登录凭据。失败返回 `{ ok:false, error }`。
 * @param {string} text
 */
export function credentialsFromPaste(text) {
  const src = typeof text === 'string' ? text.trim() : ''
  if (!src) {
    return { ok: false, error: '没有收到 Cookie：请先在浏览器登录 agent.teleai.com.cn，再复制 agent.teleai.com.cn 的 Cookie（或只复制 operationToken 的值）' }
  }
  const { jar, rawCount } = parseCookieInput(src)
  if (rawCount === 0) {
    return { ok: false, error: '粘贴内容里没有可用的 Cookie（需要 name=value 形式，或 operationToken 的 JWT 值）' }
  }
  const cred = credentialsFromJar(jar)
  if (!cred) {
    return { ok: false, error: 'Cookie 里没有 operationToken / operToken / accessToken / x-token；请确认登录的是 agent.teleai.com.cn，并复制完整的 Cookie 行' }
  }
  if (!cred.token) {
    return { ok: false, error: 'Cookie 里没有可用的聊天 token（operationToken / operToken / accessToken / x-token）' }
  }
  return { ok: true, cred }
}
