#!/usr/bin/env node
import { EfpForwarder } from './efp.js'
import { runPiWithEfp } from './launcher.js'
import type { CliOptions, ProcessRequest } from './types.js'

function usage(): string { return `pi-efp - EFP bridge for Pi and Mindbox

Usage:
  pi-efp run [options] [-- <pi args>]
  pi-efp session [options]
  pi-efp tool <name> <json-payload> [options]
  pi-efp bash <command> [options]
  pi-efp read <path> [offset] [limit] [options]
  pi-efp write <path> <content> [options]
  pi-efp process <json-payload> [options]

Options:
      --mindbox-url <url>   Mindbox base URL
      --session-id <id>     Existing Mindbox session id
      --template <name>     Template for auto-created session
      --pi-command <cmd>    Pi command for run mode
      --process             Expose process tool
      --dry-run             Prepare and print launch JSON without spawning Pi
      --print-env           Include env in dry-run output
      --json                Print raw JSON for command wrappers
` }

function parseArgs(argv: string[]): CliOptions & { rest: string[]; piArgs: string[] } {
  const opts: CliOptions & { rest: string[]; piArgs: string[] } = { json: false, rest: [], piArgs: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') { process.stdout.write(usage()); process.exit(0) }
    else if (arg === '--') { opts.piArgs = argv.slice(i + 1); break }
    else if (arg === '--mindbox-url' && argv[i + 1]) opts.baseUrl = argv[++i]
    else if (arg === '--session-id' && argv[i + 1]) opts.sessionId = argv[++i]
    else if (arg === '--template' && argv[i + 1]) opts.template = argv[++i]
    else if (arg === '--pi-command' && argv[i + 1]) opts.piCommand = argv[++i]
    else if (arg === '--process') opts.processExposed = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--print-env') opts.printEnv = true
    else if (arg === '--json') opts.json = true
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`)
    else { opts.rest = argv.slice(i); break }
  }
  return opts
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2))
  const [command, ...args] = opts.rest
  const baseUrl = opts.baseUrl ?? process.env.PI_EFP_MINDBOX_URL ?? process.env.MINDBOX_URL ?? 'http://127.0.0.1:8000'
  const sessionId = opts.sessionId ?? process.env.PI_EFP_SESSION_ID ?? process.env.MINDBOX_SESSION_ID
  const template = opts.template ?? process.env.PI_EFP_TEMPLATE ?? process.env.MINDBOX_TEMPLATE ?? 'tools-default'
  if (!command) { process.stdout.write(usage()); return }
  if (command === 'run') { process.exit(await runPiWithEfp({ baseUrl, sessionId, template, piCommand: opts.piCommand, piArgs: opts.piArgs.length ? opts.piArgs : args, exposeProcessTool: opts.processExposed, dryRun: opts.dryRun, printEnv: opts.printEnv })) }
  const f = new EfpForwarder({ baseUrl, sessionId, template, processExposed: opts.processExposed ?? false })
  if (command === 'session') print({ session_id: await f.ensureSession() }, true)
  else if (command === 'tool') { const [name, payload = '{}'] = args; if (!name) throw new Error('tool name is required'); print(await f.client.tool(name, JSON.parse(payload)), true) }
  else if (command === 'bash') print(await f.bash(args.join(' ')), opts.json ?? false)
  else if (command === 'read') { const [path, off, lim] = args; if (!path) throw new Error('read path is required'); process.stdout.write(await f.read(path, { offset: off ? Number(off) : undefined, limit: lim ? Number(lim) : undefined })) }
  else if (command === 'write') { const [path, ...parts] = args; if (!path) throw new Error('write path is required'); const content = parts.join(' '); await f.write(path, content); print({ ok: true, bytes: content.length }, opts.json ?? false) }
  else if (command === 'process') { const payload = JSON.parse(args[0] ?? '{}') as ProcessRequest; const { action, ...rest } = payload; if (!action) throw new Error('process payload requires action'); print(await f.process(action, rest), true) }
  else throw new Error(`Unknown command: ${command}`)
}
function print(value: unknown, json: boolean): void { process.stdout.write((json || typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)) + '\n') }
main().catch(err => { process.stderr.write(`pi-efp: ${err instanceof Error ? err.message : String(err)}\n`); process.exit(1) })
