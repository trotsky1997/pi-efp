import type { EfpForwarderOptions } from './types.js'
import { createEfpToolDefinitions } from './tools.js'

export type ExtensionAPI = { registerTool(tool: unknown): void }
export type PiEfpExtensionOptions = Partial<EfpForwarderOptions> & { exposeProcessTool?: boolean }

export default function piEfpExtension(pi: ExtensionAPI, options: PiEfpExtensionOptions = {}): void {
  const baseUrl = options.baseUrl ?? process.env.PI_EFP_MINDBOX_URL ?? process.env.MINDBOX_URL ?? 'http://127.0.0.1:8000'
  const sessionId = options.sessionId ?? process.env.PI_EFP_SESSION_ID ?? process.env.MINDBOX_SESSION_ID
  const template = options.template ?? process.env.PI_EFP_TEMPLATE ?? process.env.MINDBOX_TEMPLATE ?? 'tools-default'
  const exposeProcessTool = options.exposeProcessTool ?? isTruthy(process.env.PI_EFP_EXPOSE_PROCESS)
  for (const tool of createEfpToolDefinitions({ baseUrl, sessionId, template, processExposed: exposeProcessTool, exposeProcessTool, bashTimeoutSec: options.bashTimeoutSec, createSession: options.createSession })) pi.registerTool(tool)
}

function isTruthy(value: string | undefined): boolean { return value === '1' || value === 'true' || value === 'yes' }
export { createEfpToolDefinitions } from './tools.js'
export { EfpForwarder, MindboxClient, MindboxHttpError } from './efp.js'
export type { EfpForwarderOptions, ExecResult, ProcessRequest, ProcessResult } from './types.js'
