import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EfpForwarder } from './efp.js'

function mockFetch(handler: (url: string, init: RequestInit) => { status?: number; body?: unknown }) {
  const calls: Array<{ url: string; body: unknown }> = []
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, body })
    const resp = handler(url, init ?? {})
    return new Response(resp.body === undefined ? '' : JSON.stringify(resp.body), { status: resp.status ?? 200, headers: { 'content-type': 'application/json' } })
  }
  return { fetchImpl: fetchImpl as typeof fetch, calls }
}

describe('EfpForwarder', () => {
  it('creates a Mindbox session on demand and routes bash', async () => {
    const mock = mockFetch(url => url.endsWith('/v2/sessions') ? { body: { session_id: 's1' } } : { body: { stdout: 'ok\n', stderr: '', exit_code: 0 } })
    const fwd = new EfpForwarder({ baseUrl: 'http://mindbox/', template: 'tools-default', fetchImpl: mock.fetchImpl })
    assert.deepEqual(await fwd.bash('echo ok'), { stdout: 'ok\n', stderr: '', return_code: 0 })
    assert.deepEqual(mock.calls.map(c => c.body), [{ template: 'tools-default' }, { command: 'echo ok', timeout: 30 }])
  })
  it('implements EFP edit as read -> memory -> write', async () => {
    const mock = mockFetch(url => url.endsWith('/tools/read') ? { body: { content: 'a b a', bytes: 5 } } : { body: { bytes: 5 } })
    const fwd = new EfpForwarder({ baseUrl: 'http://mindbox', sessionId: 's1', fetchImpl: mock.fetchImpl })
    assert.deepEqual(await fwd.edit('x.txt', [{ oldText: 'a', newText: 'A' }, { oldText: '', newText: 'skip' }, { oldText: 'z', newText: 'Z' }]), { applied: 1, total: 3 })
    assert.deepEqual(mock.calls[1].body, { path: 'x.txt', content: 'A b a' })
  })
  it('routes process payloads to process tool', async () => {
    const mock = mockFetch(() => ({ body: { process_id: 'p1', running: true } }))
    const fwd = new EfpForwarder({ baseUrl: 'http://mindbox', sessionId: 's1', fetchImpl: mock.fetchImpl })
    assert.deepEqual(await fwd.process('start', { command: 'cat' }), { process_id: 'p1', running: true })
    assert.equal(mock.calls[0].url, 'http://mindbox/v2/sessions/s1/tools/process')
  })
})
