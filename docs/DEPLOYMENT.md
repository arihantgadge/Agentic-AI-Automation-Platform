# Deploying Agentflow

Agentflow has two parts that deploy to two places:

| Part | Folder | Host | Why |
|---|---|---|---|
| Frontend | `client/` | **Vercel** | Built for Next.js; free tier |
| API, live updates and background worker | `server/` | **Render** | Runs one always-on Node process with websockets; free tier |
| Database | — | **MongoDB Atlas** | Free M0 cluster |
| Redis (optional) | — | Render Key Value or Upstash | Only needed for a durable queue; skip at first |

You need free accounts on **MongoDB Atlas**, **Render** and **Vercel**, all of which can sign in with GitHub. Do the steps in this order: the database first, then the API, then the frontend, then link them.

---

## 1. Create the database (MongoDB Atlas)

1. Go to https://cloud.mongodb.com and create a free **M0** cluster (any region close to where you will host the API).
2. **Database Access → Add New Database User:** choose a username and a strong password. Role: *Read and write to any database*.
3. **Network Access → Add IP Address → Allow access from anywhere (`0.0.0.0/0`).** Render's free tier has no fixed IP address, so this is required. Your database is still protected by the username and password.
4. **Database → Connect → Drivers:** copy the connection string. It looks like:

   ```
   mongodb+srv://USERNAME:PASSWORD@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```

   Replace `PASSWORD` with your real password and add the database name `agentflow` after `.net/`:

   ```
   mongodb+srv://USERNAME:PASSWORD@cluster0.xxxxx.mongodb.net/agentflow?retryWrites=true&w=majority
   ```

   Keep this string private. It is your `MONGO_URI`.

---

## 2. Generate the encryption key

On your computer, run:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy the 64-character result. It is your `CREDENTIAL_ENCRYPTION_KEY`. Keep it safe; if it changes, stored integration logins can no longer be decrypted and users must reconnect.

---

## 3. Deploy the API (Render)

1. Go to https://dashboard.render.com → **New → Blueprint**.
2. Connect your GitHub account and pick the `Agentic-AI-Automation-Platform` repository. Render reads `render.yaml` from the repository root.
3. Fill in the values it asks for:

   | Key | Value |
   |---|---|
   | `MONGO_URI` | the Atlas string from step 1 |
   | `CLIENT_URL` | `http://localhost:3000` for now (you will replace it with the Vercel URL in step 5) |
   | `CREDENTIAL_ENCRYPTION_KEY` | the 64-character key from step 2 |
   | `OPENROUTER_API_KEY`, `GEMINI_API_KEY` | optional; leave blank to use the rule-based builder and offline AI steps |

   `JWT_SECRET` is generated automatically.
4. Click **Apply**. The first build takes a few minutes.
5. When it is live, copy the service URL, for example `https://agentflow-api.onrender.com`.
6. Check it works: open `https://agentflow-api.onrender.com/api/health`. You should see `"status":"ok"` and `"mongo":"mongodb"`.

If the deploy fails, open the service's **Logs**. The most common causes are a wrong `MONGO_URI` (password, missing database name) or Atlas network access not set to `0.0.0.0/0`.

---

## 4. Deploy the frontend (Vercel)

1. Go to https://vercel.com/new and import the `Agentic-AI-Automation-Platform` repository.
2. **Root Directory:** click *Edit* and choose `client`. Framework preset: **Next.js** (detected automatically).
3. **Environment Variables:** add both, using your Render URL from step 3:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_API_URL` | `https://agentflow-api.onrender.com/api` |
   | `NEXT_PUBLIC_SOCKET_URL` | `https://agentflow-api.onrender.com` |

4. Click **Deploy**. When it finishes, copy the site URL, for example `https://agentflow.vercel.app`.

`NEXT_PUBLIC_` values are baked in when the site builds. If you change them later, redeploy (Deployments → ⋯ → Redeploy).

---

## 5. Link the frontend and the API

1. In Render, open the `agentflow-api` service → **Environment**.
2. Set `CLIENT_URL` to your Vercel URL, with no trailing slash:

   ```
   https://agentflow.vercel.app
   ```

   To also allow local development against the deployed API, list both, separated by a comma:

   ```
   https://agentflow.vercel.app,http://localhost:3000
   ```

   The first URL is the main one; OAuth sign-ins return there.
3. Save. Render redeploys the API automatically.

---

## 6. Test the live site

1. Open your Vercel URL. The landing page should load.
2. Click **Start building free**, create an account, and log in.
3. On the dashboard, the top bar should show **Live** (the Socket.IO connection works).
4. Click **Generate with AI**, generate a workflow, save it, and press **Run**. The run panel should stream agent events and finish.
5. Refresh the page: you should still be logged in, and your workflow should still be there (data is in Atlas, not memory).

If login or generation fails with a network or CORS error in the browser console, `CLIENT_URL` in Render does not exactly match the Vercel URL (check `https`, and no trailing slash).

---

## 7. Optional: connect Gmail, Sheets, Slack and Discord

In each provider's developer console, create an OAuth app and set its redirect URI to your **Render** URL:

| Provider | Redirect URI |
|---|---|
| Google (Gmail and Sheets) | `https://agentflow-api.onrender.com/api/integrations/oauth/google/callback` |
| Slack | `https://agentflow-api.onrender.com/api/integrations/oauth/slack/callback` |
| Discord | `https://agentflow-api.onrender.com/api/integrations/oauth/discord/callback` |

For Google, also enable the **Gmail API** and **Google Sheets API** in Google Cloud, and add your test Google account under *OAuth consent screen → Test users* while the app is in testing mode.

Then add these to the Render service's **Environment** and save:

```
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI
SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, SLACK_REDIRECT_URI
DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, DISCORD_BOT_TOKEN
```

The **Connect** buttons on the Integrations page become active after the redeploy.

---

## 8. Optional: Redis for a durable queue

Without Redis, the API uses an in-memory queue and scheduler. That is fine for a demo, but queued runs and schedules are lost when the server restarts. To make them durable, create a Redis instance (Render **New → Key Value**, or Upstash), copy its connection URL, and set `REDIS_URL` on the API. `/api/health` will then show `"queue":"bullmq"`.

---

## Things to know about the free tiers

- **Render's free API goes to sleep after about 15 minutes without traffic.** The first request after that takes around a minute while it wakes up. While it is asleep, scheduled workflows don't run, and any in-memory queue is cleared. For an always-on demo, upgrade the API to a paid Render instance.
- **Atlas M0** has limited storage, which is plenty for a portfolio demo.
- **Vercel** redeploys the frontend automatically on every push to `main`. Render does the same for the API.

---

## Updating the live site

Push to GitHub:

```bash
git add .
git commit -m "Describe the change"
git push
```

Vercel and Render rebuild and redeploy automatically.
