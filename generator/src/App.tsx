import { useEffect, useState } from 'react'
import accounts from './accounts.json'
import { signJwt } from './jwt'

type Row = { key: string; value: string }
type Mode = 'fields' | 'json'
type Result = { jwt: string; init: object; userInfo: object; exp: number; local: boolean }

const EXPIRIES = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '24h', seconds: 86400 },
]
type Env = 'prod' | 'staging' | 'local'
const ENVS: { id: Env; label: string; server: string }[] = [
  { id: 'prod', label: 'Production', server: 'https://app.zinrelo.com' },
  { id: 'staging', label: 'Staging', server: 'https://app.staging.trueloyal.com' },
  { id: 'local', label: 'Local (dev)', server: 'https://app.trueloyal.dev' }, // also swaps in the repo's embeds/cdn bundles
]
type Entry = { person: string; env: string; store: string; partner_id: string; member_id: string; sub: string; api_key?: string; custom?: true; user?: Record<string, unknown>; server?: string; isDev?: boolean }
// users added in the UI live only in this browser's localStorage (api_key included, never sent anywhere)
const STORE_KEY = 'eud-generator:users'
const loadCustom = (): Entry[] => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
// last form state, restored on reload; api_key is deliberately left out (it only comes back with a selected user)
const FORM_KEY = 'eud-generator:form'
// api_keys typed by hand, remembered per "env:partner_id" so switching stores doesn't lose them
const KEYS_KEY = 'eud-generator:keys'
const OWN_KEYS = [STORE_KEY, FORM_KEY, KEYS_KEY]
const loadKeys = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEYS_KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const typedKey = (a: { env: string; partner_id: string }) => loadKeys()[`${a.env}:${a.partner_id}`] ?? ''
const loadForm = (): Record<string, any> => {
  try {
    const v = JSON.parse(localStorage.getItem(FORM_KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}
const first = accounts[0] as (typeof accounts)[number] & { env: Env }
// api keys live in a gitignored file (the repo and Pages are public); absent file = empty form field
const localKeys = Object.values(import.meta.glob<Record<string, string>>('./keys.local.json', { eager: true, import: 'default' }))[0] ?? ({} as Record<string, string>)
const keyOf = (a: { env: string; partner_id: string }) => localKeys[`${a.env}:${a.partner_id}`] ?? ''
const withoutMember = ({ member_id: _, ...rest }: Record<string, unknown>) => rest
// users added in the UI keep their whole user_info; built-in ones only have member_id + sub
const userOf = (a: { member_id: string; sub: string; user?: Record<string, unknown> }, guest = false) => {
  const u = a.user ?? { member_id: a.member_id, sub: a.sub }
  return guest ? withoutMember(u) : u
}
// isDev=false: legacy all.js/_zrl in an iframe (as iframe_staging.html). isDev=true: the web component straight in a div on this page (no iframe).
// staging component script as in webcomponent_staging.html
const LOADER = 'https://cdn.zinrelo.com/js/all.js'
const WC_SCRIPT = { prod: 'https://advocacy.trueloyal.com/dist/tint.js', staging: 'https://advocacy.staging.trueloyal.com/dist/eud-wrapper.js' }
type Init = { partner_id: string; jwt_token: string; server: string; isDev: boolean }
const wcHtml = (i: Init) =>
  `<tl-eud-dashboard access-token="${i.jwt_token}" team-partner-id="${i.partner_id}" style="width: 100%; height: 100vh; display: block;"></tl-eud-dashboard>`
// Local (dev): the repo's embeds/cdn bundles, wired like iframe_staging_2.html (EUD_BUNDLE_URL/EUD_SCRIPT_URL before all.js).
// Pages serves the repo root, so they sit next to /newgenerator/; the dev server gets them from vite.config.ts.
const localCdn = () => new URL(import.meta.env.DEV ? '/embeds/cdn/' : '../embeds/cdn/', location.href).href
const previewDoc = (i: Init, local = false) =>
  `<!doctype html><body>${local ? `<script>window.EUD_BUNDLE_URL='${localCdn()}eud-wrapper.js';window.EUD_SCRIPT_URL='${localCdn()}tl-eud-dashboard.js';</script>` : ''}<script src="${local ? `${localCdn()}all.js` : LOADER}"></script><script>window._zrl=window._zrl||[];_zrl.push(['init',${JSON.stringify(i).replace(/</g, '\\u003c')}]);</script></body>`

// tl-eud-dashboard can only be defined once per page, so the prod/staging script that loads first wins until reload
const wcScriptFor = (i: Init) => WC_SCRIPT[i.server.includes('staging') ? 'staging' : 'prod']
function WcPreview({ init, height }: { init: Init; height: number }) {
  const src = wcScriptFor(init)
  useEffect(() => {
    if (document.querySelector(`script[src="${src}"]`) || document.querySelector('script[data-wc]')) return
    const el = document.createElement('script')
    el.src = src
    el.dataset.wc = '1'
    document.head.appendChild(el)
  }, [src])
  const other = document.querySelector<HTMLScriptElement>('script[data-wc]')?.src
  return (
    <>
      {other && other !== src && <div className="err">Component script for the other environment is already loaded - reload the page to switch.</div>}
      <div className="preview" style={{ height }}>
        {/* parsed from HTML on purpose: document.createElement() (React) throws once the element's constructor sets attributes */}
        <div style={{ height: '100%' }} dangerouslySetInnerHTML={{ __html: wcHtml(init).replace('height: 100vh', 'height: 100%') }} />
      </div>
    </>
  )
}

// the srcdoc iframe shares this page's origin, and all.js keeps the logged-in member in localStorage/cookies there,
// so without a wipe the widget greets the previous user. Only our own user list is put back.
function wipeWidgetSession() {
  try {
    const mine = OWN_KEYS.map((k) => [k, localStorage.getItem(k)] as const)
    localStorage.clear()
    mine.forEach(([k, v]) => v && localStorage.setItem(k, v))
    sessionStorage.clear()
  } catch {
    /* storage blocked: nothing to wipe */
  }
  document.cookie.split(';').forEach((c) => {
    document.cookie = `${c.split('=')[0].trim()}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  })
}

// shortcut: Fields mode only holds strings, so number/boolean values become strings after a JSON → Fields switch
const rowsToObject = (rows: Row[]) => Object.fromEntries(rows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value]))
const objectToRows = (o: object): Row[] =>
  Object.entries(o).map(([key, v]) => ({ key, value: typeof v === 'string' ? v : JSON.stringify(v) }))

function parseJson(text: string): { value?: Record<string, unknown>; error?: string } {
  try {
    const value = JSON.parse(text)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'user_info must be a JSON object' }
    return { value }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

function CopyButton({ text, label = 'Copy', className = '' }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button type="button" className={`copy ${className}`} onClick={copy}>
      {copied ? 'Copied' : label}
    </button>
  )
}

export default function App() {
  const [saved] = useState(loadForm)
  const [custom, setCustom] = useState<Entry[]>(loadCustom)
  // index in accounts.json + custom users, null = edited by hand; the saved pick is looked up by identity, not index
  const [selected, setSelected] = useState<number | null>(() => {
    if (!saved.partnerId) return 0
    const s = saved.sel
    const i = s ? ([...accounts, ...custom] as Entry[]).findIndex((a) => a.person === s.person && a.env === s.env && a.partner_id === s.partner_id) : -1
    return i >= 0 ? i : null
  })
  const [env, setEnv] = useState<Env>(saved.env ?? first.env)
  const local = env === 'local'
  const [partnerId, setPartnerId] = useState<string>(saved.partnerId ?? first.partner_id)
  const [apiKey, setApiKey] = useState(() => {
    const a = selected === null ? undefined : ([...accounts, ...custom] as Entry[])[selected]
    return a ? keyOf(a) || a.api_key || typedKey(a) : saved.partnerId ? '' : keyOf(first)
  })
  const [server, setServer] = useState<string>(saved.server ?? ENVS[0].server)
  const [isDev, setIsDev] = useState<boolean>(saved.isDev ?? false)
  const [guest, setGuest] = useState<boolean>(saved.guest ?? false)
  const [showKey, setShowKey] = useState(false)

  const [mode, setMode] = useState<Mode>(saved.mode ?? 'fields')
  const [rows, setRows] = useState<Row[]>(saved.rows ?? objectToRows(userOf(first)))
  const [jsonText, setJsonText] = useState<string>(saved.jsonText ?? '')
  const [expiry, setExpiry] = useState<number>(saved.expiry ?? 3600)

  const [errors, setErrors] = useState<string[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const [launched, setLaunched] = useState<Result | null>(null) // what the preview was started with
  const [tab, setTab] = useState<'init_data' | 'user_info' | 'JS snippet' | 'Web component'>('init_data')
  const [preview, setPreview] = useState(false)
  const [height, setHeight] = useState<number>(saved.height ?? 720) // px of the preview iframe; the widget fills it (100vh inside)
  const [run, setRun] = useState(0) // bumped on every generate so the preview iframe is torn down and mounted fresh
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    if (!result) return
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [result])

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(custom))
    } catch {
      /* storage blocked: users just won't persist */
    }
  }, [custom])

  const jsonError = mode === 'json' ? parseJson(jsonText).error : undefined

  const all: Entry[] = [...(accounts as Entry[]), ...custom]
  const inEnv = all.map((a, i) => ({ ...a, i })).filter((a) => a.env === env)
  const people = [...new Set(inEnv.map((a) => a.person))]
  const active = selected === null ? undefined : all[selected]
  const stores = inEnv.filter((a) => a.person === active?.person)

  useEffect(() => {
    const sel = active && { person: active.person, env: active.env, partner_id: active.partner_id }
    try {
      localStorage.setItem(FORM_KEY, JSON.stringify({ env, sel, partnerId, server, isDev, guest, mode, rows, jsonText, expiry, height }))
    } catch {
      /* storage blocked: form just won't persist */
    }
  }, [env, active, partnerId, server, isDev, guest, mode, rows, jsonText, expiry, height])

  const apply = (i: number) => {
    const a = all[i]
    setSelected(i)
    setEnv(a.env as Env)
    // keep a hand-typed key only while the store stays the same
    const key = keyOf(a) || a.api_key || typedKey(a) || (a.partner_id === partnerId ? apiKey : '')
    const mine = { partnerId: a.partner_id, apiKey: key, server: a.server ?? ENVS.find((e) => e.id === a.env)!.server, userInfo: userOf(a, guest), isDev: a.isDev ?? isDev, local: a.env === 'local' }
    setServer(mine.server)
    setIsDev(mine.isDev)
    setApiKey(key)
    setPartnerId(a.partner_id)
    setRows(objectToRows(userOf(a, guest)))
    setJsonText(JSON.stringify(userOf(a, guest), null, 2))
    // the output must never describe a different user than the form
    if (result) key ? generate(mine) : setResult(null)
  }
  const pickEnv = (id: Env) => {
    const i = all.findIndex((a) => a.env === id && a.person === active?.person)
    apply(i >= 0 ? i : all.findIndex((a) => a.env === id))
  }
  // editing a credential by hand drops the avatar selection
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v)
    setSelected(null)
  }

  // GUEST = no member_id; unticking puts it back (from the selected avatar, else empty)
  const toggleGuest = (g: boolean) => {
    setGuest(g)
    setResult(null) // the old token still has (or lacks) member_id
    const back = { member_id: active?.member_id ?? '' }
    if (mode === 'fields') {
      setRows(g ? rows.filter((r) => r.key !== 'member_id') : rows.some((r) => r.key === 'member_id') ? rows : [{ key: 'member_id', value: back.member_id }, ...rows])
    } else {
      const { value } = parseJson(jsonText)
      if (value) setJsonText(JSON.stringify(g ? withoutMember(value) : { ...back, ...value }, null, 2))
    }
  }

  const addUser = () => {
    const person = window.prompt('User name')?.trim()
    if (!person) return
    const { value, error } = mode === 'json' ? parseJson(jsonText) : { value: rowsToObject(rows), error: undefined }
    if (error) return setErrors([`user_info: ${error}`])
    if (!partnerId.trim()) return setErrors(['partner_id is required'])
    const u = value as Record<string, unknown>
    setErrors([])
    setCustom([...custom, { person, env, store: partnerId.trim(), partner_id: partnerId.trim(), member_id: String(u.member_id ?? ''), sub: String(u.sub ?? ''), api_key: apiKey, server, isDev, user: u, custom: true }])
    setSelected(all.length)
  }
  const removeUser = (i: number) => {
    setCustom(custom.filter((_, j) => j !== i - accounts.length))
    setSelected(null)
  }

  const switchMode = (next: Mode) => {
    if (next === mode) return
    if (next === 'json') setJsonText(JSON.stringify(rowsToObject(rows), null, 2))
    else {
      const { value } = parseJson(jsonText)
      if (!value) return
      setRows(objectToRows(value))
    }
    setMode(next)
  }

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  type Override = { partnerId: string; apiKey: string; server: string; userInfo: object; isDev: boolean; local: boolean }
  // pure: validates the form and signs; callers decide what to do with errors and the result
  const compute = async (o?: Override): Promise<{ errs: string[]; res?: Result }> => {
    const pid = o?.partnerId ?? partnerId
    const key = o?.apiKey ?? apiKey
    const srv = o?.server ?? server
    const errs: string[] = []
    if (!pid.trim()) errs.push('partner_id is required')
    if (!key) errs.push('api_key is required')
    let userInfo: object = {}
    if (o) userInfo = o.userInfo
    else if (mode === 'json') {
      const { value, error } = parseJson(jsonText)
      if (error) errs.push(`user_info: ${error}`)
      else userInfo = value!
    } else userInfo = rowsToObject(rows)
    if (guest) userInfo = withoutMember(userInfo as Record<string, unknown>)
    if (errs.length) return { errs }

    const exp = Math.floor(Date.now() / 1000) + expiry
    const jwt = await signJwt({ ...userInfo, exp }, key)
    return {
      errs,
      res: {
        jwt,
        exp,
        local: o?.local ?? local,
        userInfo: { ...userInfo, exp },
        init: { partner_id: pid.trim(), jwt_token: jwt, version: 'v2', server: srv, isDev: o?.isDev ?? isDev },
      },
    }
  }
  // Generuj: shows errors, restarts the preview from a clean widget session
  const generate = async (o?: Override) => {
    const { errs, res } = await compute(o)
    setErrors(errs)
    if (!res) return
    wipeWidgetSession()
    setRun((r) => r + 1)
    setNow(Math.floor(Date.now() / 1000))
    setResult(res)
    setLaunched(res)
  }
  // the output tabs follow the form live; the preview only restarts on Generuj
  useEffect(() => {
    let stale = false
    const t = setTimeout(async () => {
      const { res } = await compute()
      if (stale) return
      if (res) setNow(Math.floor(Date.now() / 1000))
      setResult(res ?? null)
    }, 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [env, partnerId, apiKey, server, isDev, guest, mode, rows, jsonText, expiry])

  const remaining = result ? result.exp - now : 0
  const valid = remaining > 0
  const [h, p, s] = result ? result.jwt.split('.') : []
  const pretty = (o: object) => JSON.stringify(o, null, 2)
  const panel = result
    ? {
        init_data: pretty(result.init),
        user_info: pretty(result.userInfo),
        'Web component': `<script src="${WC_SCRIPT[(result.init as Init).server.includes('staging') ? 'staging' : 'prod']}"></script>\n${wcHtml(result.init as Init)}`,
        'JS snippet': `window._zrl = window._zrl || [];\n_zrl.push(['init', ${pretty(result.init)}]);`,
      }[tab]
    : ''

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="badge">TL</div>
          <div>
            <div className="brand-title">Init data generator</div>
            <div className="brand-sub">Zinrelo · signed JWT for EUD</div>
          </div>
        </div>
        <a className="back" href="../">← Back</a>
      </header>

      <main className="layout">
        <section>
          <div className="label-row">
            <h2 className="label">User</h2>
            <div className="seg">
              {ENVS.map((e) => (
                <button key={e.id} type="button" className={env === e.id ? 'on' : ''} onClick={() => pickEnv(e.id)}>{e.label}</button>
              ))}
            </div>
          </div>
          <div className="avatars">
            {people.map((person) => {
              const entry = inEnv.find((a) => a.person === person)!
              return (
                <div key={person} className="avatar-wrap">
                  <button type="button" className={`avatar ${active?.person === person ? 'on' : ''}`} onClick={() => apply(entry.i)}>
                    <span className="avatar-circle">{person[0].toUpperCase()}</span>
                    {person}
                  </button>
                  {entry.custom && <button type="button" className="avatar-x" title="Remove user" onClick={() => removeUser(entry.i)}>×</button>}
                </div>
              )
            })}
            <button type="button" className="avatar add-user" onClick={addUser} title="Save the current form as a user in this browser">
              <span className="avatar-circle">+</span>
              Add User
            </button>
          </div>
          {stores.length > 1 && (
            <div className="chips">
              {stores.map((a) => (
                <button key={a.i} type="button" className={`chip ${selected === a.i ? 'on' : ''}`} onClick={() => apply(a.i)}>{a.store}</button>
              ))}
            </div>
          )}

          <h2 className="label">Credentials</h2>
          <div className="card">
            <label className="field">
              <span>partner_id</span>
              <input className="mono" value={partnerId} onChange={(e) => edit(setPartnerId)(e.target.value)} />
            </label>
            <label className="field">
              <span>api_key</span>
              <div className="with-action">
                <input className="mono" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => {
                  edit(setApiKey)(e.target.value)
                  try {
                    localStorage.setItem(KEYS_KEY, JSON.stringify({ ...loadKeys(), [`${env}:${partnerId.trim()}`]: e.target.value }))
                  } catch {
                    /* storage blocked: key just won't be remembered */
                  }
                }} />
                <button type="button" className="mini" onClick={() => setShowKey(!showKey)}>{showKey ? 'Hide' : 'Show'}</button>
              </div>
            </label>
            <label className="field">
              <span>server</span>
              <input className="mono" value={server} onChange={(e) => edit(setServer)(e.target.value)} />
            </label>
            <label className="field toggle-row">
              <div>
                <div className="toggle-title">Webcomponent</div>
                <span>Render the &lt;tl-eud-dashboard&gt; web component instead of all.js (sets isDev: true)</span>
              </div>
              <input type="checkbox" className="switch" checked={isDev} onChange={(e) => setIsDev(e.target.checked)} />
            </label>
          </div>

          <div className="label-row">
            <h2 className="label">user_info</h2>
            <label className="guest">
              <input type="checkbox" checked={guest} onChange={(e) => toggleGuest(e.target.checked)} /> GUEST
            </label>
            <div className="seg">
              {(['fields', 'json'] as const).map((m) => (
                <button key={m} type="button" className={mode === m ? 'on' : ''} onClick={() => switchMode(m)}>
                  {m === 'fields' ? 'Fields' : 'JSON'}
                </button>
              ))}
            </div>
          </div>
          {mode === 'fields' ? (
            <div className="card">
              {rows.map((r, i) => (
                <div className="kv" key={i}>
                  <input className="mono k" value={r.key} placeholder="key" onChange={(e) => setRow(i, { key: e.target.value })} />
                  <input className="mono" value={r.value} placeholder="value" onChange={(e) => setRow(i, { value: e.target.value })} />
                  <button type="button" className="x" aria-label="Remove field" onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
              <button type="button" className="add" onClick={() => setRows([...rows, { key: '', value: '' }])}>+ Add field</button>
            </div>
          ) : (
            <>
              <textarea className={`mono json ${jsonError ? 'bad' : ''}`} rows={8} spellCheck={false} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
              {jsonError && <div className="err">{jsonError} (fix it to switch back to Fields)</div>}
            </>
          )}

          <div className="card expiry">
            <div>
              <div className="toggle-title">Expires in</div>
              <span className="hint">exp is added automatically</span>
            </div>
            <div className="seg">
              {EXPIRIES.map((e) => (
                <button key={e.label} type="button" className={expiry === e.seconds ? 'on' : ''} onClick={() => setExpiry(e.seconds)}>
                  {e.label}
                </button>
              ))}
            </div>
          </div>

          <button type="button" className="primary" onClick={() => generate()}>Generuj</button>
          {errors.map((e) => <div className="err" key={e}>{e}</div>)}
        </section>

        <section>
          {!result ? (
            <div className="empty">
              <div>
                <h3>No token yet</h3>
                <p>Fill in credentials and user_info, then press Generuj. init_data will appear here ready to copy.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="card status">
                <span className={`dot ${valid ? 'ok' : 'dead'}`} />
                <div className="status-main">
                  <b>{valid ? 'Token valid' : 'Token expired'}</b>
                  <div className="hint mono">
                    {String((result.init as { partner_id: string }).partner_id)} · {String((result.init as { server: string }).server)} · {(result.init as { isDev: boolean }).isDev ? 'dev' : 'prod'} · exp {result.exp}
                  </div>
                </div>
                <span className="mono countdown">{mmss(Math.max(remaining, 0))}</span>
                <button type="button" className="mini" onClick={() => generate()}>Regenerate</button>
              </div>

              <div className="card pad">
                <div className="label-row">
                  <h2 className="label">jwt_token</h2>
                  <CopyButton text={result.jwt} />
                </div>
                <div className="jwt mono">
                  <span className="c-h">{h}</span>.<span className="c-p">{p}</span>.<span className="c-s">{s}</span>
                </div>
                <div className="legend">
                  <span><i className="c-h-bg" />header</span>
                  <span><i className="c-p-bg" />payload</span>
                  <span><i className="c-s-bg" />signature</span>
                </div>
              </div>

              <div className="code">
                <div className="code-bar">
                  <div className="tabs">
                    {(['init_data', 'user_info', 'Web component', 'JS snippet'] as const).map((t) => (
                      <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
                    ))}
                  </div>
                  <CopyButton text={panel} className="dark" />
                </div>
                <pre className="mono">{panel}</pre>
              </div>

              <button type="button" className="primary secondary" onClick={() => {
                if (!preview) generate() // opening always starts from the current form
                setPreview(!preview)
              }}>
                {preview ? 'Close EUD preview' : 'Open EUD preview'}
              </button>
              <label className="hint height">
                Preview height (px)
                <input type="number" min={100} step={50} className="mono" value={height} onChange={(e) => setHeight(Math.max(100, Number(e.target.value) || 720))} />
              </label>
              {preview && launched && (!launched.local && (launched.init as Init).isDev ? <WcPreview key={run} init={launched.init as Init} height={height} /> : <iframe key={run} className="preview" style={{ height }} title="EUD preview" srcDoc={previewDoc(launched.init as Init, launched.local)} />)}
            </>
          )}
        </section>
      </main>
    </>
  )
}
