import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { signJwt } from './jwt.ts'

test('signature matches node HMAC-SHA256 and payload round-trips (incl. unicode)', async () => {
  const payload = { member_id: 'zażółć@x.com', exp: 1830297600 }
  const jwt = await signJwt(payload, 'secret')
  const [h, p, s] = jwt.split('.')
  assert.equal(s, createHmac('sha256', 'secret').update(`${h}.${p}`).digest('base64url'))
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url').toString()), payload)
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'HS256', typ: 'JWT' })
})
