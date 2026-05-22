export type ExecResult = { stdout: string; stderr: string; return_code: number }
export type EditPair = { oldText: string; newText: string }
export type EditResult = { applied: number; total: number }
export type ProcessAction = 'start' | 'write' | 'read' | 'signal' | 'wait' | 'stop' | 'list'
export type ProcessEncoding = 'utf-8' | 'base64'
export type ProcessRequest = { action: ProcessAction; process_id?: string; command?: string; args?: string[]; cwd?: string; env?: Record<string,string>; input?: string; encoding?: ProcessEncoding; eof?: boolean; signal?: string; timeout_sec?: number; max_bytes?: number }
export type ProcessSummary = { process_id: string; command?: string; running?: boolean; exit_code?: number; signal?: number; started_at?: string; started_at_secs_ago?: number }
export type ProcessResult = { process_id?: string; running?: boolean; exit_code?: number; signal?: number; stdout?: string; stderr?: string; encoding?: ProcessEncoding; eof_stdout?: boolean; eof_stderr?: boolean; truncated?: boolean; processes?: ProcessSummary[]; [key:string]: unknown }
export type MindboxClientOptions = { baseUrl: string; sessionId?: string; template?: string; fetchImpl?: typeof fetch; createSession?: boolean; processExposed?: boolean }
export type EfpForwarderOptions = MindboxClientOptions & { bashTimeoutSec?: number }
export type ToolResult = { content: Array<{ type: 'text'; text: string }>; details?: unknown; isError?: boolean }
export type PiToolDefinition = { name: string; label: string; description: string; promptSnippet?: string; promptGuidelines?: string[]; parameters: unknown; executionMode?: 'sequential' | 'parallel'; execute: (toolCallId: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<ToolResult> }
export type CliOptions = { baseUrl?: string; sessionId?: string; template?: string; json?: boolean; processExposed?: boolean; piCommand?: string; dryRun?: boolean; printEnv?: boolean }
