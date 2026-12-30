# Agentflow — Product & Technical Specification

> **Status:** as built (all six phases complete, plus the Autonomous Ops redesign and the Phosphor icon set).
> **Purpose of this file:** the single source of truth for the project. It describes what Agentflow is, how every part works, and exactly what to build if you started again from an empty folder.
> The original prompt-style spec that started the project is kept at [`docs/spec-original.md`](docs/spec-original.md).

---

## Table of contents

1. [Product overview](#1-product-overview)
2. [Current status](#2-current-status)
3. [Tech stack](#3-tech-stack)
4. [Repository layout](#4-repository-layout)
5. [Running locally](#5-running-locally)
6. [Environment variables](#6-environment-variables)
7. [Architecture](#7-architecture)
8. [Data model](#8-data-model)
9. [Node catalog](#9-node-catalog)
10. [Workflow graph rules](#10-workflow-graph-rules)
11. [AI workflow generation](#11-ai-workflow-generation)
12. [Agentic execution engine](#12-agentic-execution-engine)
13. [Integrations](#13-integrations)
14. [Queue and schedules](#14-queue-and-schedules)
15. [Real-time layer](#15-real-time-layer)
16. [Notifications](#16-notifications)
17. [API reference](#17-api-reference)
18. [Frontend](#18-frontend)
19. [Design system](#19-design-system)
20. [Security](#20-security)
21. [Testing and verification](#21-testing-and-verification)
22. [Known limitations and roadmap](#22-known-limitations-and-roadmap)
23. [Build history](#23-build-history)
24. [Rules for AI coding agents](#24-rules-for-ai-coding-agents)

---

## 1. Product overview

**Agentflow** (code name *Agentflow_AI*, "Agentic AI Automation Platform") is a full-stack workflow automation console. An operator describes an automation in plain English; Agentflow turns it into a visual workflow graph, runs it through a chain of cooperating agents, streams every step live, recovers from failures on its own, and keeps an audit trail of every decision.

**Primary user:** an operations operator who automates everyday work across Gmail, Google Sheets, Slack and Discord. A second role, `admin`, can read other users' workflows and executions.

**Core motion:** *Prompt → Graph → Execution → Live timeline → Notification.*

**What the operator can do**

1. Register, log in, stay logged in across refreshes.
2. Connect Gmail, Google Sheets, Slack and Discord through OAuth.
3. Describe an automation in English and get an editable graph (`/workflows/builder`).
4. Build or edit graphs by hand on a drag-and-drop canvas (`/workflows/[id]`).
5. Save versions, duplicate, delete, tag, and set a workflow's status (`draft | active | paused | archived`).
6. Run a workflow now, or put it on a cron schedule (active workflows only).
7. Watch each agent step stream into a live timeline; see node status rings on the canvas.
8. Pause, resume, cancel and retry runs.
9. Have temporary failures retried automatically and permanent ones escalated with a clear reason.
10. Receive live notifications (run completed, failed, escalated, integration expired).

**Positioning vs n8n (honest):** n8n has hundreds of integrations and a far larger feature set. Agentflow's differentiator is what happens after you press Run: a planner with a confidence score, validation before *and* after every step, automatic retry-or-escalate recovery, and a per-agent timeline that explains each decision. Today most of that agent layer is rule based; only workflow generation and the AI nodes call a language model (see §22).

---

## 2. Current status

| Area | Status |
|---|---|
| Auth (JWT, bcrypt 12, roles, persisted login) | Done |
| Workflow CRUD, versions, duplicate, canvas editor | Done |
| AI generation (OpenRouter → Gemini → rule-based) | Done; Gemini is used on the live site, OpenRouter not yet exercised |
| Five-agent execution engine on LangGraph | Done |
| Pause / resume / cancel / retry | Done |
| Gmail, Sheets, Slack, Discord via OAuth | Done; Gmail, Sheets and Slack are used on the live site, Discord tested against a faked API only |
| BullMQ queue + in-memory fallback | Done; BullMQ path not exercised against a real Redis |
| Cron schedules | Done (tested on the in-memory scheduler) |
| Socket.IO live updates + notifications drawer | Done |
| Autonomous Ops visual redesign + landing page | Done |
| Phosphor icons | Done |
| Settings page | Not built (nav item shows "Soon") |
| Event triggers (new Gmail email, new Slack message, webhook URL) | Not wired; these triggers only start a run manually |
| Hosting | Live: client on Vercel, API on Render, both deployed from `main` on GitHub |
| Automated tests | Done for the server (`server/tests`), run by GitHub Actions on every push; the client has none |

---

## 3. Tech stack

All choices are locked. Do not substitute libraries.

### Frontend (`client/`)

| Concern | Choice |
|---|---|
| Framework | **Next.js 15 — Pages Router** (not App Router) |
| UI | **React 19** |
| Styling | **Tailwind CSS 3.4** (`tailwind.config.js`, `postcss.config.js`) |
| State | **Zustand 5** (`persist` for auth and UI preferences) |
| HTTP | **Axios** (one instance with JWT and 401 interceptors) |
| Canvas | **React Flow via `@xyflow/react` 13** — note v13 API: `onNodesChange` receives a *changeset* (`changes.applyTo(nodes)`), and colour mode is `forceColorMode` |
| Real-time | **socket.io-client 4** |
| Icons | **Phosphor** (`@phosphor-icons/react`), using the `…Icon` export names |
| Typeface | **Geist** (`geist` package, `next/font/local`): Geist Sans for UI, Geist Mono for data |

### Backend (`server/`)

| Concern | Choice |
|---|---|
| Runtime | Node.js ≥ 20 (developed on 24), CommonJS |
| HTTP | **Express 5** (async errors propagate automatically) |
| Database | **MongoDB + Mongoose 9**; **mongodb-memory-server** fallback when `MONGO_URI` is unset or unreachable |
| Auth | **jsonwebtoken** + **bcryptjs** (cost 12) |
| Queue | **BullMQ 6** on Redis via **ioredis 6**; in-memory queue fallback |
| Real-time | **Socket.IO 4** |
| Middleware | **helmet**, **cors**, **morgan**, **compression**, **express-validator**, **express-rate-limit** |
| AI | OpenRouter REST API (fetch), **@google/genai** SDK (Gemini), deterministic rule-based builder |
| Orchestration | **@langchain/langgraph** (`StateGraph`) + **@langchain/core** |
| Integrations | Provider REST APIs called with `fetch` (no `googleapis` / `@slack/web-api` SDKs) |
| Crypto | Node `crypto`, AES-256-GCM |

---

## 4. Repository layout

```
AI-agent-workflow/
├── spec.md                     ← this file
├── docs/spec-original.md       ← original prompt-style spec
├── .gitignore                  (node_modules, .next, .env*, server/.mongo-memory/)
├── .claude/launch.json         (dev server configs: server, client, client-3001)
├── .github/workflows/tests.yml runs the server tests on every push
├── server/
│   ├── .env.example
│   ├── package.json
│   ├── tests/                  `npm test`: planner, recovery, run, sheets, aiFallback, builder, api (see §21)
│   └── src/
│       ├── server.js           HTTP server + Socket.IO + queue + worker bootstrap, graceful shutdown
│       ├── app.js              Express app, middleware, route mounting
│       ├── config/
│       │   ├── env.js          loads .env, exposes `env`, logs which services are enabled
│       │   ├── db.js           Mongo connect; in-memory fallback stored under server/.mongo-memory
│       │   └── socket.js       Socket.IO server: JWT handshake, rooms, subscribe/unsubscribe
│       ├── routes/             authRoutes, workflowRoutes, executionRoutes, integrationRoutes,
│       │                       notificationRoutes, healthRoutes
│       ├── controllers/        authController, workflowController, executionController,
│       │                       integrationController, notificationController
│       ├── services/
│       │   ├── authService.js          register/login/me, JWT sign/verify
│       │   ├── workflowService.js      CRUD, sanitising, graph checks, list/search, dashboard counts
│       │   ├── nodeCatalog.js          the 20 node definitions + validateGraph()
│       │   ├── aiService.js            provider chain, generateWorkflow(), complete(), runTask()
│       │   ├── ruleBasedGenerator.js   keyword → workflow builder (no network)
│       │   ├── graphLayout.js          left-to-right auto layout
│       │   ├── executionService.js     run lifecycle, controls, worker handler, stats
│       │   ├── executionLogService.js  writes ExecutionLog + emits socket event
│       │   ├── integrationService.js   OAuth, encrypted tokens, refresh, gateway for agents, HTTP node
│       │   ├── scheduleService.js      cron schedules for active workflows
│       │   ├── notificationService.js  create/list/mark read, honours user preferences
│       │   └── socketService.js        emit helpers (no-op until Socket.IO attaches)
│       ├── agents/             plannerAgent, executionAgent, validationAgent, recoveryAgent,
│       │                       monitoringAgent, orchestrator
│       ├── integrations/       baseIntegration, googleBase, gmailIntegration,
│       │                       googleSheetsIntegration, slackIntegration, discordIntegration, index (registry)
│       ├── queues/             redis.js, executionQueue.js, inMemoryQueue.js, workers/executionWorker.js
│       ├── models/             User, Workflow, Execution, ExecutionLog, Integration, Notification, AgentMemory
│       ├── middleware/         auth (requireAuth, requireRole), validate, rateLimiter, errorHandler
│       └── utils/              AppError, StepError, crypto, cron, logger, templateResolver
└── client/
    ├── .env.example
    ├── next.config.js, jsconfig.json (@/* → src/*), tailwind.config.js, postcss.config.js
    ├── public/favicon.svg
    └── src/
        ├── pages/              _app, index (landing), login, register, dashboard,
        │                       workflows/{index,builder,[id]}, executions/{index,[id]}, integrations
        ├── components/
        │   ├── AppShell/       AppShell, Sidebar, Topbar, NotificationsDrawer, SocketBridge
        │   ├── landing/        LandingNav, HeroTriptych, TaglineReveal, landing.module.css
        │   ├── WorkflowCanvas/ WorkflowCanvas, CustomNode
        │   ├── NodePalette/, NodeConfigPanel/ (NodeConfigPanel, FieldRenderer, WorkflowSettingsPanel)
        │   ├── WorkflowToolbar/, PromptInputPanel/, GraphPreviewPanel/, CreateWorkflowModal/
        │   ├── ExecutionTimeline/ (ExecutionTimeline, AgentBadge), ExecutionControls/, ExecutionPanel/
        │   ├── MetricGrid/ (MetricGrid, MetricCard), LiveActivityFeed/, IntegrationCard/
        │   ├── AuthLayout/, ProtectedRoute/, Logo/
        │   └── ui/             Button, Input, Badge (StatusBadge, ExecutionStatusBadge, Tag),
        │                       Modal (Modal, ConfirmModal), Toast, Skeleton, EmptyState
        ├── store/              authStore, uiStore, workflowStore, notificationStore
        ├── services/           api, authApi, workflowApi, executionApi, integrationApi,
        │                       notificationApi, socket
        ├── hooks/              useSocket, useExecutionStream, useUnsavedChangesGuard, useReveal
        ├── utils/              constants, format, graph, nodeIcons
        └── styles/globals.css  base styles, named text styles, reveal + hero gradient utilities
```

---

## 5. Running locally

**Prerequisites:** Node.js 20+ and npm. MongoDB, Redis and AI keys are all optional.

```bash
npm --prefix server install
npm --prefix client install
cp server/.env.example server/.env     # then fill JWT_SECRET and CREDENTIAL_ENCRYPTION_KEY
cp client/.env.example client/.env.local
npm --prefix server run dev            # API on :5000
npm --prefix client run dev            # app on :3000
```

Generate the two secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # CREDENTIAL_ENCRYPTION_KEY (64 hex chars)
```

**Zero external services:** with nothing configured the app still runs end to end — in-memory MongoDB, in-memory queue and scheduler, rule-based workflow generation, and an offline stand-in for AI nodes. Everything upgrades automatically when `MONGO_URI`, `REDIS_URL` or AI keys are set.

**Notes for this machine**
- The in-memory MongoDB keeps its data files in `server/.mongo-memory/run-*` (fresh folder per run, deleted on shutdown), not the OS temp dir — a near-full system drive previously stopped `mongod` from starting. Override with `MONGO_MEMORY_DIR`.
- The first in-memory start downloads a ~780 MB `mongod` binary once (cached afterwards).
- In-memory data is lost whenever the API restarts. Re-register after a restart.
- `server` dev script watches `src/` only (`node --watch-path=src`), so `npm install` doesn't restart it mid-boot.
- Port 3000 is currently used by another app on this machine, so the `client-3001` launch config runs Next on **3001** and `server/.env` has `CLIENT_URL=http://localhost:3001`. To return to 3000, set `CLIENT_URL` back and use the `client` config.

---

## 6. Environment variables

### `server/.env`

| Variable | Required | Default / notes |
|---|---|---|
| `NODE_ENV` | no | `development` |
| `PORT` | no | `5000` |
| `CLIENT_URL` | yes | Allowed CORS + Socket.IO origin(s), comma-separated; the first is where OAuth redirects land. `http://localhost:3000` (3001 on this machine) |
| `MONGO_URI` | in production | Empty → in-memory MongoDB in development. **Required when `NODE_ENV=production`**; a failed connection stops the server instead of falling back |
| `REDIS_URL` | no | Empty or unreachable → in-memory queue |
| `JWT_SECRET` | yes in prod | In dev, a random secret is generated per process if missing (logins reset on restart) |
| `JWT_EXPIRES_IN` | no | `7d` |
| `CREDENTIAL_ENCRYPTION_KEY` | for integrations | 64 hex chars (32 bytes). OAuth connect is refused without it |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | no | Model default `openrouter/auto` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | no | `GEMINI_MODEL` is tried first when set; otherwise the newest stable Flash model the key can use (see §11) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | for Gmail + Sheets | Redirect: `…/api/integrations/oauth/google/callback` |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` / `SLACK_REDIRECT_URI` | for Slack | Redirect: `…/api/integrations/oauth/slack/callback` |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` / `DISCORD_REDIRECT_URI` / `DISCORD_BOT_TOKEN` | for Discord | Redirect: `…/api/integrations/oauth/discord/callback` |
| `ALLOW_PRIVATE_HTTP_TARGETS` | no | `true` lets the HTTP node call localhost/private IPs (off by default) |
| `MONGO_MEMORY_DIR` | no | Where the in-memory `mongod` stores files |

### `client/.env.local`

| Variable | Default |
|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000/api` |
| `NEXT_PUBLIC_SOCKET_URL` | `http://localhost:5000` |

On boot the API logs each optional service as enabled / disabled / fallback (never values), plus `langGraph: available | not-installed`.

---

## 7. Architecture

```
Browser ──HTTP (JWT)──► routes ─► controllers ─► services ─► models (Mongo)
   ▲                                  │              ├─► queues (BullMQ / in-memory)
   │                                  │              ├─► integrations (provider REST APIs)
   │                                  │              └─► agents (pure; called by executionService)
   └──Socket.IO (JWT)◄── socketService ◄─ executionLogService / notificationService
```

**Layer rules (hard)**
- **Routes** declare paths, `express-validator` rules and middleware only.
- **Controllers** parse the request, call services, shape the response. They never touch Mongo. They may combine services (e.g. the dashboard merges `workflowService` and `executionService` stats — this also avoids a circular import).
- **Services** own all business logic and all Mongo access.
- **Agents** are pure modules: no Express, no Mongo, no direct provider calls. Everything comes in through injected `deps`.
- **Integrations** are only reached through `integrationService.forOwner(ownerId).execute(...)`.
- Every agent step writes **one** `ExecutionLog` and emits **one** Socket.IO event.

**Standard response shape**

```json
{ "success": true,  "data": { }, "meta": { "page": 1, "limit": 20, "total": 3, "totalPages": 1 } }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ ] } }
```

**Error codes** (`utils/AppError.js`)

| Code | HTTP |
|---|---|
| `VALIDATION_ERROR` | 400 |
| `UNAUTHORIZED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` | 409 |
| `RATE_LIMITED` | 429 |
| `INTEGRATION_NOT_CONNECTED` | 424 |
| `AUTH_EXPIRED` | 424 |
| `INTERNAL_ERROR` | 500 |

Step failures inside a run use `StepError(code, message)` (`utils/StepError.js`); codes include `MISSING_FIELDS`, `INTEGRATION_NOT_CONNECTED`, `AUTH_EXPIRED`, `PERMISSION_DENIED`, `SERVICE_DISABLED`, `MISSING_CREDENTIAL`, `RATE_LIMIT`, `TRANSIENT`, `API_FAILURE`, `PLANNING_FAILED`, `INTERRUPTED`.

---

## 8. Data model

All schemas use `timestamps: true`; `toJSON` maps `_id → id` and drops `__v`.

### User
| Field | Type / values |
|---|---|
| name | String, required, ≤ 100 |
| email | String, unique, lowercase |
| password | bcrypt hash (cost 12), `select: false`, never returned |
| role | `admin` \| `operator` (default `operator`) |
| lastLoginAt | Date |
| isActive | Boolean (default true) |
| preferences | `{ theme: light\|dark\|system, notifications: { onSuccess, onFailure, onEscalation } }` |

### Workflow
| Field | Type / values |
|---|---|
| name | String ≤ 120 (default "Untitled workflow") |
| description | String ≤ 2000 |
| owner | ObjectId → User (indexed) |
| status | `draft` \| `active` \| `paused` \| `archived` |
| trigger | `{ type, config }` — derived from the trigger node on every save |
| nodes | `[{ id, type: 'agentNode', position: {x,y}, data: { label, nodeType, category, config } }]` |
| edges | `[{ id, source, target, sourceHandle, targetHandle, label }]` |
| version | Number, +1 on every save |
| tags | [String], lowercase, de-duplicated, ≤ 20 |
| generatedBy | `manual` \| `openrouter` \| `gemini` \| `rule-based` |
| sourcePrompt | String |
| executionCount, lastExecutedAt | updated when a run is created |

### Execution
| Field | Type / values |
|---|---|
| workflow, workflowName, owner | refs + name copy (survives workflow deletion) |
| workflowSnapshot | `{ nodes, edges, trigger, version }` — immutable copy taken at run time |
| status | `PENDING` \| `RUNNING` \| `COMPLETED` \| `FAILED` \| `RETRYING` \| `PAUSED` \| `CANCELLED` (exactly these seven) |
| currentNodeId | String |
| nodeStates | `nodeId → { status: pending\|running\|success\|failed\|skipped, output, error, attempts, startedAt, completedAt, durationMs }` |
| plan | ordered node ids from the planner |
| input / output | Mixed; output = outputs of the last successful nodes |
| error | `{ code, message, classification, nodeId }` |
| retryCount | step retries during the run |
| startedAt, completedAt, durationMs | |
| plannerConfidence | 0–1 |
| langGraph | `available` \| `not-installed` |
| triggeredBy | `manual` \| `schedule` \| `webhook` \| `event` \| `retry` |
| retryOf | ObjectId of the run this retried |

### ExecutionLog
`execution, workflow, nodeId, agent (planner|execution|validation|recovery|monitoring), level (info|warning|error|success), eventType, message, metadata (redacted), seq (process-wide monotonic), timestamp`. Indexed on `{ execution, seq }`.

Event types in use: `execution.queued`, `execution.started`, `execution.resumed`, `plan.created`, `plan.failed`, `node.started`, `node.completed`, `node.skipped`, `validation.passed`, `validation.failed`, `recovery.retry`, `recovery.escalate`, `execution.paused`, `execution.cancelled`, `execution.completed`, `execution.failed`, `execution.pause_requested`, `execution.resume_requested`, `execution.cancel_requested`, `execution.crashed`, `execution.interrupted`.

### Integration
`owner, provider (gmail|slack|google-sheets|discord|openrouter|gemini), status (connected|disconnected|error|expired), enabled, scopes, accountLabel, accessTokenEncrypted, refreshTokenEncrypted (both select:false, never returned), expiresAt, metadata (e.g. {guildId}, {teamId}), lastError, lastCheckedAt`. Unique on `{ owner, provider }`.

### Notification
`owner, workflow, execution, type (execution.completed|execution.failed|execution.escalated|integration.expired|workflow.updated|system), title ≤ 200, message ≤ 2000, read`.

### AgentMemory
`workflow, execution, agent, key, value, confidence (0–1), scope (execution|workflow)`. Written by the planner (`plan`) and recovery (`failures.<nodeId>`).

---

## 9. Node catalog

Defined once in `server/src/services/nodeCatalog.js`, served at `GET /api/workflows/catalog`, and used by the palette, config panel, AI generator, graph validation and the validation agent.

Each node: `type, category, label, icon (catalog icon name), description, provider?, handles?, configSchema[{name,label,type,required,options?,default?,placeholder?}], outputs[]`.
Field types: `text | textarea | email | number | select | boolean | json | cron`. `*` = required.

| Category | Type | Config | Outputs |
|---|---|---|---|
| trigger | `trigger.manual` | sampleInput (json) | input, triggeredAt |
| trigger | `trigger.schedule` | cron*, timezone | triggeredAt |
| trigger | `trigger.webhook` | method* (POST/GET), secret | body, headers, query |
| trigger | `trigger.gmail.newEmail` | query, label | from, to, subject, body, messageId, receivedAt |
| trigger | `trigger.slack.newMessage` | channel*, keyword | text, user, channel, ts |
| action | `action.gmail.send` | to* (email), cc, subject*, body* | messageId, threadId |
| action | `action.gmail.read` | query, maxResults | messages, count |
| action | `action.slack.postMessage` | channel*, text* | ts, channel |
| action | `action.discord.postMessage` | channelId*, content* | messageId |
| action | `action.sheets.appendRow` | spreadsheetId*, sheetName* (Sheet1), values* (json) | updatedRange, updatedRows |
| action | `action.sheets.readRange` | spreadsheetId*, range* | values, rowCount |
| action | `action.http.request` | method*, url*, headers (json), body (json) | status, data |
| ai | `ai.generateText` | prompt*, temperature | text |
| ai | `ai.summarize` | text*, maxWords | summary |
| ai | `ai.extractFields` | text*, fields* (comma list) | fields |
| ai | `ai.classify` | text*, categories* (comma list) | category, confidence |
| logic | `logic.condition` | field*, operator* (equals, notEquals, contains, greaterThan, lessThan, exists), value — **handles: true / false** | result |
| logic | `logic.delay` | seconds* (max 3600) | waitedSeconds |
| logic | `logic.transform` | mapping* (json) | result |
| logic | `logic.merge` | mode* (object / array) | result |

**Templates:** config values reference earlier outputs with `{{nodeId.output.path}}` (`utils/templateResolver.js`). AI models sometimes leave out `.output`; it is put back when a workflow is generated and again when it runs, for ids of nodes in that workflow. A value that is exactly one template resolves to the raw value (object, number); templates inside text are stringified. Unresolvable references become `""`; other text in `{{ }}` can be meant for another service, so it stays as it is. The timeline warns about both. JSON fields are parsed first, then templates inside them are resolved.

---

## 10. Workflow graph rules

`validateGraph(nodes, edges)` returns `{ valid, errors, warnings }`.

**Errors (save is refused, 400):** duplicate node id, unknown node type, edge to a missing node, self-loop, more than one trigger, an edge into a trigger.

**Warnings (draft saves, activation and runs may be blocked):** `MISSING_FIELDS`, `NO_TRIGGER`, `EMPTY`, `CYCLE`, `DISCONNECTED`, `INVALID_CRON`, `INVALID_TIMEZONE`.

- Setting `status: active` requires **zero** warnings.
- Running requires no errors and none of `NO_TRIGGER`, `EMPTY`, `CYCLE`; missing fields are caught at run time by the validation agent.
- Archived workflows cannot be run (409).
- **Optimistic concurrency:** `PUT /workflows/:id` may send `version`; if it differs from the stored version the save is rejected with 409 ("changed elsewhere, reload").
- Saving sanitises the graph: unknown config keys and non-primitive values are dropped, strings capped at 10 000 chars, ≤ 200 nodes, ≤ 500 edges.

---

## 11. AI workflow generation

`POST /api/workflows/generate { prompt, save? }` → `{ workflow, generatedBy, attempts[], saved }`. Rate limited to 20/min.

**Provider order:**
1. **OpenRouter** (if `OPENROUTER_API_KEY`), `response_format: json_object`, 45 s timeout.
2. **Gemini** via `@google/genai` on API version `v1beta` (if `GEMINI_API_KEY`), `responseMimeType: application/json`, 45 s timeout per model, 75 s in total.
3. **Rule-based builder** — always succeeds, no network.

The system prompt lists the whole catalog (types, required fields, outputs, handles) and the rules (one trigger with id `trigger`, others `n1…`, fill required fields, use templates, condition edges use `sourceHandle: true|false`). The response is parsed (code fences stripped), node types checked, config values coerced to field types (arrays for json fields become JSON strings), laid out, sanitised and validated. Any structural problem, unknown type, cycle or disconnected node falls through to the next provider; each attempt is reported (`{ provider, ok, error?, ms }`).

**When a Gemini model fails** (`callGemini` in `aiService.js`, shared with the AI nodes), the next one is asked straight away:
- **Order:** `GEMINI_MODEL` if set → newest full-size Flash → every Flash-Lite, newest first → older full-size Flash → previews. The list comes from Google's ListModels (re-read every 6 h; a built-in list is used if that fails). Lite comes second because it has its own capacity, while Google serves several full-size names from one model, so "the next newest" is often the same overloaded model.
- **Resting:** a model that fails is tried last for 5 minutes (6 hours if it does not exist for the key), so later steps and retries start with a different one.
- **All of them fail:** the error is `RATE_LIMIT` or `TRANSIENT` if waiting can help, otherwise `API_FAILURE`. Once every model has been asked it carries `retryAfterMs` (at least 30 s, or longer if Google says so).

**Rule-based builder** (`ruleBasedGenerator.js`) detects:
- **Trigger:** schedule phrases → cron (e.g. "every weekday at 9am" → `0 9 * * 1-5`), webhook, "when a Slack message is posted", "when an email/invoice arrives" (with `from:` / `subject:` filters), else manual.
- **Steps, ordered by mention:** summarize, classify, extract, generate (also translate and rewrite), sheet append/read, send email, Slack, Discord, HTTP, "wait N seconds". Pages and sheets that are read come first, and a result is made before it is delivered ("email me a summary" → summarize → send).
- **Values:** addresses (never the sender's), `#channels`, URLs, quoted text, the categories and fields the prompt names. Words inside quotes, links, addresses and channel names do not count as commands.
- **Wiring:** AI steps read the content itself (the email with sender, date and subject; the message; the page), never another AI step's output. Sheets get one column per result. Messages get the summary or written text, with the category; a category on its own is sent with the text it describes. If the prompt does not say what to work on, the field stays empty and the editor marks it "Required".
- **Invoice pattern:** new email → extract fields → append to sheet → (summarize) → Slack `#finance`, unless another channel or email is named.
- **Names** describe the flow, e.g. "Schedule: HTTP request → Summarize → Send email".

**Layout** (`graphLayout.js`): longest-path columns left to right (300 px), rows centred (140 px), "true" branches above "false".

---

## 12. Agentic execution engine

### Lifecycle
1. `POST /workflows/:id/execute` → `Execution` created `PENDING` with an immutable snapshot → job queued → `202 { execution }`.
2. Worker picks the job → conditional transition to `RUNNING` → `orchestrator.run()`.
3. Final transition is conditional on the run still being `RUNNING|RETRYING`, so an API pause/cancel is never overwritten.
4. On `COMPLETED` → `execution.completed` notification. On `FAILED` → `execution.escalated` (or `execution.failed`) notification.

### Agents (pure modules in `server/src/agents`)

| Agent | Job |
|---|---|
| **Planner** | Finds the single trigger, keeps nodes reachable from it, orders them (Kahn's algorithm), fails with `PLANNING_FAILED` on a loop, and scores confidence (1.0 minus 0.25 per node missing required fields, 0.05 per provider dependency, 0.1 per template referencing a node that doesn't run earlier, 0.05 per unreachable node; floor 0.05). Emits reasoning lines. |
| **Validation** | Before a step: required fields present after template resolution, numbers numeric, emails valid, selects in range. After: every declared output key present. Failures raise `MISSING_FIELDS`. |
| **Execution** | Runs one node: trigger outputs from the run input (manual uses `sampleInput` when input is empty); actions via `deps.integrations.execute(provider, action, config)`; AI via `deps.ai.runTask`; logic locally (condition comparison, interruptible delay, transform, merge). |
| **Recovery** | Classifies the error and decides `retry_with_backoff` or `escalate` (table below). |
| **Monitoring** | Turns every step into a timeline event (redacting anything that looks like a token/secret/password, truncating long strings) and hands it to the sink, which writes one `ExecutionLog` and emits one socket event. |

### Recovery rules

| Classification | When | Decision |
|---|---|---|
| `MISSING_FIELDS` | code `MISSING_FIELDS` / `PLANNING_FAILED` | escalate |
| `AUTH_EXPIRED` | code, or 401 / invalid_grant / token expired / unauthorized | escalate |
| `API_FAILURE` | code `API_FAILURE` or an escalate marker; other 4xx | escalate |
| `RATE_LIMIT` | code, or 429 / rate limit / quota | retry, waits 2 s, 4 s, 8 s |
| `TRANSIENT` | code, or timeout / ECONNRESET / fetch failed / 5xx | retry, waits 1 s, 2 s, 4 s |

Any error whose code or message contains `INTEGRATION_NOT_CONNECTED`, `MISSING_CREDENTIAL`, `PERMISSION_DENIED`, `SERVICE_DISABLED` or `accessNotConfigured` **escalates immediately, never retries**. After 3 retries a step escalates. While waiting the run is `RETRYING`.

An error may carry `retryAfterMs`, the shortest wait that can help. It replaces the 1 s / 2 s base and still doubles each time, up to 2 minutes: when every Gemini model is overloaded the waits are 30 s, 60 s, 120 s.

### Orchestrator
- Phases: `planPhase` then repeated `stepPhase` until an outcome.
- When `@langchain/langgraph` is installed (it is), the phases run as a LangGraph `StateGraph` (`planner → step ↺ → END`); otherwise as a plain loop. Every run records `langGraph`.
- **Branching:** a node runs only if at least one incoming edge is active (source succeeded and, for `sourceHandle`, the source's `result` matches `true|false`); otherwise it is `skipped`.
- **Pause / cancel** are checked before each node and during delays and retry waits (`deps.control.check()` reads the run's status).
- **Resume** reuses `nodeStates`: finished nodes are skipped, a node interrupted mid-step re-runs. A resume that arrives while the previous loop is still stopping is picked up in the same process (no double execution).
- **Server restart:** runs that were mid-step become `FAILED` with `INTERRUPTED` (re-running could repeat side effects such as sending an email twice); `PENDING` runs are kept when the queue is BullMQ.

### AI nodes
`aiService.runTask(nodeType, config)` uses the provider chain with task-specific prompts (summarize to N words, classify into given categories returning JSON, extract given fields as JSON). With **no** provider configured, a deterministic **offline stand-in** runs instead (word-limited summary, keyword classification, regex extraction for amounts/emails/dates/vendors, `[offline] …` text) and marks outputs `_provider: 'offline'`. Real answers carry `_provider` and `_model`; both also appear in the step's timeline details.

### Controls
| Action | Allowed from | Result |
|---|---|---|
| Pause | PENDING, RUNNING, RETRYING | PAUSED (stops before the next step) |
| Resume | PAUSED | RUNNING (continues, no repeated steps) |
| Cancel | PENDING, RUNNING, RETRYING, PAUSED | CANCELLED |
| Retry | COMPLETED, FAILED, CANCELLED | New execution from the same snapshot, `triggeredBy: retry`, `retryOf` set |

Invalid transitions return 409.

---

## 13. Integrations

### Provider interface (`integrations/baseIntegration.js`)
`isConfigured()`, `requiredEnv()`, `getAuthUrl(state)`, `handleCallback(query)`, `refreshToken(creds)`, `testConnection(creds)`, `execute(action, config, creds)`, `revoke(creds)`, plus a `request()` helper (20 s timeout, maps HTTP failures: 401 → `AUTH_EXPIRED`, 429 → `RATE_LIMIT`, 5xx → `TRANSIENT`, 403 → `SERVICE_DISABLED` / `PERMISSION_DENIED`, other → `API_FAILURE`). Providers never touch the database.

| Provider | Auth | Scopes / permissions | Actions |
|---|---|---|---|
| Gmail | Google OAuth 2.0 (offline, consent) | `openid email gmail.send gmail.readonly` | `send` (RFC 2822 MIME, UTF-8 subjects encoded, recipients validated), `read` (≤ 25, metadata + snippet) |
| Google Sheets | Google OAuth 2.0 | `openid email spreadsheets` | `appendRow` (accepts a pasted sheet URL; row or rows), `readRange` |
| Slack | Slack OAuth v2 | `chat:write chat:write.public channels:read channels:history` | `postMessage` (maps `{ok:false}` errors: invalid_auth/token_revoked → AUTH_EXPIRED, not_in_channel/missing_scope → PERMISSION_DENIED, ratelimited → RATE_LIMIT) |
| Discord | OAuth2 `bot` scope adds the bot to a server (permissions 3072: view + send) | posts with `DISCORD_BOT_TOKEN` | `postMessage` (numeric channel id, ≤ 2000 chars, mentions disabled) |

**Sheet rows:** `appendRow` asks Google for the range `'Sheet1'!A:A`, so a row always starts in column A, under the last block of cells that touches that column. With only the tab's name, Google uses the last block in the whole tab, and an empty cell inside a row is enough to split it into two blocks. The quotes keep a tab called `Q1` from being read as a cell. A range typed as the sheet name (`Sheet1!C:C`) is used as it is, for a table that starts in another column. Without a heading row, a row whose first cell is empty can end up below a newer one.

**Sheet cells:** `appendRow` sends them as `USER_ENTERED`, so `7670` and `2027-02-10` become a number and a date. Text that starts like a formula (`=`, `+`, `-`, `@`) gets an apostrophe in front, which Sheets hides, and stays plain text; negative numbers stay numbers. A formula typed into the step itself becomes text too, because by then it looks the same as text from an email.

### OAuth flow
1. `GET /api/integrations/oauth/:provider/start` (authenticated) → `{ url }`. The client navigates there (a redirect cannot carry the JWT).
2. `state` is a JWT (`purpose: oauth`, user id, provider, random nonce) that expires in **10 minutes** and is **single use**.
3. `GET /api/integrations/oauth/:provider/callback` (public; `google` is the shared Gmail/Sheets path) verifies the state, exchanges the code, encrypts tokens, upserts the record, and redirects to `CLIENT_URL/integrations?connected=<provider>` or `?error=<CODE>&provider=<p>`.
4. Error codes: `OAUTH_STATE_INVALID`, `OAUTH_STATE_REUSED`, `OAUTH_PROVIDER_MISMATCH`, `ACCESS_DENIED`, `PERMISSION_DENIED`, `OAUTH_EXCHANGE_FAILED`.

### Tokens
- AES-256-GCM with `CREDENTIAL_ENCRYPTION_KEY`, format `v1:<iv>:<tag>:<cipher>`, random IV per value.
- Decrypted only inside `integrationService` at call time; never returned by the API or logged.
- Refreshed automatically when within 60 s of expiry. On `AUTH_EXPIRED` the service refreshes once and retries; if that fails the integration is marked **expired**, the user gets an `integration.expired` notification, and later runs fail fast with `AUTH_EXPIRED`.
- Missing / disconnected / disabled → `INTEGRATION_NOT_CONNECTED`.

### HTTP request node
Built into `integrationService` (no credentials). Blocks `localhost`, `*.localhost`, `*.internal` and private/loopback/link-local IPs after DNS lookup (`PERMISSION_DENIED`) unless `ALLOW_PRIVATE_HTTP_TARGETS=true`; no redirects followed; 20 s timeout; responses capped at 100 KB; status codes mapped like providers.

---

## 14. Queue and schedules

- Queue name: `workflow-executions`. Jobs: `run { executionId, resume? }` and `scheduled { type: 'schedule', workflowId, ownerId }`.
- **BullMQ** when `REDIS_URL` connects within 5 s (`maxRetriesPerRequest: null`); job defaults `attempts: 3`, exponential backoff from 2 s, keep last 1000 completed/failed. These retries cover infrastructure failures; step retries happen inside the orchestrator.
- **In-memory fallback** with the same interface (same attempts/backoff), concurrency 2.
- **Schedules:** only workflows that are **active** and whose trigger is `trigger.schedule` with a valid cron and timezone. Schedule id `wf:<workflowId>`. Synced on create / update / delete and on boot (stale schedules removed). BullMQ uses `upsertJobScheduler`; the in-memory queue uses `utils/cron.js` (5 fields, `*`, lists, ranges, steps, month/day names, `0` or `7` = Sunday, day-of-month OR day-of-week when both set, IANA timezones) checked at each minute boundary. A fired schedule creates an execution with `triggeredBy: schedule`.
- `GET /workflows/:id` returns `schedule: { active, nextRunAt }`.

---

## 15. Real-time layer

- Socket.IO on the API's HTTP server; CORS limited to `CLIENT_URL`.
- **Auth:** `io(url, { auth: { token } })` with the same JWT; bad or missing token → `connect_error: UNAUTHORIZED`.
- **Rooms:** every socket joins `user:<userId>`. `execution:subscribe(id, ack)` joins `execution:<id>` after an ownership check (admins may subscribe to any); max 20 subscriptions per socket. `execution:unsubscribe(id)`.
- **Events**
  - `agent:planner | agent:execution | agent:validation | agent:recovery | agent:monitoring` — payload `{ id, executionId, workflowId, nodeId, agent, level, eventType, message, metadata, seq, timestamp }`
  - `execution:status` — `{ executionId, workflowId, status, currentNodeId, retryCount, error, durationMs }`
  - `notification:new` — the notification document
- Each event is emitted **once** to `[execution:<id>, user:<owner>]` together, so a socket in both rooms gets one copy.
- Clients fall back to polling (every 2 s) only while disconnected, and reload on reconnect to fill gaps.

---

## 16. Notifications

Created by `notificationService.create()` for run completed / failed / escalated and integration expired, unless the user turned that type off in `preferences.notifications`. Pushed live as `notification:new`. The client shows a toast, increments the bell badge, and lists them in the drawer (links go to the run, the workflow, or `/integrations`).

---

## 17. API reference

Base URL `/api`. All routes except health, register, login and the OAuth callback/error need `Authorization: Bearer <jwt>`. Resources are scoped to the owner (admins can read others' workflows and executions).

**Rate limits:** login 5 failed attempts / 15 min / IP (successful logins don't count); register 10 / hour; generate 20 / min; everything else 300 / min. Body limit 1 MB.

### Health
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | status, uptime, env; services: mongo mode, redis, queue, socket, langGraph, AI and OAuth providers, credential encryption |

### Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | `{ name, email, password }` (≥ 8 chars, a letter and a number) → 201 `{ user, token }`; 409 duplicate email |
| POST | `/auth/login` | `{ email, password }` → `{ user, token }`; updates `lastLoginAt` |
| GET | `/auth/me` | current user |

### Workflows
| Method | Path | Notes |
|---|---|---|
| GET | `/workflows/dashboard` | counts by status, recent workflows, execution stats (today, total, completed, failed, running, successRate), recent executions |
| GET | `/workflows/catalog` | node catalog |
| GET | `/workflows` | `?search=&status=&tag=&sort=&page=&limit=` → items (with nodeCount, nodeTypes), meta with all tags |
| POST | `/workflows` | create |
| POST | `/workflows/generate` | `{ prompt, save? }` |
| GET | `/workflows/:id` | includes `validation` and `schedule` |
| PUT | `/workflows/:id` | update (optional `version` for concurrency); +1 version |
| POST | `/workflows/:id/duplicate` | "(copy)", v1, draft |
| POST | `/workflows/:id/execute` | `{ input? }` → 202 execution |
| DELETE | `/workflows/:id` | past executions keep their snapshot |

Fixed paths (`dashboard`, `catalog`, `generate`) are registered before `/:id`.

### Executions
| Method | Path | Notes |
|---|---|---|
| GET | `/executions` | `?status=&workflowId=&sort=&page=&limit=`; list omits snapshot nodes/edges, nodeStates, input, output; `meta.failed` counts the failed runs |
| GET | `/executions/:id` | full document |
| GET | `/executions/:id/timeline` | `{ executionId, status, events[] }` ordered by `seq` |
| POST | `/executions/:id/pause` · `/resume` · `/cancel` | see §12 |
| POST | `/executions/:id/retry` | 202 new execution |
| DELETE | `/executions/:id` | a finished run with its logs, agent memory and notifications → `{ deleted }`; 409 while it is still running |
| DELETE | `/executions?status=FAILED&workflowId=` | all of the user's runs with that finished status (`status` is required) → `{ deleted }` |

### Integrations
| Method | Path | Notes |
|---|---|---|
| GET | `/integrations` | `{ integrations[], encryptionConfigured, ai: { openrouter, gemini } }` — never tokens |
| GET | `/integrations/status` | per-provider health |
| GET | `/integrations/oauth/:provider/start` | `{ url }`; 400 with the missing env vars if unconfigured |
| GET | `/integrations/oauth/:provider/callback` | public; redirects to the client |
| GET | `/integrations/oauth/error` | public; `{ code, provider, message, retry }` |
| POST | `/integrations` | `{ provider, enabled }` enable/disable a connected integration |
| POST | `/integrations/:provider/test` | runs `testConnection` |
| DELETE | `/integrations/:provider` | revokes (best effort) and wipes tokens |

`:provider` ∈ `gmail`, `google-sheets`, `slack`, `discord`.

### Notifications
| Method | Path | Notes |
|---|---|---|
| GET | `/notifications` | `?limit=&unreadOnly=` → items + `meta.unread` |
| PATCH | `/notifications/read-all` | |
| PATCH | `/notifications/:id/read` | |

---

## 18. Frontend

### Pages
| Route | What it shows |
|---|---|
| `/` | Landing page (always light): floating nav, hero, three-card showcase, word-by-word tagline, benefits, how it works, five agents, FAQ, final CTA, footer. Logged-in users go to `/dashboard`. |
| `/login`, `/register` | Auth forms with client validation, `?next=` redirect (same-site paths only), auto-login after register. |
| `/dashboard` | Welcome, metric cards, recent workflows, platform status, live AI agent activity feed, recent executions; refreshes when runs start or finish. |
| `/workflows` | Cards with search, status/tag filters, sort, pagination, duplicate/delete; "Generate with AI" and "New workflow" (modal creates a workflow with a manual trigger). |
| `/workflows/builder` | Prompt box + examples (Ctrl+Enter), canvas preview, "generated by" and fallback notes, execution plan with agent badges, checks; Save opens the editor. |
| `/workflows/[id]` | Editor: palette (left), canvas (centre), node config or workflow settings (right), toolbar (save with Ctrl+S, duplicate, delete, Run — saves first if needed), bottom run panel with live timeline, controls and status rings on nodes; unsaved-changes guard. |
| `/executions` | Table with status/workflow filters, sort, pagination, live updates. Finished runs can be deleted one by one, or all failed ones at once (both ask first). |
| `/executions/[id]` | Status, duration, retries, planner confidence, LangGraph flag, error, steps with per-node state, output, live agent timeline, controls. |
| `/integrations` | A card per provider (status, account, permissions, last error, Connect/Reconnect/Test/Enable/Disconnect, missing env hint), AI provider status, encryption warning; handles `?connected=` / `?error=` once. |

### State (Zustand)
- `authStore` — `{ user, token }` persisted; `useAuthHydrated()` reports when the persisted value has loaded (avoids SSR mismatch).
- `uiStore` — theme (persisted), mobile sidebar, toasts.
- `workflowStore` — catalog, editor graph (`nodes`, `edges`, selection, `dirty`), actions (`onNodesChange` via changeset, `onConnect`, `addNode`, `updateNodeConfig`, `selectNode`, `setRunStatuses`, `loadDraft`, `toPayload`). Select/dimension changes don't mark the graph dirty.
- `notificationStore` — items, unread count, drawer open state.

### Hooks and services
- `useSocket()` shared authenticated connection + connected flag; `useExecutionStream(id)` socket-driven execution + timeline with polling fallback; `useUnsavedChangesGuard(dirty)`; `useReveal(ref)` IntersectionObserver scroll reveals.
- `services/*Api.js` wrap each API area; `api.js` adds the JWT, logs out on 401, and extracts error messages.

### Canvas
Custom `agentNode` card (category accent, icon, label, missing-field warning, run-status ring: running blue pulse, success green, failed red, skipped dimmed). Triggers have no input handle; condition nodes have `true`/`false` outputs. Smooth-step edges with arrows, snap to a 20 px grid, minimap, controls, Delete/Backspace removes selection, drop from palette or click to add at centre. Connections into triggers, self-loops and duplicate edges are refused.

---

## 19. Design system

The visual language follows the **Autonomous Ops** design (MotionSites), constrained by the landing-page design guidelines.

**Typeface:** Geist Sans everywhere (Geist Mono for IDs, events and code). No italics, no weights above bold.

**Colour tokens** (`tailwind.config.js`)
| Token | Value | Use |
|---|---|---|
| `brand-500` | `#ff6900` | signature accent: marks, active icons, focus rings, chips, highlights |
| `brand-700/800` | `#c24e02` / `#9a3e06` | orange **text** on white (AA contrast) |
| `brand-50/100` | `#fff6ef` / `#ffe4d1` | tints, badges |
| `page` | `#f0f0f0` | app and landing background |
| `peach` | `#ffe9da` | card borders |
| neutrals | Tailwind `stone` | warm greys throughout |
| dark background | `#131209` | dark mode (app only) |

**Rules**
- Primary buttons are **ink** (`stone-900`, white text). White on `#ff6900` fails AA contrast, so orange is an accent, never a filled button with text.
- Cards: white, `rounded-2xl`, peach border, warm `shadow-card` (`0 1px 3px rgb(44 35 29/4%), 0 8px 24px rgb(44 35 29/7%)`); `shadow-lift` for emphasis.
- Flat backgrounds only; the one gradient is the hero heading text (`#000 → #666`).
- Named text styles in `globals.css`: `heading-1…6`, `title-1…5`, `body-3/5/6`, `button-md/sm`, `caption-3…5`, all on Tailwind's type scale. Headings use `text-wrap: balance`, paragraphs `pretty`.
- Motion: `ease-out` = `cubic-bezier(0.22,1,0.36,1)`, 300 ms for colour, 500–700 ms for movement, transform/opacity only, reduced motion respected.
- Icons: Phosphor (`…Icon` names). Node icons map from catalog names in `utils/nodeIcons.js` (e.g. `MessageSquare → SlackLogoIcon`, `MessageCircle → DiscordLogoIcon`, `Mail → EnvelopeSimpleIcon`, `Sheet → TableIcon`).
- Agent colours: planner violet, execution blue, validation amber, recovery red, monitoring green.
- Logo: ink tile with an orange node-path "A" (`components/Logo`, `public/favicon.svg`).

**Landing page specifics**
- Hero copy: "Automations that / recover on their own." with one CTA "Start building free" and "Free to run locally. No API key needed to start."
- Three-card showcase (`HeroTriptych`): *See every run* (bar chart of agent events), *Describe it once* (prompt + orange Automate pill + cursor; shown first on phones), *Recovers on its own* (canvas-drawn converging ribbons with retry / confidence / escalation tags). Cards enter centre-out. Figures in the cards are illustrative.
- Copy contains no hyphens inside sentences and no invented customer facts.
- Checked at 390 px: no horizontal scroll, CTA on the first screen, full-height mobile menu.

---

## 20. Security

- bcrypt cost 12; passwords never returned.
- JWT on every protected route and on the socket handshake; client logs out on 401.
- helmet headers; CORS and Socket.IO limited to `CLIENT_URL`; rate limits (§17); 1 MB body limit.
- `express-validator` on bodies, params and queries; Mongo ids validated.
- Ownership checks on every workflow, execution, integration and notification; socket room subscription checks ownership.
- OAuth `state` signed, 10-minute, single use; tokens AES-256-GCM at rest; decrypted only at call time; never logged (monitoring redacts token/secret/password/authorization/api-key keys).
- HTTP node blocks private network targets (SSRF) by default.
- Missing or expired credentials surface as `INTEGRATION_NOT_CONNECTED` / `AUTH_EXPIRED`, never a generic 500.
- `.env` files are git-ignored; `.env.example` files contain no secrets.

---

## 21. Testing and verification

`npm test` in `server/` runs the committed suite with Node's built-in test runner (no extra packages, about 10 seconds). `tests/helpers.js` blanks every key and address first, so no test can reach a real service or database. GitHub Actions runs it on every push.

| File in `server/tests` | Checks |
|---|---|
| `planner.test.js` | order, loops, exactly one trigger, loose steps, confidence score |
| `recovery.test.js` | waits of 1/2/4 s, 2/4/8 s and 30/60/120 s, giving up after 3 retries, errors that are never retried |
| `run.test.js` | whole runs through the orchestrator: retry without repeating steps, expired login, input and output checks, branches, pause/resume, cancel, redaction |
| `sheets.test.js` | the row sent to a pretend Google Sheets, also in a whole run: it starts in column A of the right tab, text that starts like a formula becomes plain text, phone numbers keep their plus sign, numbers, amounts and dates are not changed |
| `aiFallback.test.js` | the real Google SDK against a pretend Gemini: overloaded models, wrong key, odd answers, workflows that are refused |
| `builder.test.js` | 98 everyday requests (`fixtures/requests.js`) and 1,000 generated wordings, each run through the orchestrator by `checkWorkflow.js`: every AI step gets the real content, every result is delivered, no blank or raw values |
| `api.test.js` | the real API on an in-memory database: sign-in, one sentence to a finished run, privacy between users, deleting runs |

Further checks were run during the build with scripts that are not in the repository, and all passed:

| Suite | Checks |
|---|---|
| Phase 1 API | register/duplicate/weak password, `/me` with valid/missing/bad token, login rate limit 401×5 → 429, 404 shape |
| Phase 2 API | create/sanitise, version bump, stale version 409, activation checks, structural errors, duplicate, search/filter, dashboard, ownership |
| Phase 3 | 9 rule-based prompts, generate endpoint, mocked OpenRouter success / bad type / non-JSON fallback |
| Phase 4 API (24) | AI + logic branching run, Gmail `INTEGRATION_NOT_CONNECTED` escalation without retry, missing fields, SSRF block, pause/resume without repeating steps, cancel, retry, lists, dashboard, notifications |
| AI fallback (47) | real SDK and orchestrator against a fake Gemini: busy, hanging, rate-limited, missing and misconfigured models, all models down, recovery after an outage, cancel while waiting, invalid key, OpenRouter failing alongside |
| Phase 5 (32) | OAuth URL, callback, encrypted storage, state reuse/tamper/mismatch, cancel, Gmail MIME, token refresh, revoked → expired + notification, Sheets, Slack error mapping, Discord, enable/disable, test, disconnect, no tokens in logs |
| Phase 6 unit (17) | cron parse/match/timezones, invalid cron/timezone flags, queue retry backoff, scheduler, Redis fallback |
| Phase 6 live (18) | socket auth, room ownership, one event per log, status stream, live notification, no cross-user leak, cron fire, draft not scheduled, pause removes schedule |
| Browser | each phase's UI flow, plus the redesign at desktop and 390 px |

**Acceptance (end to end):** register → connect Gmail and Slack → generate "summarize 'Q3 revenue grew 12%' and email it to me@example.com and post it to #general" → edit a node → save → run → watch planner/execution/validation/recovery/monitoring stream live → pause and resume → see COMPLETED → receive the email and Slack message → success notification in the drawer → reopen the run and read the full timeline. *(Steps needing real OAuth apps are not yet verified.)*

Before calling any change done: `npm test` in `server/` and `npx next build` in `client/` must succeed, and the API must boot with no env vars set.

---

## 22. Known limitations and roadmap

**Limitations**
- Planner, validation and recovery are rule based; only generation and AI nodes use a model.
- The rule-based builder makes straight-line workflows; "if it is urgent, …" becomes a branch only when an AI provider builds the graph.
- Event triggers (Gmail new email, Slack message, webhook URL) don't fire on their own yet.
- No loop / switch / filter / code nodes; no sub-workflows.
- Per-user AI keys are not supported (server keys only).
- No Settings page, no privacy/terms pages, no automated tests for the client.
- BullMQ (real Redis), Discord and OpenRouter are untested against live services.
- Single-process assumptions in pause/resume coordination (`activeRuns` set).

**Roadmap (suggested order)**
1. AI-powered recovery: propose a corrected config or field mapping, retry or ask for approval, and explain failures in plain English.
2. Human approval gates for low-confidence plans.
3. Missing logic nodes: switch, filter, loop over items, set variable, wait for webhook.
4. Real triggers: webhook URLs, Gmail/RSS polling, Slack events, fixed interval.
5. More actions on existing providers (Gmail reply/label, Sheets update/find, Slack DM/reaction).
6. New providers (Notion, GitHub, Telegram, Airtable, Calendar, Postgres).
7. Settings page, automated tests for the client.

---

## 23. Build history

| Step | Delivered |
|---|---|
| Phase 1 | Express + Next.js scaffold, Mongo with in-memory fallback, JWT auth, rate limits, AppShell, landing/login/register/dashboard |
| Phase 2 | Workflow model + catalog, CRUD/versions/duplicate, list page, React Flow editor, dashboard metrics |
| Phase 3 | AI generation chain, rule-based builder, auto layout, builder page |
| Phase 4 | Execution models, five agents + LangGraph orchestrator, pause/resume/cancel/retry, executions pages, editor run panel |
| Phase 5 | Encrypted OAuth integrations for Gmail, Sheets, Slack, Discord; Integrations page |
| Phase 6 | BullMQ + in-memory queue, cron schedules, Socket.IO, live timeline/dashboard/list, notifications drawer |
| Redesign | Autonomous Ops visual language, Geist, orange accent with ink buttons, new landing page |
| Icons | lucide → Phosphor across the client |

Bugs found and fixed along the way include: Zustand persist hydration flag, React Flow v13 `forceColorMode`, duplicate socket events across rooms, OAuth toast firing twice, in-memory Mongo failing on a full system drive, `node --watch` restarting on `npm install`, error misclassification on messages containing "network".

---

## 24. Rules for AI coding agents

1. Treat this file as the source of truth; if code and spec disagree, raise it before changing either.
2. Keep `client/` and `server/` separate; follow the folder layout in §4.
3. Controllers stay thin; Mongo only in services; agents stay pure; integrations only through `integrationService`.
4. Every agent step: one `ExecutionLog` and one socket event.
5. Use the exact enums in this spec; don't invent statuses, agents, providers or classifications.
6. Secrets only from `process.env` via `config/env.js`; never log tokens.
7. Keep the zero-external-services fallbacks working.
8. Frontend calls must match the response shapes in §7 and §17.
9. Follow the design system in §19 (ink primary buttons, peach cards, Phosphor icons, named text styles).
10. Work in small, verifiable steps; report the files changed and how you verified them.

**Mini-spec template for follow-up fixes**

```
Feature:   <exact feature, e.g. "recovery agent escalation rules">
File(s):   <e.g. server/src/agents/recoveryAgent.js>
Now:       <current behaviour>
Expected:  <1–2 sentences>
Cases:     <inputs it must handle>
Scope:     Fix only this. Don't refactor unrelated code. Report changed files.
```
