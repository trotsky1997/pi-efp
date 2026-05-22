# pi-efp

`pi-efp` implements RFC-0001 Environment Forwarding Protocol (EFP) for bridging Pi to Mindbox.

## Transparent run mode

```bash
pi-efp run --mindbox-url http://127.0.0.1:8000 --template tools-node-dev -- --tools read,bash,edit,write,grep,find,ls
```

`run` creates or reuses a Mindbox session, writes a temporary Pi extension, injects `PI_EFP_*` env vars, then starts `pi -e <generated-extension> ...`. The model sees normal tool names; tool execution is forwarded to Mindbox.

## Direct commands

```bash
pi-efp session
pi-efp bash 'pwd && ls'
pi-efp read README.md
pi-efp tool write '{"path":"hello.txt","content":"hi\n"}'
```

## EFP conformance

- `bash` routes to Mindbox `tools/bash`.
- `ls`, `grep`, and `find` route to Mindbox tool endpoints and normalize output to EFP `ExecResult`.
- `read`, `write`, and `edit` avoid shell/base64 file I/O. `edit` is implemented as `read -> in-memory replacement -> write`.
- `process` routes only to Mindbox `tools/process`, is opt-in, and is not model-facing by default.
