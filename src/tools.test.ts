import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEfpToolDefinitions } from './tools.js'

function mockFetch(handler: (url: string, body: unknown) => unknown) {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    return new Response(JSON.stringify(handler(String(input), body)), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
}

describe('createEfpToolDefinitions', () => {
  it('creates seven model-facing tools by default', () => {
    const tools = createEfpToolDefinitions({ baseUrl: 'http://mindbox', sessionId: 's1', fetchImpl: mockFetch(() => ({})) })
    assert.deepEqual(tools.map(t => t.name), ['read', 'write', 'edit', 'bash', 'ls', 'grep', 'find'])
  })
  it('adds process only by explicit opt-in', () => {
    const tools = createEfpToolDefinitions({ baseUrl: 'http://mindbox', sessionId: 's1', exposeProcessTool: true, fetchImpl: mockFetch(() => ({})) })
    assert.ok(tools.some(t => t.name === 'process'))
  })
  it('tool execution returns Pi-shaped text content', async () => {
    const tools = createEfpToolDefinitions({ baseUrl: 'http://mindbox', sessionId: 's1', fetchImpl: mockFetch(url => url.endsWith('/tools/bash') ? { stdout: 'hi\n', stderr: '', exit_code: 0 } : {}) })
    const bash = tools.find(t => t.name === 'bash')!
    const result = await bash.execute('call-1', { command: 'echo hi' })
    assert.deepEqual(result.content, [{ type: 'text', text: 'hi\n' }])
  })
})
