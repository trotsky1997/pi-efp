import type { MindboxClientOptions } from './types.js'
import { normalizeBaseUrl } from './utils.js'

type SessionCreateResponse = { session_id?: string; sessionId?: string; cwd?: string }

export class MindboxHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message)
    this.name = 'MindboxHttpError'
  }
}

export class MindboxClient {
  readonly baseUrl: string
  readonly template: string | undefined
  readonly processExposed: boolean
  private readonly fetchImpl: typeof fetch
  private _sessionId: string | undefined
  private readonly createSessionOnDemand: boolean

  constructor(options: MindboxClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.template = options.template
    this.processExposed = options.processExposed ?? false
    this.fetchImpl = options.fetchImpl ?? fetch
    this._sessionId = options.sessionId
    this.createSessionOnDemand = options.createSession ?? !options.sessionId
  }

  get sessionId(): string | undefined { return this._sessionId }

  async ensureSession(): Promise<string> {
    if (this._sessionId) return this._sessionId
    if (!this.createSessionOnDemand) throw new Error('No Mindbox session_id configured')
    const body: Record<string, string> = {}
    if (this.template) body.template = this.template
    const created = await this.request<SessionCreateResponse>('/v2/sessions', body)
    const sid = created.session_id ?? created.sessionId
    if (!sid) throw new Error('Mindbox create session response did not contain session_id')
    this._sessionId = sid
    return sid
  }

  async tool<T>(name: string, payload: unknown): Promise<T> {
    const sid = await this.ensureSession()
    return this.request<T>(`/v2/sessions/${encodeURIComponent(sid)}/tools/${encodeURIComponent(name)}`, payload)
  }

  async deleteSession(): Promise<void> {
    if (!this._sessionId) return
    const sid = this._sessionId
    const response = await this.fetchImpl(`${this.baseUrl}/v2/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) {
      const body = await response.text()
      throw new MindboxHttpError(`Mindbox DELETE /v2/sessions/${sid} failed: ${response.status} ${body}`, response.status, body)
    }
    this._sessionId = undefined
  }

  private async request<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {})
    })
    const text = await response.text()
    if (!response.ok) throw new MindboxHttpError(`Mindbox ${path} failed: ${response.status} ${text}`, response.status, text)
    if (!text) return undefined as T
    return JSON.parse(text) as T
  }
}
