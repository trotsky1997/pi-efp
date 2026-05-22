# RFC-0001: Environment Forwarding Protocol (EFP)

```
Status:        Draft
Author:        Di Zhang (and contributors)
Drafted:       2026-05-19
Last updated:  2026-05-20
Discussion:    (TBD on PR review)
Reference impl: unified/agents/env_forwarder.py @ commit 142dcc7 (partial; process pending)
Supersedes:    (none)
Superseded by: (none)
```

## Abstract

This RFC specifies the **Environment Forwarding Protocol (EFP)**: a minimal, backend-neutral API surface for routing coding-agent environment operations into an arbitrary remote execution environment (a Docker container, a cloud sandbox such as e2b / Modal / Daytona / Runloop / Apple Container / GKE / Novita Sandbox, or a local subprocess). The normal agent-facing tools are `bash`, `read`, `write`, `edit`, `ls`, `grep`, and `find`; `process` is a persistent-process capability that is usually driven by the harness or bridge rather than exposed directly to the model.

EFP exists because every coding-agent framework reinvents this layer. The reinvented variants invariably:

1. Conflate "talk to the LLM" with "talk to the sandbox", coupling agent code to one specific backend.
2. Route every tool — including file I/O — through a single shell-execution primitive, paying a base64-here-doc penalty on every `write` and a `sed -n …` round-trip on every `read`, when the backend already exposes native file APIs.
3. Bake shell-command construction (`shlex.quote`, `base64`, here-doc tricks) into agent test assertions, so a one-character change in how the shell command is framed breaks a dozen tests that have nothing to do with semantics.

EFP draws a tight contract: **eight async capabilities, backend-agnostic signatures, three routing families.**

A reference implementation in Python ships at `unified/agents/env_forwarder.py` and is live-validated against `e2b.AsyncSandbox` plus a Novita-hosted GLM-5.1 LLM driving `pi_coding_agent` SDK 0.1.2.

## Motivation

When `unified/agents/pi_sdk_agent.py` was first written, its initial seven env-bridging tools were inline closures, each translating itself into a shell command and calling `BaseEnvironment.exec(...)`:

```python
# write tool (pre-EFP)
b64 = base64.b64encode(content.encode()).decode()
cmd = f"mkdir -p {shlex.quote(parent)} && printf %s {shlex.quote(b64)} | base64 -d > {shlex.quote(path)}"
await environment.exec(cmd, timeout_sec=bash_timeout)
```

That worked. It also burned a four-step shell pipeline (`mkdir` → `printf` → `base64 -d` → redirect) on every write, and tested against assertions like:

```python
assert "base64 -d > '/path/out.txt'" in env.exec.await_args.args[0]
```

— assertions that say nothing about whether a byte landed on disk and break the day someone refactors the heredoc into a `tee`.

Meanwhile Harbor's `BaseEnvironment` already declared `upload_file` and `download_file` abstract methods, and the e2b adapter implemented them as `self._sandbox.files.write(...)` / `.read(...)` — first-class e2b SDK calls. The agent code never reached them.

Extracting the seven tools into a single forwarder seam and switching `read`/`write`/`edit` to native primitives produced three observable wins:

| Metric | Before | After |
|---|---|---|
| Shell hops per `write` | 4 (mkdir → printf → base64 → redirect) | 1 (mkdir for parent only) + 1 native upload |
| Shell hops per `edit` | 4+ (cat → apply → base64 → redirect) | 0 shell hops for I/O; 1 native download + 1 native upload |
| LOC under "tool I/O" | 280 (in agent) | 270 (in forwarder), agent loses 80 |
| Tests | shell-string assertions | "did upload_file get called with this target" assertions |
| Live verification | shell-only path on e2b | native `_sandbox.files.{read,write}` on e2b verified end-to-end |

Completed commands and file-transfer tools still leave one class of backend
work underspecified: long-running processes. MCP stdio servers, language
servers, dev servers, and watch-mode commands need a persistent
stdin/stdout/stderr channel plus cleanup semantics. Running them through `bash`
by backgrounding a command hides process identity, loses stream framing, and
makes cleanup unreliable. EFP therefore defines `process` as a persistent
process capability, separate from one-shot `bash`.

The pattern is general. Any coding-agent harness with the same shape benefits. EFP is the formalisation.

## Terminology

The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**, **SHOULD**, **SHOULD NOT**, **RECOMMENDED**, **MAY**, and **OPTIONAL** in this document are to be interpreted as described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

- **Agent** — code that decides what to do and invokes tools to do it. Usually wraps an LLM; in EFP's eyes it is opaque.
- **Tool** — one of the normal agent-facing capabilities invoked by name: `bash`, `read`, `write`, `edit`, `ls`, `grep`, and `find`. `process` has the same forwarder method and may have a ToolDefinition, but it is a control-plane capability by default and should only become model-callable through explicit opt-in.
- **Environment** (also **sandbox**, **backend**) — a remote or isolated execution context with a filesystem and a shell. EFP makes no assumptions about its implementation.
- **Forwarder** — the EFP-conforming object that translates tool calls into Environment-native operations. Lives between Agent and Environment.
- **Environment primitive** — a method the Environment exposes for one specific operation. EFP uses three families: a shell-execution primitive, a file-transfer pair, and persistent process primitives.
- **Routing** — the decision, for each tool, of which Environment primitive(s) to call.
- **Process** — a long-running program owned by the Forwarder, identified by `process_id`, with explicit stdin, stdout, stderr, wait, signal, and stop operations.

## The Eight-Capability API

A Forwarder **MUST** expose the following eight async methods. Names and parameter shapes are normative. Return types are conceptual; concrete language bindings **MAY** wrap them in language-idiomatic containers.

```
async bash(command: str, timeout_sec: int | None = None)
        → ExecResult{stdout, stderr, return_code}

async ls(path: str = ".")
        → ExecResult

async grep(pattern: str, *, path: str = ".", glob: str | None = None,
           ignore_case: bool = False, literal: bool = False,
           context: int = 0, limit: int | None = None)
        → (ExecResult, possibly_truncated_stdout: str)

async find(pattern: str, *, path: str = ".", limit: int | None = None)
        → ExecResult

async read(path: str, *, offset: int = 1, limit: int | None = None)
        → str

async write(path: str, content: str)
        → None

async edit(path: str, edits: list[{oldText: str, newText: str}])
        → (applied: int, total: int)

async process(action: str, *, process_id: str | None = None,
              command: str | None = None,
              args: list[str] | None = None,
              cwd: str | None = None,
              env: dict[str, str] | None = None,
              input: str | None = None,
              encoding: "utf-8" | "base64" = "utf-8",
              eof: bool = False,
              signal: str | None = None,
              timeout_sec: float | None = None,
              max_bytes: int | None = None)
        → ProcessResult
```

### Parameter conventions (normative)

- `offset` for `read` **MUST** be 1-based. Implementations **SHOULD** clamp values below 1 to 1.
- `limit` for `read` / `grep` / `find` **MUST** be interpreted as "max number of lines / matches / files to return"; `None` means "no limit".
- `path` arguments **MUST** be treated as paths inside the Environment, not on the Forwarder host.
- `bash` `timeout_sec` `None` **MUST** fall back to the Forwarder's configured `bash_timeout_sec`.
- `edit` **MUST** apply each `{oldText, newText}` pair exactly once (first match), skip pairs with empty `oldText`, and return both the applied count and the input count. It **MUST NOT** raise on a missing-match pair.
- `process.action` **MUST** be one of `start`, `write`, `read`, `signal`, `wait`, `stop`, or `list`.
- `process.start` **MUST** return a stable `process_id`. `command` is the executable or shell command requested by the caller; `args` is an argv-style list. Implementations **SHOULD** prefer argv execution when the backend supports it. If an implementation uses shell interpretation, it **MUST** document that behavior.
- `process.write`, `process.read`, `process.signal`, `process.wait`, and `process.stop` **MUST** require `process_id`.
- `process.write` sends `input` to process stdin. `encoding = "utf-8"` means `input` is the exact decoded JSON string content; implementations MUST NOT append separators, shell escaping, or extra newlines. `encoding = "base64"` means `input` decodes to raw bytes. `eof = true` closes stdin after the write.
- `process.read` returns available stdout/stderr chunks without requiring process exit. `timeout_sec` bounds how long to wait for new output; `max_bytes` bounds returned bytes.
- `process.stop` **MUST** attempt graceful termination before force-killing the process. The grace period is implementation-defined unless `timeout_sec` is supplied.

`process.write.input` examples:

```json
{"action":"write","process_id":"proc-1","input":"ping\n"}
```

The call above sends five bytes: `p`, `i`, `n`, `g`, and newline.

```json
{"action":"write","process_id":"proc-1","input":"PING"}
```

The call above sends four bytes and no line terminator. Use this shape for
protocols that frame messages by length or sentinel bytes instead of newline
delimiting.

### Agent-facing exposure (normative)

Forwarders **MAY** provide a ToolDefinition for `process`, but producers
**SHOULD NOT** include it in the default model-callable tool list. The default
agent-facing list is `bash`, `read`, `write`, `edit`, `ls`, `grep`, and `find`.

`process` is intended for bridge-owned lifecycle work such as sandbox MCP stdio
servers, SSE/HTTP MCP servers, language servers, dev servers, and cleanup.
Exposing it to the model is valid only for explicit opt-in cases such as live
smokes, debugging, or trusted agents that need direct process control.

### Error semantics (normative)

- `bash`, `ls`, `grep`, `find` **MUST** return the raw execution result. A non-zero return code is **NOT** an error at the Forwarder layer; the caller decides. `grep` with `return_code == 1` ("no match") in particular is **NOT** an error.
- `read`, `write`, `edit` **MAY** raise on Environment-primitive failure (e.g. `download_file` raises because the path is a directory). Callers **SHOULD** catch and surface as tool errors.
- `process.wait` returning a non-zero exit status is **NOT** a Forwarder error. Starting, reading, writing, signaling, waiting for, or stopping an unknown `process_id` **MUST** be an error.
- If the backend does not support persistent process primitives, `process.start` **MUST** fail with a clear unsupported-capability error. It **MUST NOT** silently run the command on the Forwarder host.

## Routing Rules

EFP defines three routing families. They are the heart of the protocol.

### Rule 1: Completed shell tools

`bash`, `ls`, `grep`, `find` **MUST** be implemented by constructing a shell command and calling the Environment's shell-execution primitive (in Python's Harbor world: `environment.exec(...)`). Rationale: no general-purpose remote-execution backend exposes a non-shell primitive for these operations.

Implementations **MUST** shell-escape every path, pattern, and user-supplied argument before substitution into the command string. In Python: `shlex.quote`. In other languages: the language's standard equivalent.

`bash` is a completed-command tool. It starts a command, waits for completion or timeout, and returns `stdout`, `stderr`, and return code. It **MUST NOT** be used to represent a persistent process whose stdin/stdout/stderr will be used after the call returns.

### Rule 2: Native file-transfer tools

`read`, `write`, `edit` **MUST** use the Environment's file-transfer primitives when those are available — typically `download_file(remote, local)` / `upload_file(local, remote)`. Implementations **MUST NOT** use a shell + base64 round-trip for file content when the Environment exposes a native file primitive.

If the Environment does **not** expose file-transfer primitives, the Forwarder **MAY** fall back to a shell + base64 implementation. This fallback **MUST** be documented as "non-conforming with Rule 2" and **SHOULD** trigger a warning at construction time.

`edit` **MUST** be expressed as `read(path)` → in-memory replacement → `write(path, modified)`, NOT as a shell pipeline.

### Rule 3: Persistent process capability

`process` **MUST** use the Environment's persistent process primitives when
available. A process primitive set is sufficient when it can:

- start a program inside the Environment;
- return a stable process ID;
- write stdin after startup;
- read stdout and stderr before exit;
- report whether the process is still running;
- send a signal or equivalent stop request;
- force cleanup when graceful termination fails.

Implementations **MUST NOT** emulate `process` by running `bash("cmd &")`
unless the backend still returns a process ID and stream handles that satisfy
the requirements above. If those handles do not exist, the correct behavior is
an unsupported-capability error.

`process` is the EFP capability for MCP stdio servers, language servers, dev
servers, watchers, REPLs, and any other command that needs interaction after
startup. In the usual path, the harness or bridge invokes it internally and
exposes the resulting service through a narrower model-facing tool.

### What is explicitly NOT routed

The Forwarder **MUST NOT** speak to the Agent's LLM provider, manage chat history, persist sessions, validate trajectories, or expose authentication storage. Those belong to the Agent layer above. A Forwarder that does these things is out of EFP scope and **SHOULD NOT** be called an "EFP Forwarder".

Lifecycle restore/snapshot helpers for embedded resource files are allowed as extensions when the Agent calls them at session boundaries. They remain outside the normal agent-facing tool list and must not be exposed as model-callable tools.

## Backend Conformance Requirements

A backend (Docker, e2b, Modal, Daytona, Runloop, etc.) is EFP-conformant when it exposes:

1. **REQUIRED**: an async shell-execution primitive accepting a string command and returning an object with `stdout`, `stderr`, and an integer return-code field. Equivalent to `BaseEnvironment.exec` in Harbor.
2. **RECOMMENDED**: an async file-write primitive that accepts a local path + remote path and transfers bytes. Equivalent to `BaseEnvironment.upload_file`.
3. **RECOMMENDED**: an async file-read primitive that accepts a remote path + local path and transfers bytes. Equivalent to `BaseEnvironment.download_file`.
4. **RECOMMENDED**: persistent process primitives for start, read, write, wait, signal, stop, and list.

Backends without (2) and (3) **MAY** still be wrapped by an EFP Forwarder, but the Forwarder **MUST** announce non-conformance to Rule 2 (see Routing).

Backends without (4) **MAY** still be wrapped by an EFP Forwarder, but
`process.start` **MUST** fail with an unsupported-capability error. A backend
that supports (4) is process-capable EFP.

## Extension Hooks

A Forwarder implementation **SHOULD** provide a per-backend subclass registration mechanism, so backend-specific optimizations (e.g. batched writes via e2b's `files.write_files(...)`) can be added without modifying agent code.

The reference Python implementation uses:

```python
@EnvForwarder.register(E2BEnvironment)
class E2BFastForwarder(EnvForwarder):
    async def write(self, path, content):
        # native batched call instead of single upload_file
        ...
```

with a class method `for_environment(environment, **opts)` that performs `isinstance`-based lookup. Other languages **MAY** use other conventions (interfaces, traits, registries) provided that:

- The default selection returns a generic Forwarder that satisfies the routing rules.
- Subclass registration **MUST** be opt-in. No subclass is registered at import time.

### Optional lifecycle resource sync

The reference implementation also exposes internal `restore_resources(...)` and `snapshot_resources(...)` helpers for Pi `HarnessConfig` embedded resources. These helpers run before and after an agent session so portable resource files such as `.pi/skills/...`, `.pi/prompts/...`, `.pi/settings.json`, and `AGENTS.md` can be restored into the sandbox and captured back into a current-state HarnessConfig.

This is an optional lifecycle extension above EFP. It is not part of the normal
model-callable tool list. Default model-callable tool lists contain `bash`,
`read`, `write`, `edit`, `ls`, `grep`, and `find`; process-capable forwarders
still define the `process` API and may define a ToolDefinition, but should keep
it out of LLM-facing tool definitions unless a run explicitly opts in.
Implementations that add similar lifecycle helpers should keep them out of
LLM-facing tool definitions and should enforce root allowlists, relative-path
validation, file-count limits, and byte limits.

## Test-by-Contract Recommendations

EFP-conforming implementations **SHOULD** be tested by mocking the Environment's primitives (shell-exec + upload/download) and asserting:

- Which Environment primitive was called for each tool.
- The args passed to that primitive (shell-escaped paths, shapes of upload/download targets).
- The return value the Forwarder method produced.

Implementations **SHOULD NOT** assert on the literal shell command text of tools governed by Rule 2 (`read` / `write` / `edit`) — those tools must not build shell commands for their I/O at all.

Implementations **MUST** include at least one live integration test against a real backend, exercising all supported EFP capabilities. Process-capable implementations **MUST** include a live test that starts a long-running process, exchanges stdin/stdout, waits or stops it, and verifies cleanup. The reference implementation currently ships three live smokes for the completed-command and file-transfer tools:

- `unified/scripts/pi_sdk_agent_live_smoke.py` — agent + LLM, no sandbox
- `unified/scripts/pi_sdk_agent_e2b_smoke.py` — Forwarder + real e2b sandbox, completed-command and file-transfer tools
- `unified/scripts/pi_sdk_agent_novita_e2b_integration_toml.py` — full stack: LLM → Agent → Forwarder → real e2b

## Out of Scope

EFP intentionally does not specify:

- How the Agent obtains its tool list (each framework — Pi SDK, Anthropic tool use, OpenAI function calling, MCP — has its own).
- Authentication, secret storage, or environment-variable injection (handled by the Agent or backend setup layer).
- File-content encoding for binary payloads. EFP's `write` takes `str`; binary file transfer is out of scope and **SHOULD** be done by passing through the Environment's native upload primitive directly.
- Terminal emulation, PTY sizing, and ANSI rendering. `process` defines byte-stream interaction, not terminal UI behavior.
- Cancellation tokens for completed-command tools. `process.signal` and `process.stop` cover persistent processes; cancellation of a running `bash` call remains implementation-defined.
- Multi-step transactional file edits. `edit` is best-effort sequential string replacement, not git-style patch application.

## Security Considerations

- Forwarders **MUST** shell-escape user-supplied path / pattern / glob arguments before substituting into commands. Failure to do so is a sandbox-escape vector when the Agent is influenced by untrusted input.
- `write` **MUST NOT** write file content into a shell command line. Content goes through the Environment's native file primitive (Rule 2) or, in the documented fallback, through a tempfile-routed base64 transfer that does not embed content in the command argv.
- `process` **MUST** run inside the Environment, not on the Forwarder host. Implementations should log process lifecycle events without logging secret-bearing environment variables or stdin payloads.
- `process` **SHOULD NOT** be exposed to the model by default. Direct model
  access to persistent processes expands the command surface and should require
  an explicit, trusted configuration.
- Forwarders **MUST** clean up processes they start when the owning run ends.
- Forwarders **SHOULD** redact secret-shaped values from any debug logging they emit.

## Reference Implementation

Python: `unified/agents/env_forwarder.py` (this repository). The current reference implementation covers the completed-command and native file-transfer tools plus lifecycle resource sync. The `process` tool is specified here and remains pending in that implementation.

- 16 unit tests at the Forwarder boundary (`unified/tests/test_pi_sdk_agent_tools.py`)
- A live e2b smoke that exercises completed-command and file-transfer tools on a real cloud sandbox
- A full-stack live test with a real LLM (Novita GLM-5.1) emitting tool calls and a real sandbox executing them

## Acknowledgements

The protocol crystallised from work integrating `pi-coding-agent-python-sdk` (v0.1.2) into Harbor benchmark trials. The native-primitive routing rule was prompted by reading the e2b backend's implementation of Harbor's `upload_file` / `download_file` and noticing it called `self._sandbox.files.{read,write}` directly — bypassing the shell entirely.

## Changelog

- 2026-05-19: Draft.
- 2026-05-20: Added `process` as the eighth EFP capability for persistent process I/O, including MCP stdio servers and other long-running sandbox processes. Clarified that `process` is not in the default model-callable tool list.
