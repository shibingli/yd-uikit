# Workflow Script Runtime

> 中文摘要：纯 Go（Goja）工作流脚本沙箱，`CGO_ENABLED=0`，不依赖 QuickJS/cgo；提供
> 静态审计、函数白名单/黑名单、超时/内存/栈/参数/结果限制、编译缓存与预置策略/函数/示例数据。
> 默认仅监听 `127.0.0.1:8787`，非回环绑定必须配置 Bearer token；不可信多租户仍建议容器/进程隔离。

A standalone, pure-Go sandbox for synchronous JavaScript workflow conditions.
It uses [Goja](https://github.com/dop251/goja) with `CGO_ENABLED=0`, a fail-closed
static audit, host-function allowlists, and per-evaluation CPU, memory, stack,
argument and result limits.

The service executes tenant JavaScript; it does not execute workflow graphs.
Workflow graph examples under `seed/workflows/` show how a host can map
`loop.conditionMode: "javascript"` and condition `mode: "javascript"` nodes to
this API.

## Requirements

- Go 1.27.5 or compatible Go 1.27 toolchain
- No cgo, no QuickJS, no JavaScript runtime assets
- The only direct dependency is `github.com/dop251/goja`

## Build and run

```bash
cd services/workflow-script-runtime
CGO_ENABLED=0 go build -o workflow-script-runtime .
./workflow-script-runtime -addr 127.0.0.1:8787
```

With a token and a longer server cap:

```bash
./workflow-script-runtime \
  -addr 127.0.0.1:8787 \
  -token "$WORKFLOW_SCRIPT_TOKEN" \
  -max-concurrent 8 \
  -timeout 1s \
  -memory-mb 32
```

`-version` prints `1.0.0`. The default bind is `127.0.0.1:8787`. A non-loopback
bind refuses to start without `-token`; protect public deployments with a TLS
reverse proxy as well.

### Flags

| Flag | Default | Meaning |
|---|---|---|
| `-addr` | `127.0.0.1:8787` | HTTP listen address |
| `-token` | empty | Bearer token for `/v1/*`; `/healthz` stays public. `YD_WORKFLOW_SCRIPT_TOKEN` is used when the flag is empty |
| `-policy` | embedded | Path to a policy JSON override |
| `-functions` | embedded | Path to a function-catalog JSON override, or a comma-separated allowlist |
| `-samples` | embedded | Path to a samples JSON override; validated at startup |
| `-max-concurrent` | `4` | Non-blocking concurrency limit for audit/evaluate; excess requests receive `429` |
| `-timeout` | `500ms` | Server timeout cap; requests may lower it, never raise it |
| `-memory-mb` | `16` | Server memory cap in MiB; requests may lower it, never raise it |
| `-allowed-origin` | empty | Optional exact CORS origin, or `*`; CORS is disabled by default |
| `-version` | `false` | Print the service version and exit |

Effective hard ceilings are 5 seconds and 64 MiB. Larger flag or request values
are clamped by the engine. `-functions` accepts either `@catalog.json`/`catalog.json`
or names such as `len,jsonGet`; an allowlist only narrows the policy, it can
never enable a denied or unregistered function.

## HTTP API

All errors are JSON. `/v1/*` requires
`Authorization: Bearer <token>` when a token is configured. The comparison uses
`crypto/subtle`. Request bodies are limited to 2 MiB.

### `GET /healthz`

```json
{"ok":true,"engine":"goja","version":"1.0.0","policyVersion":"2026-12-20.1"}
```

The health endpoint is unauthenticated and is not affected by the concurrency
semaphore.

### `POST /v1/audit`

```bash
curl -sS http://127.0.0.1:8787/v1/audit \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $WORKFLOW_SCRIPT_TOKEN" \
  -d '{
    "source": "iteration < 3 && inputs.ready === true",
    "mode": "expression",
    "functions": []
  }'
```

```json
{"ok":true,"issues":[],"nodes":10}
```

Audit findings always use HTTP 200; malformed requests use HTTP 400. Issue codes
are:

- `script_too_long`
- `script_too_complex`
- `script_parse_error`
- `script_forbidden_syntax`
- `script_forbidden_identifier`
- `script_forbidden_member`
- `script_forbidden_new`
- `script_forbidden_function`

Issue messages are fixed and never contain source text.

### `POST /v1/evaluate`

```bash
curl -sS http://127.0.0.1:8787/v1/evaluate \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $WORKFLOW_SCRIPT_TOKEN" \
  -d '{
    "source": "(scope) => functions.startsWith(inputs.name, \"flow\") && iteration === 2",
    "mode": "expression",
    "scope": {
      "iteration": 2,
      "output": null,
      "previousOutput": null,
      "inputs": {"name": "flow-demo"},
      "config": {}
    },
    "functions": ["startsWith"],
    "limits": {"timeoutMs": 200, "memoryMiB": 8}
  }'
```

```json
{"ok":true,"value":true}
```

An evaluation failure still uses HTTP 200:

```json
{
  "ok": false,
  "error": {
    "code": "flow.script_function_not_allowed",
    "message": "Host function is not allowed.",
    "issues": [
      {"code": "script_forbidden_function", "message": "This host function is not allowed.", "line": 1, "column": 10}
    ]
  }
}
```

HTTP 401 (`flow.script_unauthorized`), 429 (`flow.script_busy`), 400
(`flow.script_invalid_request` for malformed HTTP input) and 500
(`flow.script_internal_error`) use the same error envelope.

Evaluation error codes:

| Code | Meaning |
|---|---|
| `flow.script_audit_failed` | Static audit rejected the source |
| `flow.script_evaluation_failed` | Guest exception or non-JSON value/argument/result |
| `flow.script_timeout` | Deadline or request cancellation |
| `flow.script_memory_limit` | Watchdog or stack limit |
| `flow.script_function_budget` | More than the configured host calls |
| `flow.script_function_not_allowed` | Denied, disabled, unrequested or unknown host function |
| `flow.script_result_too_large` | Serialized result exceeds 1 MiB |
| `flow.script_invalid_request` | Invalid mode, scope, limit or request |
| `flow.script_unauthorized` | Missing or wrong bearer token |
| `flow.script_busy` | Concurrency semaphore is full |
| `flow.script_internal_error` | Recovered internal/panic state |

## Execution model

### Modes and globals

`expression` mode executes an expression. A top-level function is called with
`scope`; other values are returned as-is:

```js
(scope) => scope.inputs.amount > 100 && scope.output.status === "ready"
```

`body` mode executes a function body and requires `return` for a value:

```js
const total = inputs.items.reduce((sum, item) => sum + item.price, 0);
return total > 100;
```

Both modes receive these globals:

- `scope`
- `iteration`
- `output`
- `previousOutput`
- `inputs`
- `config`
- `functions`
- `scope.functions` (the same host-function object; it is non-enumerable so
  passing `scope` to a JSON-only host function remains possible)

Scope JSON is parsed inside Goja with `JSON.parse`, so `__proto__` keys remain
own JSON data rather than changing the sandbox prototype. Scope must be a JSON
object and is capped at 1 MiB. Missing optional fields are `undefined`.

### Host functions

Only functions listed in both the request and the resolved policy are
registered. The 11 bundled, synchronous, side-effect-free functions are:

| Name | Behavior |
|---|---|
| `len(value)` | Unicode code points for strings; item/key count for arrays/objects |
| `contains(haystack, needle)` | Substring test or deep JSON membership in an array |
| `startsWith(value, prefix)` | String prefix test |
| `endsWith(value, suffix)` | String suffix test |
| `lower(value)` | Unicode-aware lowercase |
| `upper(value)` | Unicode-aware uppercase |
| `trim(value)` | Unicode whitespace trim |
| `number(value)` | Finite number conversion; rejects NaN/Infinity |
| `string(value)` | Deterministic JSON/string conversion |
| `bool(value)` | JSON-style truthiness |
| `jsonGet(value, "a.b.0")` | Safe dotted-path read; prototype-related segments are rejected |

Every call is limited by the policy's host-call budget (1,000 by default),
64 KiB total JSON arguments, and a 1 MiB result. Arguments and results must be
JSON-compatible; functions, symbols, BigInt, promises, cycles, non-finite
numbers and non-JSON host values are rejected. Exceptions are converted into
fixed sanitized errors.

### Limits

The static audit caps:

- Source: 10,000 Unicode characters
- AST nodes: 5,000
- AST depth: 64
- Request body: 2 MiB
- Scope: 1 MiB
- Result: 1 MiB
- Host calls: 1,000 per evaluation
- Stack: 1,024 calls
- Host arguments: 64 KiB per call
- Host result: 1 MiB per call

The server `-timeout` and `-memory-mb` values are caps. A request's
`limits.timeoutMs` and `limits.memoryMiB` only narrow them. The hard engine caps
are 5 seconds and 64 MiB.

## Security model

Static audit is **defense-in-depth, not the isolation boundary**. Dynamic
property construction can sometimes reach a built-in constructor despite the
audit; the authoritative boundary is the fresh Goja runtime, the JSON
clone/result boundary, host-function registration, and resource limits. Goja
has no DOM, browser, Node, file or network facilities by default, and this
service never adds any.

The runtime additionally:

- Uses a fresh Goja runtime per evaluation.
- Deletes `eval`, `Function`, `require`, `process`, `globalThis`, browser/Node
  globals, `Proxy`, `Reflect`, `WebAssembly`, `Atomics`, `SharedArrayBuffer`,
  `Symbol` and the other runtime-denied globals before guest code runs.
- Installs only requested, policy-allowed host functions.
- Disables source-map loading in both the audit parser and compiler, so a
  `sourceMappingURL` comment cannot cause file reads.
- Interrupts execution on deadline, request cancellation, memory-watchdog
  trips and host-call budget exhaustion.
- Rejects non-JSON results and host boundaries, including cycles and BigInt.
- Keeps source and scope values out of request logs. Request logs contain only
  method, path, status, duration and error code.

The memory watchdog samples `runtime.ReadMemStats` every 10 ms. It is
**approximate and process-wide**: concurrent evaluations share the same heap
baseline, Go garbage collection can change `HeapAlloc`, and the limit is not a
cgroup. Run one service per tenant/container and use container memory limits for
a hard process boundary.

Goja interrupts are checked while JavaScript bytecode runs. A single
long-running native Go built-in (for example a very large `String.prototype.repeat`
or an expensive regular expression) may not be preempted until it returns, even
though subsequent JavaScript is interrupted as soon as control returns. Do not
treat the in-process deadline as a hard wall-clock guarantee for hostile
multi-tenant code; use process/container isolation for that boundary.

CORS is disabled unless `-allowed-origin` is set. Preflight requests for a
matching origin are answered with 204 without requiring the bearer token;
actual `/v1/*` requests still require it.

## Seed data

All seed data is embedded with `go:embed` and can be overridden:

| Path | Contents |
|---|---|
| `seed/policy.json` | Version `2026-12-20.1`, allowed/denied functions and globals, safe `new` constructors, limits |
| `seed/functions.json` | 11 enabled host-function descriptors plus the disabled `now` example |
| `seed/samples.json` | 10 expression/body samples with scopes and expected values, including an invalid-audit sample |
| `seed/workflows/*.json` | Two workflow examples using loop `conditionMode: "javascript"` and condition `mode: "javascript"`, with `seedScopes` |

Merge order is seed defaults, file overrides, then the CLI function allowlist.
A policy file replaces `allowedFunctions`/`allowedNew` when those fields are
present and merges function-catalog descriptors by name. Deny lists are
cumulative and always win; baseline denials cannot be removed by a policy file,
and only registered + enabled descriptors can be callable. Unknown or
unregistered functions are disabled with a startup warning. Invalid function
names are a startup error. Limits can be lowered but never raised beyond the
hard ceilings.

The `now` descriptor is intentionally disabled and not implemented. It
demonstrates how an enabled-by-catalog but unavailable function remains
non-callable.

## Deployment

- Keep the default loopback bind and place the service behind a TLS-terminating
  reverse proxy.
- Set a strong `-token`; never expose it in URLs or logs.
- Set `-max-concurrent` from measured CPU capacity.
- For hard memory isolation, run in a container with a memory limit; the
  in-process watchdog is an emergency brake, not an accounting system.
- Use `-allowed-origin` with an exact origin instead of `*` when a browser
  client needs CORS.
- Request logs are structured (`method`, `path`, `status`, `duration_ms`,
  `error_code`); forward them without adding body/source capture.

Example systemd-style invocation:

```ini
EnvironmentFile=/etc/workflow-script-runtime.env
ExecStart=/opt/workflow-script-runtime/workflow-script-runtime \
  -addr 127.0.0.1:8787 \
  -token ${WORKFLOW_SCRIPT_TOKEN} \
  -max-concurrent 4
```

Store `WORKFLOW_SCRIPT_TOKEN` in the environment file with restrictive
permissions. The service does not read tokens from disk itself.

## Performance

Compiled `*goja.Program` values are cached by SHA-256 of `mode + "\x00" + source`
in a mutex-protected 256-entry LRU. Every evaluation still gets a fresh runtime,
audit and JSON boundaries. The cache avoids recompilation for hot conditions.

Representative Windows amd64 / i9-10980HK, `CGO_ENABLED=0`, Go 1.27.5:

| Benchmark | ns/op | B/op | allocs/op |
|---|---:|---:|---:|
| Simple expression | ~139,000–148,000 | ~56,400 | 705 |
| Arrow function | ~126,000–133,000 | ~60,100 | 741 |
| Host functions | ~135,000–141,000 | ~60,800 | 772 |
| Compile-cache hit | ~110,000–126,000 | ~54,900 | 672 |
| Compile-cache miss | ~139,000–150,000 | ~62,300 | 793 |

Audit and fresh-runtime setup dominate these small scripts. The compile-cache
miss path adds about 20–30 µs and 120 allocations per evaluation. Run:

```bash
CGO_ENABLED=0 go test ./internal/eval -run '^$' -bench . -benchmem -count=5
```

## Verification

```bash
gofmt -w .
go vet ./...
go test ./...
CGO_ENABLED=0 go test ./...
CGO_ENABLED=0 go build ./...
```

The test matrix covers the audit allow/deny tables, line/column reporting,
source non-echo, expression/arrow/body execution, all host functions, host
boundaries, timeout, memory watchdog, stack overflow, cycle/function/BigInt/
symbol/result-size rejection, global hardening, `__proto__` scope isolation,
program-cache reuse/LRU, concurrent evaluations, seed samples and workflows,
HTTP auth/body limits/busy/CORS/log-redaction/panic recovery.