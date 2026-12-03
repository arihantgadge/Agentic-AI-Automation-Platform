# spec.md — Agentic AI Automation Platform (Agentflow_AI)

> **This file is the single source of truth for the entire build.**
> Specification first, code second. If anything is unclear while building, return to this file instead of guessing. Do not invent libraries, routes, fields, statuses, or folders that are not defined here. If this spec is wrong or missing something, stop and say so — the spec gets fixed first, then the code.

---

## 0. How the AI Coding Agent Must Use This Spec

1. Read this entire file before writing any code.
2. Reply with a summary covering: product purpose, primary user, full tech stack, the five agents, the four integrations, all pages, all collections, all API routes, and the six phases. Do not write code in this step.
3. Propose the full `client/` and `server/` folder tree (Section 11). Wait for approval.
4. Build **one phase at a time** (Section 12). Never start the next phase until the current one is verified.
5. At the end of every phase, report:
   - every file created or changed,
   - the commands to run it,
   - the manual verification steps for that phase,
   - anything from the spec that was skipped or deferred, and why.
6. Words like **must**, **is required**, and **never** are hard rules. **Should** means strongly preferred.

---

## 1. Project Overview

**Product name:** Agentic AI Automation Platform (code name **Agentflow_AI**).

**Primary user:** an **operations operator** — a person who automates everyday work across tools like Gmail, Slack, Discord, and Google Sheets. Not a data scientist, not a developer. A second role, **admin**, manages the platform.

**Core motion:** *Prompt → Graph → Execution → Live Timeline → Notification.*

The platform must let an operator:

1. Sign up and log in.
2. Connect work tools (Gmail, Slack, Discord, Google Sheets) through OAuth or bot tokens.
3. Describe an automation in plain English (e.g. *"When a new invoice email arrives, extract the amount and append it to my Invoices sheet, then post a summary to #finance on Slack"*).
4. See the platform turn that prompt into a visual workflow graph of **trigger**, **action**, **AI**, and **logic** nodes on a drag-and-drop canvas.
5. Edit, save, version, duplicate, and delete that workflow.
6. Execute it. Execution runs through a fixed chain of cooperating AI agents: **planner → execution → validation → recovery → monitoring**.
7. Watch every agent step stream into a live timeline in the browser.
8. Pause, resume, or cancel a running execution.
9. Have failures automatically retried (transient) or escalated (permanent), and receive notifications for success, failure, and escalation.
10. Audit every run later through a persisted timeline in MongoDB.

**Feel:** a clean, modern, light-themed operations console — close in spirit to n8n or Zapier, but with an explicit, visible agentic execution layer on top.

---

## 2. Tech Stack (locked — do not substitute)

### 2.1 Frontend (`client/`)
| Concern | Choice |
|---|---|
| Framework | **Next.js — Pages Router** (NOT App Router, NOT Vite) |
| UI library | **React 19** |
| Styling | **Tailwind CSS** |
| State | **Zustand** (with `persist` middleware for auth) |
| HTTP | **Axios** (single configured instance with JWT interceptor) |
| Canvas | **React Flow via `@xyflow/react`** (NOT the legacy `reactflow` package) |
| Real-time | **socket.io-client** |
| Icons | **lucide-react** |

### 2.2 Backend (`server/`)
| Concern | Choice |
|---|---|
| Runtime | **Node.js** (CommonJS or ESM — pick one and use it everywhere) |
| HTTP | **Express** |
| Database | **MongoDB + Mongoose**, with **in-memory fallback** (`mongodb-memory-server`) when `MONGO_URI` is missing/unreachable |
| Auth | **jsonwebtoken** + **bcryptjs** (cost **12**) |
| Queue | **BullMQ** on Redis via **ioredis**, with an **in-memory queue fallback** when `REDIS_URL` is missing |
| Real-time | **Socket.IO** server |
| Security / middleware | **helmet**, **cors**, **morgan**, **compression**, **express-validator**, **express-rate-limit** |
| AI providers | **OpenRouter API** (primary), **Google Generative AI SDK / Gemini** (fallback), deterministic rule-based builder (last resort) |
| Orchestration substrate | **LangChain** and **LangGraph** (`@langchain/langgraph`) — must be importable; orchestrator reports whether it is available |
| Integrations | **googleapis** (Gmail, Google Sheets), **@slack/web-api** (Slack), **discord.js** or Discord REST (Discord) |
| Crypto | Node `crypto` — AES-256-GCM with `CREDENTIAL_ENCRYPTION_KEY` |

---

## 3. Environment Variables

### 3.1 `server/.env`
```
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:3000

MONGO_URI=                       # empty → in-memory MongoDB fallback
REDIS_URL=                       # empty → in-memory queue fallback

JWT_SECRET=
JWT_EXPIRES_IN=7d
CREDENTIAL_ENCRYPTION_KEY=       # 32-byte key (64 hex chars) for AES-256-GCM

OPENROUTER_API_KEY=
OPENROUTER_MODEL=                # e.g. a JSON-capable chat model
GEMINI_API_KEY=
GEMINI_MODEL=

GOOGLE_CLIENT_ID=                # shared by Gmail + Google Sheets
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:5000/api/integrations/oauth/google/callback

SLACK_CLIENT_ID=
SLACK_CLIENT_SECRET=
SLACK_REDIRECT_URI=http://localhost:5000/api/integrations/oauth/slack/callback

DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_BOT_TOKEN=
DISCORD_REDIRECT_URI=http://localhost:5000/api/integrations/oauth/discord/callback
```

### 3.2 `client/.env.local`
```
NEXT_PUBLIC_API_URL=http://localhost:5000/api
NEXT_PUBLIC_SOCKET_URL=http://localhost:5000
```

Rules:
- Every secret is read from `process.env` through `server/src/config/env.js` only. Never hard-code secrets.
- Ship `.env.example` files for both apps. Never commit real `.env` files.
- On boot, `env.js` must log which optional services are **enabled / disabled / fallback** (Mongo, Redis, OpenRouter, Gemini, each OAuth provider) — never log the values.

---

## 4. Core Features

### 4.1 Authentication
- Register (name, email, password), login (email, password), logout (client-side token clear).
- JWT issued on register and login; sent as `Authorization: Bearer <token>`.
- `GET /api/auth/me` returns the current user profile.
- Roles: `admin` | `operator` (default `operator`).
- Passwords hashed with **bcrypt cost 12**; `password` field uses `select: false`.
- `lastLoginAt` updated on every successful login.
- Client: Zustand `authStore` persists `{ user, token }`; `ProtectedRoute` redirects to `/login` when no valid token; Axios interceptor attaches the token and logs out on `401`.
- Password rule: minimum 8 characters, at least one letter and one number.

### 4.2 Workflow Management
User can:
- Create a workflow manually (blank canvas).
- Generate a workflow from a natural-language prompt.
- List and search their workflows (by name, tag, status).
- Open any workflow on the React Flow canvas.
- Drag nodes from the palette onto the canvas.
- Connect nodes with edges.
- Select a node and configure it in the right-hand config panel.
- Save (every save increments `version`), duplicate, and delete workflows.
- Change status: `draft` | `active` | `paused` | `archived`.
- Trigger an execution on demand.

Every workflow stores: `nodes`, `edges`, `trigger`, `tags`, `version`, `status`.

### 4.3 Node Catalog
Nodes are grouped into four categories. Each node has a `type` (unique string), `category`, `label`, `icon`, and a `configSchema` (list of fields with `name`, `label`, `type`, `required`).

| Category | Node types |
|---|---|
| **Triggers** | `trigger.manual`, `trigger.schedule` (cron), `trigger.webhook`, `trigger.gmail.newEmail`, `trigger.slack.newMessage` |
| **Actions** | `action.gmail.send`, `action.gmail.read`, `action.slack.postMessage`, `action.discord.postMessage`, `action.sheets.appendRow`, `action.sheets.readRange`, `action.http.request` |
| **AI** | `ai.generateText`, `ai.summarize`, `ai.extractFields`, `ai.classify` |
| **Logic** | `logic.condition` (if/else), `logic.delay`, `logic.transform` (map fields), `logic.merge` |

- The catalog is defined **once** on the server (`server/src/services/nodeCatalog.js`) and exposed to the client so palette, config panel, generator, and validation agent all use the same definitions.
- Node configs may reference previous node outputs with template syntax `{{nodeId.output.field}}`.

### 4.4 Agentic Orchestration
Every execution runs through a fixed chain of five agents. Agents are **pure modules**: no Express, no `req`/`res`, no direct Mongo calls, no direct SDK calls. They receive context and return results; services handle persistence and integrations.

| Agent | Responsibility | Output |
|---|---|---|
| **Planner** | Topologically sorts the graph from the trigger, resolves `logic.condition` branches, produces the ordered execution plan, and emits a **confidence score (0–1)** | `{ plan: [nodeId...], confidence, reasoning }` |
| **Execution** | Runs each node against the correct integration (through `integrationService`) or AI provider (through `aiService`); resolves `{{ }}` templates | `{ nodeId, output, durationMs }` |
| **Validation** | Verifies required config fields before a node runs and required output fields after it runs | `{ valid: boolean, missingFields: [] }` |
| **Recovery** | Classifies failures and decides `retry_with_backoff` or `escalate` | `{ classification, decision, attempt, nextDelayMs }` |
| **Monitoring** | Emits a timeline event for every step of every agent (writes ExecutionLog + Socket.IO event) | timeline event |

**Recovery classifications** (exact enum): `MISSING_FIELDS`, `API_FAILURE`, `AUTH_EXPIRED`, `RATE_LIMIT`, `TRANSIENT`.

**Recovery decision rules (must be implemented exactly):**
- **Escalate immediately — never retry** — when the error is `MISSING_FIELDS`, `AUTH_EXPIRED`, or the error message contains any of: `INTEGRATION_NOT_CONNECTED`, `MISSING_CREDENTIAL`, `PERMISSION_DENIED`, `SERVICE_DISABLED`, `accessNotConfigured`.
- `RATE_LIMIT` and `TRANSIENT` (timeouts, 5xx, network reset) → `retry_with_backoff`, exponential (e.g. 1s, 2s, 4s), max **3** retries, then escalate.
- `API_FAILURE` (4xx other than auth/rate limit) → escalate.
- Every escalation creates a Notification of type `execution.escalated`.

**Orchestrator** (`orchestrator.js`):
- Wires planner → (for each node: validation → execution → validation → [recovery on failure]) → monitoring.
- Must try to `require`/`import` LangGraph and report `langGraph: 'available' | 'not-installed'` in every run's metadata. When not installed, the same chain runs as a plain sequential state machine.
- Must honor pause / cancel flags between nodes.
- Must store shared inter-agent context in `AgentMemory`.

### 4.5 Third-Party Integrations
| Provider | Capabilities | Auth |
|---|---|---|
| **Gmail** | send mail, read mail (list/search) | Google OAuth 2.0 |
| **Google Sheets** | append rows, read ranges | Google OAuth 2.0 |
| **Slack** | post messages, subscribe to events | Slack OAuth v2 |
| **Discord** | post bot messages to a channel | Discord OAuth2 + bot token |

Rules:
- Every provider class extends `baseIntegration.js`, which defines: `getAuthUrl(state)`, `handleCallback(code)`, `refreshToken(integration)`, `testConnection(integration)`, `execute(action, config, credentials)`.
- Each provider has an OAuth **start** endpoint, an OAuth **callback** endpoint, and a status of `connected` | `disconnected` | `error` | `expired`.
- OAuth `state` must be a signed, short-lived value bound to the user ID and validated on callback.
- Access tokens and refresh tokens are **encrypted at rest** with `CREDENTIAL_ENCRYPTION_KEY` (AES-256-GCM) and only decrypted inside `integrationService` at call time.
- Expired access tokens are refreshed automatically when a refresh token exists.
- A missing credential must surface as `INTEGRATION_NOT_CONNECTED`; an expired/revoked one as `AUTH_EXPIRED` — visible in the execution timeline, never a silent failure or a generic 500.
- `openrouter` and `gemini` may also be stored as integration records (API-key type) for per-user keys; server env keys are the default.

### 4.6 Execution Engine
- Every run is an **Execution** document with status: `PENDING` | `RUNNING` | `COMPLETED` | `FAILED` | `RETRYING` | `PAUSED` | `CANCELLED` (exactly these seven).
- Stores an **immutable workflow snapshot** at run time (later edits never change past runs).
- Captures `input`, `output`, `error`, `startedAt`, `completedAt`, `durationMs`, `retryCount`, `currentNodeId`.
- Writes **one ExecutionLog row per agent event**.
- User can **pause**, **resume**, and **cancel** a running execution. Pause takes effect between nodes; resume continues from `currentNodeId`.
- BullMQ queue `workflow-executions` handles background runs and retry backoff; the in-memory queue fallback must provide the same interface.
- `trigger.schedule` workflows with status `active` are registered as BullMQ repeatable jobs.

### 4.7 AI Workflow Generation
- Input: `{ prompt: string }`. Output: a complete workflow `{ name, description, nodes, edges, trigger, tags }` with named nodes, `position {x, y}`, edges, and per-node `config`.
- Provider order (must be followed):
  1. **OpenRouter** if `OPENROUTER_API_KEY` is set.
  2. **Gemini** if `GEMINI_API_KEY` is set.
  3. **Deterministic rule-based builder** otherwise — or if both providers fail or return invalid JSON.
- The LLM is given the node catalog and must return strict JSON; the response is parsed and validated against the catalog (unknown node types rejected, edges must reference existing nodes, exactly one trigger). Invalid output falls through to the next provider.
- The response includes `generatedBy: 'openrouter' | 'gemini' | 'rule-based'`.
- The rule-based builder must produce a runnable graph for at least these prompt patterns:
  - "send an email to X" → `trigger.manual` → `action.gmail.send`
  - invoice routing → `trigger.gmail.newEmail` → `ai.extractFields` → `action.sheets.appendRow` → `action.slack.postMessage`
  - Slack-only / Discord-only notification → `trigger.manual` → `action.slack.postMessage` / `action.discord.postMessage`
  - sheet append → `trigger.manual` → `action.sheets.appendRow`
  - anything unrecognised → `trigger.manual` → `ai.generateText`
- Nodes are auto-laid out left-to-right (e.g. x += 280 per step, branches offset on y).

### 4.8 Real-Time Layer
- Socket.IO server authenticates the socket handshake with the same JWT.
- Clients join room `execution:<executionId>` to follow one run and room `user:<userId>` for notifications and dashboard updates.
- Event names (exact):
  - `agent:planner`, `agent:execution`, `agent:validation`, `agent:recovery`, `agent:monitoring`
  - `execution:status` (any status change)
  - `notification:new`
- Every agent event payload: `{ executionId, workflowId, nodeId, agent, level, eventType, message, metadata, timestamp }`.
- The client renders events as a live timeline with color-coded agent badges.
- Notifications (success, failure, escalation) are persisted and shown in a notifications drawer in the AppShell with unread count.

---

## 5. Frontend Pages (Next.js Pages Router)

Global: every authenticated page is wrapped in `ProtectedRoute` + `AppShell` (sidebar nav: Dashboard, Builder, Workflows, Executions, Integrations, Settings; top bar: search, notifications bell → drawer, user menu).

| Route | Purpose & required contents |
|---|---|
| `/` | **Landing page.** Platform intro, AI workflow automation overview, multi-agent orchestration explainer, workflow-generation showcase, feature sections, CTA buttons (Get started / Log in), responsive, dark theme support. Authenticated users are redirected to `/dashboard`. |
| `/login` | Email + password form, client validation, loading state, error messages, JWT flow, Zustand persistence, redirect to `/dashboard` (or the originally requested page). |
| `/register` | Name, email, password, confirm password; password rule validation, loading state, error handling, auto-login after register. |
| `/dashboard` | Operator console. `MetricGrid` (total workflows, active workflows, executions today, success rate), recent workflows list, recent executions summary, AI reasoning / activity feed (live via Socket.IO), skeleton loaders. |
| `/workflows` | List of the user's workflows: search, filter by status/tag, sort, pagination, actions (open, duplicate, delete, run). |
| `/workflows/builder` | Prompt-to-workflow page. Components: `PromptInputPanel` (prompt textarea + example prompts + Generate), `WorkflowCanvas` (preview of generated graph, editable), `GraphPreviewPanel` (node list, `generatedBy`, validation warnings), `WorkflowToolbar` (Save, Run, Regenerate). |
| `/workflows/[id]` | Full editor. Left: `NodePalette` (grouped by category, drag to canvas). Center: `WorkflowCanvas` (animated edges, minimap, controls). Right: `NodeConfigPanel` (form generated from the node's `configSchema`). Plus: metadata (name, description, tags, status, version), Save / Run / Duplicate, execution panel showing the live `ExecutionTimeline` of the latest run with Pause / Resume / Cancel / Retry. |
| `/executions` | Table of executions: workflow name, status badge, started, duration, retry count; filter by status/workflow, sort, pagination, live status updates. |
| `/executions/[id]` | Execution detail: status, snapshot graph with per-node state coloring, input/output/error, full `ExecutionTimeline`, Pause / Resume / Cancel / Retry. |
| `/integrations` | Card per provider (Gmail, Slack, Discord, Google Sheets): status badge, Connect / Reconnect (OAuth), Test connection, enable/disable toggle, scopes, last error. Handles `?connected=<provider>` and `?error=` query params after OAuth redirects. |
| `/settings` | Profile (name, email, role), API key status (OpenRouter / Gemini configured or not), encryption key health check, credentials list, notification preferences, theme toggle, logout. |

---

## 6. Backend Architecture

```
HTTP request
  → routes/        (path + express-validator rules + middleware: auth, validate, rateLimit)
  → controllers/   (parse request, call a service, shape the response — NEVER touch Mongo)
  → services/      (all business logic and all Mongo access)
       → agents/        (pure agent logic, called by executionService via orchestrator)
       → integrations/  (provider SDK wrappers, called only via integrationService)
       → queues/        (BullMQ / in-memory)
       → sockets        (emit via a socket service)
```

Hard rules:
- Controllers are thin. **No Mongo calls in controllers.**
- Agents are pure. **No HTTP knowledge in agents.** Agents never call an integration directly — only through `integrationService`.
- Every integration implements the `baseIntegration` interface.
- Every agent step emits a Socket.IO event **and** writes exactly one ExecutionLog.
- A central error handler maps known error codes to HTTP statuses.

### 6.1 Standard API response shape
```
Success: { "success": true, "data": <payload>, "meta": { ...pagination } }
Error:   { "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }
```

### 6.2 Error codes
| Code | HTTP |
|---|---|
| `VALIDATION_ERROR` | 400 |
| `UNAUTHORIZED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` (e.g. duplicate email) | 409 |
| `RATE_LIMITED` | 429 |
| `INTEGRATION_NOT_CONNECTED` | 424 |
| `AUTH_EXPIRED` | 424 |
| `INTERNAL_ERROR` | 500 |

---

## 7. Database Collections (Mongoose)

All collections have `timestamps: true` (`createdAt`, `updatedAt`).

### 7.1 `User`
| Field | Type | Notes |
|---|---|---|
| name | String | required |
| email | String | required, unique, lowercase |
| password | String | required, bcrypt hash, `select: false` |
| role | String | enum `admin` \| `operator`, default `operator` |
| lastLoginAt | Date | |
| isActive | Boolean | default true |
| preferences | Object | `{ theme, notifications: { onSuccess, onFailure, onEscalation } }` |

### 7.2 `Workflow`
| Field | Type | Notes |
|---|---|---|
| name | String | required |
| description | String | |
| owner | ObjectId → User | required, indexed |
| status | String | enum `draft` \| `active` \| `paused` \| `archived`, default `draft` |
| trigger | Object | `{ type, config }` (e.g. cron expression) |
| nodes | Array | React Flow nodes: `{ id, type, position: {x,y}, data: { label, nodeType, category, config } }` |
| edges | Array | `{ id, source, target, sourceHandle, targetHandle, label }` |
| version | Number | default 1, incremented on each save |
| tags | [String] | |
| generatedBy | String | `manual` \| `openrouter` \| `gemini` \| `rule-based` |
| sourcePrompt | String | |
| executionCount | Number | default 0 |
| lastExecutedAt | Date | |

### 7.3 `Execution`
| Field | Type | Notes |
|---|---|---|
| workflow | ObjectId → Workflow | indexed |
| owner | ObjectId → User | indexed |
| workflowSnapshot | Object | immutable copy of nodes/edges/trigger/version |
| status | String | enum `PENDING` \| `RUNNING` \| `COMPLETED` \| `FAILED` \| `RETRYING` \| `PAUSED` \| `CANCELLED` |
| currentNodeId | String | |
| nodeStates | Map | `nodeId → { status, output, error, attempts }` |
| input | Mixed | |
| output | Mixed | |
| error | Object | `{ code, message, classification, nodeId }` |
| retryCount | Number | default 0 |
| startedAt / completedAt | Date | |
| durationMs | Number | |
| plannerConfidence | Number | 0–1 |
| langGraph | String | `available` \| `not-installed` |
| triggeredBy | String | `manual` \| `schedule` \| `webhook` \| `event` |

### 7.4 `ExecutionLog`
| Field | Type | Notes |
|---|---|---|
| execution | ObjectId → Execution | indexed |
| workflow | ObjectId → Workflow | |
| nodeId | String | |
| agent | String | enum `planner` \| `execution` \| `validation` \| `recovery` \| `monitoring` |
| level | String | enum `info` \| `warning` \| `error` \| `success` |
| eventType | String | e.g. `plan.created`, `node.started`, `node.completed`, `validation.failed`, `recovery.retry`, `recovery.escalate`, `execution.completed` |
| message | String | |
| metadata | Mixed | never contains decrypted tokens |
| timestamp | Date | default now |

### 7.5 `Integration`
| Field | Type | Notes |
|---|---|---|
| owner | ObjectId → User | indexed |
| provider | String | enum `gmail` \| `slack` \| `google-sheets` \| `discord` \| `openrouter` \| `gemini` |
| status | String | enum `connected` \| `disconnected` \| `error` \| `expired` |
| enabled | Boolean | default true |
| scopes | [String] | |
| accountLabel | String | e.g. connected email / workspace name |
| accessTokenEncrypted | String | AES-256-GCM `iv:tag:cipher` |
| refreshTokenEncrypted | String | |
| expiresAt | Date | |
| lastError | String | |
| lastCheckedAt | Date | |

Unique index on `{ owner, provider }`.

### 7.6 `Notification`
| Field | Type | Notes |
|---|---|---|
| owner | ObjectId → User | indexed |
| workflow | ObjectId → Workflow | |
| execution | ObjectId → Execution | |
| type | String | enum `execution.completed` \| `execution.failed` \| `execution.escalated` \| `integration.expired` \| `workflow.updated` \| `system` |
| title | String | |
| message | String | |
| read | Boolean | default false |

### 7.7 `AgentMemory`
| Field | Type | Notes |
|---|---|---|
| workflow | ObjectId → Workflow | |
| execution | ObjectId → Execution | |
| agent | String | same enum as ExecutionLog.agent |
| key | String | |
| value | Mixed | |
| confidence | Number | 0–1 |
| scope | String | `execution` \| `workflow` (shared across runs) |

---

## 8. API Endpoints

All routes are prefixed with `/api`. All except `/health`, `/auth/register`, `/auth/login`, and the OAuth callbacks require a valid JWT. All resources are scoped to the authenticated owner (admins may read all).

### 8.1 Health & Auth
| Method | Path | Description |
|---|---|---|
| GET | `/health` | Heartbeat: status, uptime, env, and which services are connected / in fallback (mongo, redis, openrouter, gemini) |
| POST | `/auth/register` | Create account, hash password, return `{ user, token }`. 409 on duplicate email. Rate-limited. |
| POST | `/auth/login` | Verify credentials, update `lastLoginAt`, return `{ user, token }`. Rate-limited. |
| GET | `/auth/me` | Current user profile |

### 8.2 Workflows
| Method | Path | Description |
|---|---|---|
| GET | `/workflows/dashboard` | Totals, active count, executions today, success rate, recent workflows, recent executions |
| GET | `/workflows/catalog` | The node catalog (Section 4.3) |
| GET | `/workflows` | List with `?search=&status=&tag=&sort=&page=&limit=` |
| POST | `/workflows` | Create manually |
| POST | `/workflows/generate` | `{ prompt }` → generated workflow (not saved until the user saves, unless `{ save: true }`) |
| GET | `/workflows/:id` | Single workflow |
| PUT | `/workflows/:id` | Update; increments `version` |
| POST | `/workflows/:id/duplicate` | Clone as `"<name> (copy)"`, `version: 1`, `status: draft` |
| POST | `/workflows/:id/execute` | Create Execution (`PENDING`), enqueue, return `{ executionId }` |
| DELETE | `/workflows/:id` | Delete workflow; keep past executions (snapshot preserved) |

> Route order: `/workflows/dashboard`, `/workflows/catalog`, and `/workflows/generate` must be registered **before** `/workflows/:id`.

### 8.3 Executions
| Method | Path | Description |
|---|---|---|
| GET | `/executions` | List with `?status=&workflowId=&sort=&page=&limit=` |
| GET | `/executions/:id` | Detail with snapshot, nodeStates, output, error |
| GET | `/executions/:id/timeline` | All ExecutionLogs ordered by timestamp |
| POST | `/executions/:id/pause` | `RUNNING` → `PAUSED` |
| POST | `/executions/:id/resume` | `PAUSED` → `RUNNING`, continues from `currentNodeId` |
| POST | `/executions/:id/cancel` | Any non-terminal → `CANCELLED`; removes queued jobs |
| POST | `/executions/:id/retry` | New Execution from the same snapshot |

Invalid state transitions return `409 CONFLICT`.

### 8.4 Integrations
| Method | Path | Description |
|---|---|---|
| GET | `/integrations` | User's integrations (never returns tokens) |
| GET | `/integrations/status` | Per-provider health: connected, expired, missing |
| GET | `/integrations/oauth/:provider/start` | Returns/redirects to provider auth URL with signed `state` |
| GET | `/integrations/oauth/:provider/callback` | Validate state, exchange code, encrypt + store tokens, redirect to `CLIENT_URL/integrations?connected=<provider>` |
| GET | `/integrations/oauth/error` | Error payload / redirect to `CLIENT_URL/integrations?error=<code>` |
| POST | `/integrations` | Create/update config (API-key providers, enable/disable) |
| POST | `/integrations/:provider/test` | Run `testConnection` |
| DELETE | `/integrations/:provider` | Disconnect and wipe stored tokens |

`:provider` ∈ `gmail`, `google-sheets`, `slack`, `discord` (Gmail and Sheets share Google OAuth but are stored as separate records with their own scopes).

### 8.5 Notifications
| Method | Path | Description |
|---|---|---|
| GET | `/notifications` | Current user's notifications, newest first, with unread count |
| PATCH | `/notifications/:id/read` | Mark one read |
| PATCH | `/notifications/read-all` | Mark all read |

---

## 9. Execution Flow (end to end)

1. `POST /workflows/:id/execute` → `executionService.create()` saves Execution `PENDING` with snapshot → job added to `workflow-executions` queue → returns `executionId`.
2. Client navigates to the timeline and joins `execution:<id>`.
3. Worker picks job → status `RUNNING` → `orchestrator.run(executionContext)`.
4. **Planner** builds the plan + confidence → log + `agent:planner` event.
5. For each node in plan:
   a. check pause/cancel flags;
   b. **Validation** (pre) checks required config → on fail: `MISSING_FIELDS`;
   c. **Execution** runs node via `integrationService` / `aiService`;
   d. **Validation** (post) checks required outputs;
   e. on any error → **Recovery** classifies → retry (`RETRYING`, backoff via queue) or escalate (`FAILED` + notification);
   f. **Monitoring** emits a log + event at each step.
6. All nodes done → `COMPLETED`, `durationMs` computed, workflow `lastExecutedAt` + `executionCount` updated, `execution.completed` notification.

---

## 10. UI & UX Requirements
- Clean, light operator-console aesthetic with Tailwind; dark theme toggle supported.
- Fully responsive (sidebar collapses on mobile).
- Loading states and skeleton loaders on every data view; empty states with a clear next action.
- React Flow canvas: animated edges while running, minimap, zoom controls, snap-to-grid, node colors by category (trigger / action / AI / logic), node state ring during execution (pending, running, success, failed).
- Drag-from-palette node creation; delete key removes selected node/edge.
- Right-hand configuration panel for any selected node, generated from `configSchema`, with required-field markers.
- Live execution timeline with color-coded agent badges:
  - planner — violet · execution — blue · validation — amber · recovery — red · monitoring — green.
- Notifications drawer accessible from the AppShell bell icon, with unread badge.
- Toasts for save / run / error results.
- Unsaved-changes warning when leaving the editor.

---

## 11. Folder Structure (must be followed exactly)

### 11.1 Frontend
```
client/
├── .env.example
├── next.config.js
├── tailwind.config.js
├── postcss.config.js
├── package.json
└── src/
    ├── components/
    │   ├── AppShell/            (AppShell.jsx, Sidebar.jsx, Topbar.jsx, NotificationsDrawer.jsx)
    │   ├── MetricGrid/          (MetricGrid.jsx, MetricCard.jsx)
    │   ├── NodePalette/         (NodePalette.jsx)
    │   ├── NodeConfigPanel/     (NodeConfigPanel.jsx, FieldRenderer.jsx)
    │   ├── WorkflowCanvas/      (WorkflowCanvas.jsx, CustomNode.jsx)
    │   ├── WorkflowToolbar/     (WorkflowToolbar.jsx)
    │   ├── PromptInputPanel/    (PromptInputPanel.jsx)
    │   ├── GraphPreviewPanel/   (GraphPreviewPanel.jsx)
    │   ├── ExecutionTimeline/   (ExecutionTimeline.jsx, AgentBadge.jsx)
    │   ├── IntegrationCard/     (IntegrationCard.jsx)
    │   ├── ProtectedRoute/      (ProtectedRoute.jsx)
    │   └── ui/                  (Button, Input, Badge, Skeleton, Modal, Toast, EmptyState)
    ├── pages/
    │   ├── _app.jsx
    │   ├── index.jsx
    │   ├── login.jsx
    │   ├── register.jsx
    │   ├── dashboard.jsx
    │   ├── workflows/
    │   │   ├── index.jsx
    │   │   ├── builder.jsx
    │   │   └── [id].jsx
    │   ├── executions/
    │   │   ├── index.jsx
    │   │   └── [id].jsx
    │   ├── integrations.jsx
    │   └── settings.jsx
    ├── store/
    │   ├── authStore.js
    │   ├── workflowStore.js
    │   ├── executionStore.js
    │   └── notificationStore.js
    ├── services/
    │   ├── api.js               (Axios instance + interceptors)
    │   ├── authApi.js
    │   ├── workflowApi.js
    │   ├── executionApi.js
    │   ├── integrationApi.js
    │   ├── notificationApi.js
    │   └── socket.js
    ├── hooks/
    │   ├── useSocket.js
    │   └── useExecutionStream.js
    ├── utils/
    │   └── constants.js         (agent colors, status colors, node categories)
    └── styles/
        └── globals.css
```

### 11.2 Backend
```
server/
├── .env.example
├── package.json
└── src/
    ├── server.js                (http server + Socket.IO + worker bootstrap)
    ├── app.js                   (Express app, middleware, routes)
    ├── config/
    │   ├── env.js
    │   ├── db.js                (Mongo + in-memory fallback)
    │   └── socket.js
    ├── routes/
    │   ├── authRoutes.js
    │   ├── workflowRoutes.js
    │   ├── executionRoutes.js
    │   ├── integrationRoutes.js
    │   ├── notificationRoutes.js
    │   └── healthRoutes.js
    ├── controllers/
    │   ├── authController.js
    │   ├── workflowController.js
    │   ├── executionController.js
    │   ├── integrationController.js
    │   └── notificationController.js
    ├── services/
    │   ├── authService.js
    │   ├── workflowService.js
    │   ├── nodeCatalog.js
    │   ├── aiService.js              (OpenRouter → Gemini → rule-based)
    │   ├── ruleBasedGenerator.js
    │   ├── executionService.js
    │   ├── executionLogService.js
    │   ├── integrationService.js
    │   ├── notificationService.js
    │   ├── retryClassifier.js
    │   └── socketService.js
    ├── agents/
    │   ├── plannerAgent.js
    │   ├── executionAgent.js
    │   ├── validationAgent.js
    │   ├── recoveryAgent.js
    │   ├── monitoringAgent.js
    │   └── orchestrator.js
    ├── integrations/
    │   ├── baseIntegration.js
    │   ├── gmailIntegration.js
    │   ├── slackIntegration.js
    │   ├── discordIntegration.js
    │   ├── googleSheetsIntegration.js
    │   └── index.js                  (provider registry)
    ├── queues/
    │   ├── redis.js
    │   ├── executionQueue.js         (BullMQ or in-memory)
    │   ├── inMemoryQueue.js
    │   └── workers/
    │       └── executionWorker.js
    ├── models/
    │   ├── User.js
    │   ├── Workflow.js
    │   ├── Execution.js
    │   ├── ExecutionLog.js
    │   ├── Integration.js
    │   ├── Notification.js
    │   └── AgentMemory.js
    ├── middleware/
    │   ├── auth.js                   (JWT verify + role guard)
    │   ├── validate.js               (express-validator result handler)
    │   ├── rateLimiter.js
    │   └── errorHandler.js
    └── utils/
        ├── crypto.js                 (AES-256-GCM encrypt/decrypt)
        ├── AppError.js
        ├── logger.js
        └── templateResolver.js       ({{nodeId.output.field}})
```

---

## 12. Development Phases

Each phase ends in a **runnable, verifiable checkpoint**. Do not move on until it passes.

### Phase 1 — Foundation & Auth
Build: Next.js + Express init, Tailwind, env loading, MongoDB with in-memory fallback, User model, register/login/me, bcrypt 12, JWT, auth middleware, rate limiting, helmet/cors/morgan/compression, error handler, Zustand auth store with persist, Axios instance, `ProtectedRoute`, `AppShell`, landing / login / register / placeholder dashboard, `/api/health`.
**Verify:** server boots with no `MONGO_URI`; `/api/health` reports fallback; register → auto-login → `/dashboard`; refresh keeps you logged in; `/dashboard` while logged out redirects to `/login`; duplicate email → 409; 6 rapid bad logins → 429.

### Phase 2 — Workflows & Canvas
Build: Workflow model, node catalog, CRUD + duplicate + dashboard metrics, `/workflows` list, `/workflows/[id]` editor with `NodePalette`, `WorkflowCanvas`, `NodeConfigPanel`, save with version increment, real `MetricGrid` data.
**Verify:** create blank workflow, drag 3 nodes, connect, configure, save, reload → identical graph and `version` incremented; duplicate and delete work; dashboard counts update.

### Phase 3 — AI Workflow Generation
Build: `aiService` (OpenRouter → Gemini → rule-based), strict JSON parsing + catalog validation, `ruleBasedGenerator`, `/workflows/generate`, `/workflows/builder` page with `PromptInputPanel`, `GraphPreviewPanel`, `WorkflowToolbar`.
**Verify:** with **no** AI keys, "send an email to me@example.com" yields `trigger.manual → action.gmail.send` with the address in config, `generatedBy: rule-based`; with a key, `generatedBy` reflects the provider; generated graph can be edited and saved.

### Phase 4 — Agentic Orchestration & Execution Lifecycle
Build: Execution, ExecutionLog, AgentMemory models; five agents + orchestrator (LangGraph detection); `retryClassifier`; executionService; execute / pause / resume / cancel / retry endpoints; `/executions` and `/executions/[id]` pages with timeline (polling is acceptable until Phase 6).
**Verify:** run a workflow using only `ai.*` / `logic.*` nodes → `COMPLETED` with planner, execution, validation, monitoring logs; run a Gmail node with no connection → timeline shows `INTEGRATION_NOT_CONNECTED`, recovery **escalates immediately** (no retries), status `FAILED`, notification created; pause/resume/cancel transition correctly; `langGraph` field present.

### Phase 5 — Integrations
Build: `baseIntegration` + Gmail, Google Sheets, Slack, Discord; OAuth start/callback with signed state; AES-256-GCM token storage; token refresh; test connection; disconnect; `/integrations` page.
**Verify:** connect each provider → status `connected`; tokens in Mongo are ciphertext; workflow sends a real email / Slack message / Discord message / appends a sheet row; revoking a token → `AUTH_EXPIRED` escalation; no decrypted token appears in any log.

### Phase 6 — Queues, Real-Time & Notifications
Build: BullMQ queue + worker with exponential backoff, in-memory fallback, repeatable jobs for scheduled workflows, Socket.IO JWT auth + rooms + events, `useExecutionStream`, live timeline, live dashboard activity feed, notifications drawer with unread count.
**Verify:** with Redis, jobs appear in BullMQ and retries back off; without Redis, the same flow works in memory; executing a workflow streams `agent:*` events live into the timeline without refresh; a rate-limited node retries then succeeds or escalates after 3 attempts; notification appears in the drawer in real time.

### End-to-End Verification
Register → log in → connect Gmail + Slack → generate *"When I run this, summarize the text 'Q3 revenue grew 12%' with AI and send the summary to me@example.com and post it to #general on Slack"* → edit a node on the canvas → save → run → watch planner / execution / validation / recovery / monitoring events stream live → pause, resume → see `COMPLETED` → receive email + Slack message → see success notification in the drawer → reopen the execution later and see the full persisted timeline.

---

## 13. Security Requirements
- bcrypt cost **12**; `password` never returned by any endpoint.
- JWT signed/verified with `JWT_SECRET`; expiry from `JWT_EXPIRES_IN`.
- OAuth access and refresh tokens encrypted at rest with `CREDENTIAL_ENCRYPTION_KEY` (AES-256-GCM, random IV per value).
- **helmet** HTTP security headers.
- **CORS** restricted to `CLIENT_URL` (HTTP and Socket.IO).
- **express-rate-limit** on `/auth/*` (e.g. 5 requests / 15 min / IP for login) and a softer global limit.
- **express-validator** on every request body, param, and query.
- Ownership checks on every workflow, execution, integration, and notification access.
- OAuth `state` signed and expiring (≤10 min).
- Never log decrypted tokens, passwords, or API keys; redact in error metadata.
- Missing/expired credentials surface as `INTEGRATION_NOT_CONNECTED` / `AUTH_EXPIRED`, never a generic 500.
- Request body size limit (e.g. 1 MB).

---

## 14. Final Expected Outcome
An operator can describe an automation in plain English, watch it materialize as a graph on the canvas, edit and save it, execute it through the five-agent chain, see each agent event stream in real time, have failures automatically retried or escalated, and receive notifications — all backed by real OAuth integrations, background queues, and a complete audit trail in MongoDB. The app runs locally with **zero external services** (in-memory Mongo, in-memory queue, rule-based generator) and upgrades automatically when `MONGO_URI`, `REDIS_URL`, and AI keys are provided.

---

## 15. Implementation Rules for the AI Coding Agent
1. Treat `spec.md` as the single source of truth.
2. Build phase by phase; report all created/changed files at the end of each phase.
3. Follow the folder structure strictly. Strict separation between `client/` and `server/`.
4. Keep controllers thin; push logic into services. Never call Mongo from a controller.
5. Keep agents pure (no HTTP knowledge). Never call an integration from an agent except through `integrationService`.
6. Wrap every integration behind `baseIntegration`.
7. Treat every secret as `process.env` via `config/env.js`.
8. Use the in-memory fallbacks when Mongo or Redis is unavailable so local dev always works.
9. Emit a Socket.IO event **and** write one ExecutionLog for every agent step.
10. Keep frontend API calls aligned exactly with backend response shapes (Section 6.1).
11. Use the exact enum values in this spec — do not invent new statuses, agents, providers, or classifications.
12. Do not refactor unrelated code when fixing a specific issue.
13. Priorities, in order: correctness of the agent chain → integration safety → real-time observability → scalability → clean architecture.

---

## 16. Follow-Up Mini-Spec Template (for fixes after each phase)
A single spec rarely produces a perfect build. Fix gaps with short, scoped mini-specs:

```
Feature: <exact feature name, e.g. "recovery agent escalation rules">
File(s): <e.g. server/src/agents/recoveryAgent.js>
Current behavior: <what happens now>
Expected behavior: <1–2 sentences>
Inputs/cases: <values or examples it must handle>
Screenshot: <if visual>
Scope: Fix only this. Do not refactor unrelated code. Report changed files.
```

Known likely follow-ups to watch for:
- Recovery agent retrying `INTEGRATION_NOT_CONNECTED` / `AUTH_EXPIRED` instead of escalating.
- Socket.IO events not reaching the timeline (room join or JWT handshake issue).
- OAuth callback losing the `state` parameter.
- Node dragged onto the canvas not persisting after save.
- Rule-based generator missing Slack-only or Discord-only prompts.
- `/workflows/:id` route shadowing `/workflows/dashboard` or `/workflows/generate`.
