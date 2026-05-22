import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { writeRuntimeExtension } from './launcher.js'

describe('launcher', () => {
  it('writes a runtime extension pinned to the Mindbox session', () => {
    const path = writeRuntimeExtension({ baseUrl: 'http://mindbox', sessionId: 's1', template: 'tools-default', exposeProcessTool: false })
    const text = readFileSync(path, 'utf8')
    assert.match(text, /piEfp\(pi/)
    assert.match(text, /"http:\/\/mindbox"/)
    assert.match(text, /"s1"/)
    assert.match(text, /createSession: false/)
  })
})
