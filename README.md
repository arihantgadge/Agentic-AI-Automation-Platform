# Agentflow

**AI workflow automation that recovers on its own.**

[![Tests](https://github.com/arihantgadge/Agentic-AI-Automation-Platform/actions/workflows/tests.yml/badge.svg)](https://github.com/arihantgadge/Agentic-AI-Automation-Platform/actions/workflows/tests.yml)

Describe an automation in plain English. Agentflow turns it into an editable workflow across Gmail, Google Sheets, Slack and Discord, then runs every step through a chain of agents that plan, validate, execute, recover and report, with each step streamed live to your browser.

<!-- To show a screenshot, save one as docs/screenshot.png and remove the comment markers around the next line. -->
<!-- ![Agentflow dashboard](docs/screenshot.png) -->

---

## Contents

- [Features](#features)
- [How a run works](#how-a-run-works)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Tests](#tests)
- [Deployment](#deployment)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Architecture](#architecture)
- [API overview](#api-overview)
- [Security](#security)
- [Status and limitations](#status-and-limitations)
- [Roadmap](#roadmap)

---

## Features

- **Prompt to workflow:** type a sentence such as *"When a new invoice email arrives, extract the amount, add it to my Invoices sheet and post a summary to #finance"* and get a graph of trigger, action, AI and logic nodes. Uses OpenRouter or Google Gemini, with a rule-based builder when no AI key is set.
- **Visual editor:** drag-and-drop canvas built on React Flow with 20 node types, true/false branching, templates such as `{{n1.output.summary}}`, versioned saves and duplicates.
- **Agent pipeline:** every run passes through a planner, validation before and after each step, execution, recovery and monitoring, orchestrated with LangGraph.
- **Self-healing runs:** rate limits and temporary failures are retried with exponential backoff; expired logins, missing fields and permission errors stop the run immediately with a clear reason.
- **Live timeline:** every agent step streams over Socket.IO; pause, resume, cancel or retry any run.
- **Secure integrations:** OAuth for Gmail, Google Sheets, Slack and Discord, with tokens encrypted at rest (AES-256-GCM) and refreshed automatically.
- **Schedules:** cron triggers with timezone support for active workflows.
- **Notifications:** live alerts when a run completes, fails or needs attention, plus an alert when an integration needs reconnecting.
- **Runs anywhere:** works with no MongoDB, Redis or AI keys at all, using in-memory fallbacks.

## How a run works

```
Trigger ─► Planner ─► for each step: Validation ─► Execution ─► Validation ─► (Recovery on failure) ─► Monitoring
```

| Agent | Responsibility |
|---|---|
| **Planner** | Orders the steps from the trigger, rejects loops, and scores how likely the run is to succeed |
| **Validation** | Checks each step's inputs before it runs and its outputs after |
| **Execution** | Runs the step against Gmail, Sheets, Slack, Discord, an HTTP API or an AI model |
| **Recovery** | Retries temporary failures (1s, 2s, 4s) and rate limits (2s, 4s, 8s) up to 3 times; escalates everything else |
| **Monitoring** | Writes every event to the run's timeline, streams it live, and sends notifications |

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 15 (Pages Router), React 19, Tailwind CSS, Zustand, React Flow (`@xyflow/react`), Socket.IO client, Phosphor icons, Geist |
| Backend | Node.js, Express 5, MongoDB with Mongoose, JWT and bcrypt, BullMQ with Redis, Socket.IO |
| AI | LangGraph, OpenRouter, Google Gemini (`@google/genai`) |
| Integrations | Gmail, Google Sheets, Slack and Discord REST APIs with OAuth 2.0 |

## Getting started

### Requirements

- Node.js 20 or newer
- MongoDB, Redis and AI provider keys are **optional**

### 1. Install dependencies

```bash
npm --prefix server install
npm --prefix client install
```

### 2. Create the environment files

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env.local
```

Open `server/.env` and set two secrets. Generate each value with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

- `JWT_SECRET`: any long random string
- `CREDENTIAL_ENCRYPTION_KEY`: exactly 64 hex characters (the command above produces one)

### 3. Start the API and the app

Use two terminals:

```bash
npm --prefix server run dev
```

```bash
npm --prefix client run dev
```

| Service | URL |
|---|---|
| App | http://localhost:3000 |
| API | http://localhost:5000/api |
| Health check | http://localhost:5000/api/health |

Open the app, create an account, and try **Generate with AI** on the dashboard.

> **Windows PowerShell:** if `npm` fails with *"running scripts is disabled on this system"*, use `npm.cmd` instead of `npm`, or run the commands from Command Prompt or Git Bash.

> **Port already in use:** to run the app on another port, use `npm --prefix client run dev -- -p 3001` and set `CLIENT_URL=http://localhost:3001` in `server/.env`.

### Zero external services

With nothing else configured, Agentflow runs on:

- an in-memory MongoDB (the first start downloads a MongoDB binary once)
- an in-memory job queue and cron scheduler
- a rule-based workflow generator
- an offline stand-in for AI steps

Setting `MONGO_URI`, `REDIS_URL`, `OPENROUTER_API_KEY` or `GEMINI_API_KEY` switches each part to the real service. In-memory data is cleared whenever the API restarts.

## Tests

```bash
npm --prefix server test
```

To check everything before a push (tests, website build, page sizes, known vulnerabilities, committed secrets):

```bash
node scripts/check.js
```

The tests take less than a minute and need no keys or accounts: Gmail, Google Sheets, Slack and Gemini are replaced by pretend versions, and the database is a throwaway one in memory. GitHub runs them, and builds the website, after every push.

| File in `server/tests` | What it checks |
|---|---|
| `planner.test.js` | The order of the steps, loops, the confidence score |
| `recovery.test.js` | Which errors are retried and after how long, and which ones stop the run |
| `run.test.js` | Whole runs: retries, branches, pause and resume, cancel, hidden secrets |
| `sheets.test.js` | Every row starts in column A, and text from an email never becomes a formula in a Google Sheet, while numbers and dates still work |
| `aiFallback.test.js` | Google's real SDK against a pretend Gemini that is busy, refuses the key or gives bad answers |
| `builder.test.js` | 98 everyday requests and 1,000 generated wordings: each one is built, run and checked |
| `graph.test.js` | The ordering algorithm behind the planner, the loop check and the layout |
| `schedule.test.js` | When a schedule runs next, also on rare dates and when the clocks change, and that no schedule can block the server |
| `sleep.test.js` | Waits stop at once on a pause or cancel and rarely ask the database |
| `security.test.js` | Attacks that must fail: reaching the private network, signing in with an OAuth link, posting to someone else's Discord server |
| `api.test.js` | The real API: signing in, one sentence to a finished run, privacy between users, pausing, limits, deleting runs |

## Deployment

The frontend deploys to **Vercel**, the API to **Render** (using the included [`render.yaml`](render.yaml) Blueprint), and the database to **MongoDB Atlas**, all on free tiers. Follow the step-by-step guide in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

In production (`NODE_ENV=production`) the API requires `MONGO_URI` and `JWT_SECRET`; the in-memory database is for local development only.

## Configuration

### `server/.env`

| Variable | Required | Description |
|---|---|---|
| `PORT` | no | API port (default `5000`) |
| `CLIENT_URL` | yes | URL of the app; used for CORS, Socket.IO and OAuth redirects. Several URLs can be listed separated by commas; the first is the main one |
| `JWT_SECRET` | yes | Secret for signing login tokens |
| `JWT_EXPIRES_IN` | no | Login lifetime (default `7d`) |
| `CREDENTIAL_ENCRYPTION_KEY` | for integrations | 64 hex characters used to encrypt OAuth tokens |
| `MONGO_URI` | no | MongoDB connection string; empty uses the in-memory database |
| `REDIS_URL` | no | Redis URL for BullMQ; empty uses the in-memory queue |
| `EXECUTION_CONCURRENCY` | no | Runs that may be in progress at once (default `10`) |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | no | OpenRouter access (model defaults to `openrouter/auto`) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | no | Google Gemini access. Uses the newest Flash model your key can call and switches to Flash-Lite or another Flash model when it is busy; set `GEMINI_MODEL` to try a specific model first |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | for Gmail and Sheets | Google OAuth app |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI` | for Slack | Slack OAuth app |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `DISCORD_BOT_TOKEN` | for Discord | Discord OAuth app and bot |
| `ALLOW_PRIVATE_HTTP_TARGETS` | no | Set to `true` to let HTTP steps call localhost or private network addresses |

### `client/.env.local`

| Variable | Default |
|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000/api` |
| `NEXT_PUBLIC_SOCKET_URL` | `http://localhost:5000` |

### Connecting integrations

1. Create an OAuth app with Google, Slack and/or Discord.
2. Use the redirect URIs listed in `server/.env.example`, for example `http://localhost:5000/api/integrations/oauth/google/callback`.
3. For Google, enable the **Gmail API** and **Google Sheets API** in Google Cloud.
4. Add the credentials to `server/.env`, restart the API, and click **Connect** on the Integrations page.

## Project structure

```
.
├── client/                 Next.js app
│   └── src/
│       ├── pages/          landing, auth, dashboard, workflows, builder, executions, integrations
│       ├── components/     app shell, canvas, palette, config panels, timeline, landing sections, UI kit
│       ├── store/          Zustand stores (auth, UI, workflow editor, notifications)
│       ├── hooks/          socket, live execution stream, scroll reveal, unsaved changes guard
│       └── services/       API and Socket.IO clients
├── server/                 Express API
│   ├── tests/              automatic tests with pretend outside services
│   └── src/
│       ├── routes/         HTTP routes and request validation
│       ├── controllers/    request and response handling
│       ├── services/       business logic, AI generation, execution lifecycle, integrations
│       ├── agents/         planner, validation, execution, recovery, monitoring, orchestrator
│       ├── integrations/   Gmail, Google Sheets, Slack and Discord providers
│       ├── queues/         BullMQ and in-memory queue, execution worker
│       ├── models/         Mongoose models
│       └── config/         environment, database, Socket.IO
├── scripts/check.js        every check before a push, in one command
├── .github/workflows/      runs the tests and builds the website on every push
├── docs/                   deployment guide and original specification
├── render.yaml             Render Blueprint for the API
├── spec.md                 full product and technical specification
└── README.md
```

## Architecture

```
Browser ──HTTP (JWT)──► routes ─► controllers ─► services ─► MongoDB
   ▲                                               ├─► job queue (BullMQ or in-memory)
   │                                               ├─► agents (pure, run by the orchestrator)
   │                                               └─► integrations (provider APIs)
   └──── Socket.IO (JWT) ◄── live agent events, run status, notifications
```

- Controllers stay thin; all database access lives in services.
- Agents receive everything they need as parameters, so they can be tested in isolation.
- Every agent step writes one timeline entry and emits one live event.

See [spec.md](spec.md) for the data model, the full node catalog, recovery rules and design system.

## API overview

All endpoints are under `/api` and, apart from health, registration, login and the OAuth callback, require a `Bearer` token.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Workflows | `GET/POST /workflows`, `GET/PUT/DELETE /workflows/:id`, `POST /workflows/generate`, `POST /workflows/:id/duplicate`, `POST /workflows/:id/execute`, `GET /workflows/catalog`, `GET /workflows/dashboard` |
| Executions | `GET /executions`, `GET /executions/:id`, `GET /executions/:id/timeline`, `POST /executions/:id/pause`, `/resume`, `/cancel`, `/retry`, `DELETE /executions/:id`, `DELETE /executions?status=` |
| Integrations | `GET /integrations`, `GET /integrations/status`, `GET /integrations/oauth/:provider/start`, `POST /integrations/:provider/test`, `DELETE /integrations/:provider` |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| Health | `GET /health` |

Responses use one shape: `{ "success": true, "data": … }` or `{ "success": false, "error": { "code", "message" } }`.

## Security

- Passwords hashed with bcrypt (cost 12); login attempts rate limited, with the same answer and timing for an unknown email
- JWT on every protected route and on the Socket.IO connection
- OAuth tokens encrypted with AES-256-GCM and never returned by the API or written to logs
- OAuth `state` signed, single use, valid for 10 minutes and never accepted as a login; one-time codes kept out of the request log
- Starting runs limited to 30 per minute per user
- Helmet security headers, CORS restricted to the app's URL, validated request bodies
- Ownership checks on every workflow, run, integration and notification
- HTTP steps blocked from reaching private network addresses by default, checked again on connecting so DNS rebinding does not work
- Discord messages only go to channels of the server the user connected

## Status and limitations

All core features are built and checked locally, including automated checks of the agent pipeline, run controls and integrations against simulated provider APIs. The live deployment runs on MongoDB Atlas with Gemini, Gmail, Google Sheets and Slack connected.

Not yet tested against live services:

- Discord
- a real Redis instance
- OpenRouter

Other current limitations:

- Most of the agent pipeline is rule based; AI models are used for workflow generation and AI steps.
- Event triggers (new Gmail email, new Slack message, webhooks) start a run only when it is triggered manually.
- There is no Settings page yet.

## Roadmap

- AI-powered recovery that suggests a fix for a failed step and explains what went wrong
- Human approval for low-confidence runs
- Switch, filter and loop nodes
- Real event triggers and webhook URLs
- More integrations, such as Notion, GitHub, Telegram and Airtable
- Automated tests for the website
