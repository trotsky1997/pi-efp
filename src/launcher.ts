import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { EfpForwarder } from './efp.js'

export type RunLaunchOptions = { baseUrl: string; sessionId?: string; template?: string; piCommand?: string; piArgs?: string[]; cwd?: string; exposeProcessTool?: boolean; printEnv?: boolean; dryRun?: boolean }
export type PreparedRunLaunch = { sessionId: string; extensionPath: string; piCommand: string; piArgs: string[]; cwd: string; env: NodeJS.ProcessEnv }

export async function prepareRunLaunch(options: RunLaunchOptions): Promise<PreparedRunLaunch> {
  const forwarder = new EfpForwarder({ baseUrl: options.baseUrl, sessionId: options.sessionId, template: options.template, processExposed: options.exposeProcessTool ?? false })
  const sessionId = await forwarder.ensureSession()
  const cwd = resolve(options.cwd ?? process.cwd())
  const extensionPath = writeRuntimeExtension({ baseUrl: options.baseUrl, sessionId, template: options.template, exposeProcessTool: options.exposeProcessTool ?? false })
  const piCommand = options.piCommand ?? process.env.PI_EFP_PI_COMMAND ?? 'pi'
  const piArgs = [...(options.piArgs ?? []), '-e', extensionPath]
  const env: NodeJS.ProcessEnv = { ...process.env, PI_EFP_MINDBOX_URL: options.baseUrl, PI_EFP_SESSION_ID: sessionId, PI_EFP_TEMPLATE: options.template, PI_EFP_EXPOSE_PROCESS: options.exposeProcessTool ? '1' : undefined }
  return { sessionId, extensionPath, piCommand, piArgs, cwd, env }
}

export async function runPiWithEfp(options: RunLaunchOptions): Promise<number> {
  const launch = await prepareRunLaunch(options)
  if (options.dryRun) {
    const printable: Record<string, unknown> = { sessionId: launch.sessionId, extensionPath: launch.extensionPath, piCommand: launch.piCommand, piArgs: launch.piArgs, cwd: launch.cwd }
    if (options.printEnv) printable.env = Object.fromEntries(Object.entries(launch.env).filter(([, value]) => value !== undefined))
    else printable.envKeys = Object.keys(launch.env).sort()
    process.stdout.write(JSON.stringify(printable, null, 2) + '\n')
    return 0
  }
  return new Promise<number>((resolveCode, reject) => {
    const { cmd, args } = commandAndArgs(launch.piCommand, launch.piArgs)
    const child = spawn(cmd, args, { cwd: launch.cwd, env: launch.env, stdio: 'inherit', shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd) })
    child.on('error', reject)
    child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); resolveCode(code ?? 0) })
  })
}

export function writeRuntimeExtension(options: { baseUrl: string; sessionId: string; template?: string; exposeProcessTool: boolean }): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-efp-'))
  const extensionPath = join(dir, 'pi-efp-extension.mjs')
  const extensionModule = resolveExtensionModuleUrl()
  const source = `import piEfp from ${JSON.stringify(extensionModule)}\n\nexport default function(pi) {\n  piEfp(pi, {\n    baseUrl: ${JSON.stringify(options.baseUrl)},\n    sessionId: ${JSON.stringify(options.sessionId)},\n    template: ${JSON.stringify(options.template)},\n    exposeProcessTool: ${JSON.stringify(options.exposeProcessTool)},\n    processExposed: ${JSON.stringify(options.exposeProcessTool)},\n    createSession: false\n  })\n}\n`
  writeFileSync(extensionPath, source, 'utf8')
  return extensionPath
}

function resolveExtensionModuleUrl(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const built = resolve(here, 'extension.js')
  if (existsSync(built)) return pathToFileURL(built).href
  const source = resolve(here, 'extension.ts')
  if (existsSync(source)) return pathToFileURL(source).href
  return 'pi-efp/extension'
}
function commandAndArgs(command: string, args: string[]): { cmd: string; args: string[] } { const hasPathSeparator = command.includes('/') || command.includes('\\'); if (hasPathSeparator) { const resolved = resolve(command); if (resolved.endsWith('.js')) return { cmd: process.execPath, args: [resolved, ...args] }; return { cmd: resolved, args } } if (command.endsWith('.js')) return { cmd: process.execPath, args: [command, ...args] }; return { cmd: command, args } }
