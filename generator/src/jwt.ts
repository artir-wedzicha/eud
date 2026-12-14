const enc = new TextEncoder()

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const part = (obj: object) => b64url(enc.encode(JSON.stringify(obj)))

export async function signJwt(payload: object, apiKey: string): Promise<string> {
  const data = `${part({ alg: 'HS256', typ: 'JWT' })}.${part(payload)}`
  const key = await crypto.subtle.importKey('raw', enc.encode(apiKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data))
  return `${data}.${b64url(new Uint8Array(sig))}`
}
