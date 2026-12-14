import { useEffect, useState } from 'react'
import accounts from './accounts.json'
import { signJwt } from './jwt'

type Row = { key: string; value: string }
type Mode = 'fields' | 'json'
type Result = { jwt: string; init: object; userInfo: object; exp: number }

const EXPIRIES = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '24h', seconds: 86400 },
]
const CUSTOM = 'Custom'
const first = accounts[0]
// same loader the legacy pages use (iframe_staging.html); it derives the app origin from its own src
const LOADER = 'https://cdn.zinrelo.com/js/all.js'
const previewDoc = (init: object) =>
  `<!doctype html><body><script src="${LOADER}"></script><script>window._zrl=window._zrl||[];_zrl.push(['init',${JSON.stringify(init).replace(/</g, '\\u003c')}]);</script></body>`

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
  const [account, setAccount] = useState(first.name)
  const [partnerId, setPartnerId] = useState(first.partner_id)
  const [apiKey, setApiKey] = useState(first.api_key)
  const [server, setServer] = useState(first.server)
  const [isDev, setIsDev] = useState(false)
  const [showKey, setShowKey] = useState(false)

  const [mode, setMode] = useState<Mode>('fields')
  const [rows, setRows] = useState<Row[]>([
    { key: 'member_id', value: 'artur.wedzicha@trueloyal.com' },
    { key: 'sub', value: '691465cca4f205b86b92e6fd' },
  ])
  const [jsonText, setJsonText] = useState('')
  const [expiry, setExpiry] = useState(3600)

  const [errors, setErrors] = useState<string[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const [tab, setTab] = useState<'init_data' | 'user_info' | 'JS snippet'>('init_data')
  const [preview, setPreview] = useState(false)
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    if (!result) return
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [result])

  const jsonError = mode === 'json' ? parseJson(jsonText).error : undefined

  const pickAccount = (name: string) => {
    setAccount(name)
    const a = accounts.find((x) => x.name === name)
    if (!a) return
    setPartnerId(a.partner_id)
    setApiKey(a.api_key)
    setServer(a.server)
  }
  // any manual edit of a credential flips the picker to Custom
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v)
    setAccount(CUSTOM)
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

  const generate = async () => {
    const errs: string[] = []
    if (!partnerId.trim()) errs.push('partner_id is required')
    if (!apiKey) errs.push('api_key is required')
    let userInfo: object = {}
    if (mode === 'json') {
      const { value, error } = parseJson(jsonText)
      if (error) errs.push(`user_info: ${error}`)
      else userInfo = value!
    } else userInfo = rowsToObject(rows)
    setErrors(errs)
    if (errs.length) return

    const exp = Math.floor(Date.now() / 1000) + expiry
    const jwt = await signJwt({ ...userInfo, exp }, apiKey)
    setNow(Math.floor(Date.now() / 1000))
    setResult({
      jwt,
      exp,
      userInfo: { ...userInfo, exp },
      init: { partner_id: partnerId.trim(), jwt_token: jwt, version: 'v2', server, isDev },
    })
  }

  const remaining = result ? result.exp - now : 0
  const valid = remaining > 0
  const [h, p, s] = result ? result.jwt.split('.') : []
  const pretty = (o: object) => JSON.stringify(o, null, 2)
  const panel = result
    ? {
        init_data: pretty(result.init),
        user_info: pretty(result.userInfo),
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
          <h2 className="label">Account</h2>
          <div className="chips">
            {[...accounts.map((a) => a.name), CUSTOM].map((name) => (
              <button key={name} type="button" className={`chip ${account === name ? 'on' : ''}`} onClick={() => pickAccount(name)}>
                {name}
              </button>
            ))}
          </div>

          <h2 className="label">Credentials</h2>
          <div className="card">
            <label className="field">
              <span>partner_id</span>
              <input className="mono" value={partnerId} onChange={(e) => edit(setPartnerId)(e.target.value)} />
            </label>
            <label className="field">
              <span>api_key</span>
              <div className="with-action">
                <input className="mono" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => edit(setApiKey)(e.target.value)} />
                <button type="button" className="mini" onClick={() => setShowKey(!showKey)}>{showKey ? 'Hide' : 'Show'}</button>
              </div>
            </label>
            <label className="field">
              <span>server</span>
              <input className="mono" value={server} onChange={(e) => edit(setServer)(e.target.value)} />
            </label>
            <label className="field toggle-row">
              <div>
                <div className="toggle-title">isDev</div>
                <span>Use the development environment</span>
              </div>
              <input type="checkbox" className="switch" checked={isDev} onChange={(e) => setIsDev(e.target.checked)} />
            </label>
          </div>

          <div className="label-row">
            <h2 className="label">user_info</h2>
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

          <button type="button" className="primary" onClick={generate}>Generuj</button>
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
                    {String((result.init as { partner_id: string }).partner_id)} · {server} · {isDev ? 'dev' : 'prod'} · exp {result.exp}
                  </div>
                </div>
                <span className="mono countdown">{mmss(Math.max(remaining, 0))}</span>
                <button type="button" className="mini" onClick={generate}>Regenerate</button>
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
                    {(['init_data', 'user_info', 'JS snippet'] as const).map((t) => (
                      <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
                    ))}
                  </div>
                  <CopyButton text={panel} className="dark" />
                </div>
                <pre className="mono">{panel}</pre>
              </div>

              <button type="button" className="primary secondary" onClick={() => setPreview(!preview)}>
                {preview ? 'Close EUD preview' : 'Open EUD preview'}
              </button>
              {preview && <iframe key={result.jwt} className="preview" title="EUD preview" srcDoc={previewDoc(result.init)} />}
            </>
          )}
        </section>
      </main>
    </>
  )
}
