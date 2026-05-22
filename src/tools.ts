import { Type } from 'typebox'
import { EfpForwarder } from './efp.js'
import type { EfpForwarderOptions, PiToolDefinition, ProcessRequest, ToolResult } from './types.js'
import { errorText, isObject, optionalPositiveInteger, optionalPositiveNumber, requireString, stringList, stringRecord, textResult } from './utils.js'

export type EfpToolOptions = EfpForwarderOptions & { exposeProcessTool?: boolean }

const readSchema = Type.Object({ path: Type.String(), offset: Type.Optional(Type.Number()), limit: Type.Optional(Type.Number()) })
const writeSchema = Type.Object({ path: Type.String(), content: Type.String() })
const editSchema = Type.Object({ path: Type.String(), edits: Type.Array(Type.Object({ oldText: Type.String(), newText: Type.String() })) })
const bashSchema = Type.Object({ command: Type.String(), timeout: Type.Optional(Type.Number()) })
const lsSchema = Type.Object({ path: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()) })
const grepSchema = Type.Object({ pattern: Type.String(), path: Type.Optional(Type.String()), glob: Type.Optional(Type.String()), ignoreCase: Type.Optional(Type.Boolean()), literal: Type.Optional(Type.Boolean()), context: Type.Optional(Type.Number()), limit: Type.Optional(Type.Number()) })
const findSchema = Type.Object({ pattern: Type.String(), path: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()) })
const processSchema = Type.Object({ action: Type.String(), process_id: Type.Optional(Type.String()), command: Type.Optional(Type.String()), args: Type.Optional(Type.Array(Type.String())), cwd: Type.Optional(Type.String()), env: Type.Optional(Type.Record(Type.String(), Type.String())), input: Type.Optional(Type.String()), encoding: Type.Optional(Type.String()), eof: Type.Optional(Type.Boolean()), signal: Type.Optional(Type.String()), timeout_sec: Type.Optional(Type.Number()), max_bytes: Type.Optional(Type.Number()) })

export function createEfpToolDefinitions(options: EfpToolOptions | EfpForwarder): PiToolDefinition[] {
  const f = options instanceof EfpForwarder ? options : new EfpForwarder(options)
  const tools: PiToolDefinition[] = [
    { name: 'read', label: 'read', description: 'Read a file inside the Mindbox sandbox.', promptSnippet: 'Read remote sandbox files', parameters: readSchema, async execute(_id, params) { const p = objectParams(params); return textResult(await f.read(requireString(p.path, 'path'), { offset: optionalPositiveInteger(p.offset, 'offset'), limit: optionalPositiveInteger(p.limit, 'limit') })) } },
    { name: 'write', label: 'write', description: 'Write a file inside the Mindbox sandbox.', promptSnippet: 'Write remote sandbox files', parameters: writeSchema, executionMode: 'sequential', async execute(_id, params) { const p = objectParams(params); const path = requireString(p.path, 'path'); const content = requireString(p.content, 'content'); await f.write(path, content); return textResult(`Successfully wrote ${content.length} bytes to ${path}`) } },
    { name: 'edit', label: 'edit', description: 'Edit a file inside the Mindbox sandbox using exact replacements.', promptSnippet: 'Edit remote sandbox files', parameters: editSchema, executionMode: 'sequential', async execute(_id, params) { const p = objectParams(params); const raw = Array.isArray(p.edits) ? p.edits : []; const edits = raw.filter(isObject).map(e => ({ oldText: requireString(e.oldText, 'oldText'), newText: requireString(e.newText, 'newText') })); const result = await f.edit(requireString(p.path, 'path'), edits); return textResult(`Applied ${result.applied}/${result.total} edits`, result) } },
    { name: 'bash', label: 'bash', description: 'Run a completed bash command inside the Mindbox sandbox.', promptSnippet: 'Run remote sandbox shell commands', parameters: bashSchema, async execute(_id, params) { const p = objectParams(params); const r = await f.bash(requireString(p.command, 'command'), optionalPositiveNumber(p.timeout, 'timeout')); return textResult(formatExec(r.stdout, r.stderr, r.return_code), r) } },
    { name: 'ls', label: 'ls', description: 'List files inside the Mindbox sandbox.', promptSnippet: 'List remote sandbox directories', parameters: lsSchema, async execute(_id, params) { const p = objectParams(params); const r = await f.ls(typeof p.path === 'string' ? p.path : '.'); return textResult(r.stdout || '(empty directory)', r) } },
    { name: 'grep', label: 'grep', description: 'Search files inside the Mindbox sandbox.', promptSnippet: 'Search remote sandbox files', parameters: grepSchema, async execute(_id, params) { const p = objectParams(params); const [r, out] = await f.grep(requireString(p.pattern, 'pattern'), { path: typeof p.path === 'string' ? p.path : '.', glob: typeof p.glob === 'string' ? p.glob : undefined, ignore_case: p.ignoreCase === true, literal: p.literal === true, context: optionalPositiveInteger(p.context, 'context'), limit: optionalPositiveInteger(p.limit, 'limit') }); return textResult(out || 'No matches found', r) } },
    { name: 'find', label: 'find', description: 'Find files inside the Mindbox sandbox.', promptSnippet: 'Find remote sandbox files', parameters: findSchema, async execute(_id, params) { const p = objectParams(params); const r = await f.find(requireString(p.pattern, 'pattern'), { path: typeof p.path === 'string' ? p.path : '.', limit: optionalPositiveInteger(p.limit, 'limit') }); return textResult(r.stdout || 'No files found matching pattern', r) } }
  ]
  const exposeProcess = !(options instanceof EfpForwarder) && options.exposeProcessTool === true
  if (exposeProcess) tools.push(createProcessTool(f))
  return tools.map(wrapErrors)
}

function createProcessTool(f: EfpForwarder): PiToolDefinition {
  return { name: 'process', label: 'process', description: 'Trusted-only persistent process control inside Mindbox. Not exposed by default.', parameters: processSchema, executionMode: 'sequential', async execute(_id, params) { const p = objectParams(params); const action = requireString(p.action, 'action') as ProcessRequest['action']; if (!['start', 'write', 'read', 'signal', 'wait', 'stop', 'list'].includes(action)) throw new Error(`Unknown process action: ${action}`); const r = await f.process(action, { process_id: typeof p.process_id === 'string' ? p.process_id : undefined, command: typeof p.command === 'string' ? p.command : undefined, args: stringList(p.args), cwd: typeof p.cwd === 'string' ? p.cwd : undefined, env: stringRecord(p.env), input: typeof p.input === 'string' ? p.input : undefined, encoding: p.encoding === 'base64' ? 'base64' : 'utf-8', eof: p.eof === true, signal: typeof p.signal === 'string' ? p.signal : undefined, timeout_sec: optionalPositiveNumber(p.timeout_sec, 'timeout_sec'), max_bytes: optionalPositiveInteger(p.max_bytes, 'max_bytes') }); return textResult(JSON.stringify(r, null, 2), r) } }
}

function objectParams(params: unknown): Record<string, unknown> { if (!isObject(params)) throw new Error('Tool params must be an object'); return params }
function formatExec(stdout: string, stderr: string, code: number): string { let text = stdout || ''; if (stderr) text += `${text && !text.endsWith('\n') ? '\n' : ''}${stderr}`; if (!text) return `(exit ${code})`; if (code !== 0) text += `${text.endsWith('\n') ? '' : '\n'}[exit ${code}]`; return text }
function wrapErrors(tool: PiToolDefinition): PiToolDefinition { return { ...tool, async execute(id, params, signal, onUpdate, ctx): Promise<ToolResult> { try { return await tool.execute(id, params, signal, onUpdate, ctx) } catch (e) { return { content: [{ type: 'text', text: errorText(e) }], isError: true } } } } }
