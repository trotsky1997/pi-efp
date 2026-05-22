import { MindboxClient } from './mindbox.js'
import type { EditPair, EditResult, EfpForwarderOptions, ExecResult, ProcessRequest, ProcessResult } from './types.js'

type BashResp = { stdout?: string; stderr?: string; exit_code?: number; return_code?: number }
type ReadResp = { content?: string }
type EditResp = { replacements?: number; applied?: number; total?: number }
type LsResp = { entries?: Array<{ name: string; kind?: string; size?: number }> }
type GrepResp = { matches?: Array<{ path: string; line: number; text: string }>; files?: string[]; counts?: Array<[string, number]> }
type FindResp = { paths?: string[] }

export class EfpForwarder {
  readonly client: MindboxClient
  readonly bashTimeoutSec: number

  constructor(options: EfpForwarderOptions | MindboxClient) {
    if (options instanceof MindboxClient) { this.client = options; this.bashTimeoutSec = 30 }
    else { this.client = new MindboxClient(options); this.bashTimeoutSec = options.bashTimeoutSec ?? 30 }
  }

  ensureSession(): Promise<string> { return this.client.ensureSession() }

  async bash(command: string, timeout_sec?: number | null): Promise<ExecResult> {
    const r = await this.client.tool<BashResp>('bash', { command, timeout: timeout_sec ?? this.bashTimeoutSec })
    return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', return_code: r.return_code ?? r.exit_code ?? 0 }
  }

  async ls(path = '.'): Promise<ExecResult> {
    const r = await this.client.tool<LsResp>('ls', { path })
    const lines = (r.entries ?? []).map(e => `${e.name}${e.kind === 'dir' ? '/' : ''}${typeof e.size === 'number' ? `\t${e.size}` : ''}`)
    return { stdout: lines.join('\n') + (lines.length ? '\n' : ''), stderr: '', return_code: 0 }
  }

  async grep(pattern: string, opts: { path?: string; glob?: string; ignore_case?: boolean; literal?: boolean; context?: number; limit?: number } = {}): Promise<[ExecResult, string]> {
    const r = await this.client.tool<GrepResp>('grep', { pattern, path: opts.path ?? '.', glob: opts.glob, ignoreCase: opts.ignore_case ?? false, literal: opts.literal ?? false, context: opts.context ?? 0, limit: opts.limit })
    const lines = r.matches?.length ? r.matches.map(m => `${m.path}:${m.line}:${m.text}`) : r.files?.length ? r.files : r.counts?.map(([p, c]) => `${p}:${c}`) ?? []
    const stdout = lines.join('\n') + (lines.length ? '\n' : '')
    return [{ stdout, stderr: '', return_code: 0 }, stdout]
  }

  async find(pattern: string, opts: { path?: string; limit?: number } = {}): Promise<ExecResult> {
    const r = await this.client.tool<FindResp>('find', { pattern, path: opts.path ?? '.', limit: opts.limit })
    const paths = r.paths ?? []
    return { stdout: paths.join('\n') + (paths.length ? '\n' : ''), stderr: '', return_code: 0 }
  }

  async read(path: string, opts: { offset?: number; limit?: number } = {}): Promise<string> {
    const payload: Record<string, unknown> = { path, offset: Math.max(1, Math.floor(opts.offset ?? 1)) }
    if (opts.limit !== undefined) payload.limit = Math.floor(opts.limit)
    const r = await this.client.tool<ReadResp>('read', payload)
    return r.content ?? ''
  }

  async write(path: string, content: string): Promise<void> { await this.client.tool('write', { path, content }) }

  async edit(path: string, edits: EditPair[]): Promise<EditResult> {
    const filtered = edits.filter(e => e.oldText.length > 0)
    if (filtered.length === 0) return { applied: 0, total: edits.length }
    let content = await this.read(path)
    let applied = 0
    for (const edit of filtered) {
      const index = content.indexOf(edit.oldText)
      if (index < 0) continue
      content = content.slice(0, index) + edit.newText + content.slice(index + edit.oldText.length)
      applied++
    }
    if (applied > 0) await this.write(path, content)
    return { applied, total: edits.length }
  }

  async editNative(path: string, edits: EditPair[]): Promise<EditResult> {
    const r = await this.client.tool<EditResp>('edit', { path, edits })
    return { applied: r.applied ?? r.replacements ?? 0, total: r.total ?? edits.length }
  }

  async process(action: ProcessRequest['action'], request: Omit<ProcessRequest, 'action'> = {}): Promise<ProcessResult> {
    return this.client.tool<ProcessResult>('process', { ...request, action })
  }
}

export { MindboxClient, MindboxHttpError } from './mindbox.js'
export type { EditPair, EditResult, ExecResult, ProcessRequest, ProcessResult } from './types.js'
