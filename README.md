# Atlas AI

A personal AI chat workspace built with React, Vite, Express, SQLite, and a portable local AI model. OpenAI is an optional future provider. Existing accounts are preserved.

## What works

- Responsive desktop and mobile chat workspace with Atlas branding.
- Account registration, sign-in, remembered sessions, and revocable logout.
- Streamed local-model replies with Markdown, code blocks, tables, and copy controls.
- Conversation history per account, search, rename, delete, and new conversations.
- Stop generation and retry failed requests without saving half-finished turns.
- Starter prompts for writing, planning, learning, and coding.

Atlas supports local chat, document and image questions, offline English dictation, and read-aloud using installed voices.

## Run entirely locally (Windows)

Requires Node.js 24.12+. From this project folder:

```powershell
npm start
```

Open **http://127.0.0.1:5174**. Create an account or sign in, type a message, and press Send. Keep the terminal running. Ctrl+C stops the local model, backend, and frontend launched by this command.

The setup on this machine is complete. For a fresh checkout, install dependencies with `npm ci` in `backend` and `frontend`, then run `npm run setup:local` and `npm run setup:features` once from the root. Setup downloads approximately 1.15 GB and verifies SHA-256 checksums. The runtime and model stay under the ignored `.tools/local-ai/` folder; no global software installation or system environment changes are needed.

### How replies work

1. Your browser sends a message to the Express backend on 127.0.0.1:3002.
2. The backend loads recent messages from SQLite and calls the local llama.cpp server on 127.0.0.1:11435.
3. Qwen2.5 1.5B Instruct generates the response on your CPU; Atlas streams the words into the chat.
4. The completed conversation is saved locally, under `backend/data`.

The starter uses four CPU threads and a 16,384-token context. It is a compact quantized model chosen for this computer's memory. Its answers can be less capable than larger cloud models, especially for complex reasoning and coding. Replies are capped at 1,024 generated tokens; ask it to continue when needed. CPU use during a reply is normal.

### Offline behavior

After the initial downloads, local chat requires no internet, cloud API key, subscription, or per-message API fees. It still uses your computer's electricity and hardware. Font loading is local too. `npm start` explicitly selects local inference, clears the OpenAI key for its backend process, and binds all three services to loopback. There is no cloud fallback. External links appearing in generated answers can still open internet sites if you click them.

The default backend settings are `AI_PROVIDER=local` and `LOCAL_AI_URL=http://127.0.0.1:11435/v1`. The local provider rejects remote hosts and redirects. A stopped model produces an error, not a cloud request. If ports 5174, 3002, or 11435 are already used, stop the previous Atlas launch first; the launcher will not terminate unrelated processes.

For model diagnostics, see `.tools/local-ai/model.log`. Model source: [Qwen2.5 1.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF). Runtime: [llama.cpp](https://github.com/ggml-org/llama.cpp).

### Optional cloud use later

Production/cloud work is deferred. OpenAI integration remains available only when explicitly configured with `AI_PROVIDER=openai` and a server-side `OPENAI_API_KEY`; use separate backend/frontend commands for that mode. `npm start` always uses local inference regardless of cloud settings. Never put an API key in frontend files. See [OpenAI's quickstart](https://developers.openai.com/api/docs/quickstart) before enabling paid cloud requests.

## Data and privacy

SQLite lives in `backend/data/auth.sqlite` unless DATABASE_FILE is set. Each conversation belongs to an account. All chat routes enforce ownership. A completed user/assistant turn is committed together; canceled or failed generations are not saved. The browser reconciles history after interrupted responses.

Recent complete turns (up to roughly 12,000 characters including the new message in local mode) are sent to the local model. Explicit OpenAI mode allows roughly 48,000 characters. Older messages remain visible locally but can fall outside the model's context. Only in explicit OpenAI mode are prompts sent off this computer, with `store: false`; that setting is not a claim of zero provider retention. Do not send sensitive information without reviewing the provider's policies.

Messages are limited to 8,000 characters and the API's 20 KB JSON body limit. AI requests are limited to 60 per user per hour, one active request per account, with a 180-second deadline locally. Explicit OpenAI mode uses 95 seconds and a 4,096 output-token budget. Deleted conversations are removed from the active database, but may remain in backups.

## Security and migration

JWT cookies are HTTP-only. Remember me uses a seven-day persistent session; otherwise sessions expire after 12 hours. Production requires a strong JWT_SECRET and secure HTTPS cookies. Local development can use an ephemeral secret, invalidating sessions on backend restart. Passwords accept at least eight characters and at most 72 UTF-8 bytes.

Valid legacy `users.json` files are imported once, transactionally, without deleting the original. New conversation tables are added without replacing users. SQLite supports a single-host deployment with a persistent disk; use a server database for multi-host scaling.

## Backups

```powershell
cd backend
npm run backup -- ./data/atlas-backup.sqlite
```

Use a new backup filename. Keep secure copies outside the host. To restore, stop the backend and point DATABASE_FILE at the backup in its own directory, without old WAL files. Backups include accounts, sessions, and conversations.

## Checks

```powershell
cd backend
npm test
npm run check
cd ../frontend
npm test
npm run lint
npm run build
npm run test:e2e
```

Unit and API tests use mocked responses, never paid calls. To test the real local model while `npm start` is running: set `$env:ATLAS_LIVE_LOCAL='1'` and run `npm run test:e2e -- e2e/local-model.spec.js` from frontend. This uses an isolated account/database and verifies real answers, follow-up context, persistence, and absence of external browser requests. Browser tests start isolated servers and a separate database. On Windows they use installed Microsoft Edge; elsewhere run `npx playwright install chromium` first. Desktop and mobile screenshots are saved under `frontend/test-results/`.

## Project map

- `frontend/src/pages/Chat.jsx`: Atlas workspace and streaming interaction.
- `frontend/src/api.js`: authenticated API client and SSE parser.
- `frontend/src/AuthContext.jsx`: session restoration and expiry.
- `backend/src/chats.js`: conversation endpoints, ownership, streaming, and persistence.
- `backend/src/ai.js`: local/cloud provider selection, loopback enforcement, and response normalization.
- `scripts/local.mjs`: starts and stops the three local services.
- `backend/src/store.js`: users, sessions, rate limits, and SQLite backups.
- `backend/src/config.js`: environment loading and validation.

See [DEPLOY.md](DEPLOY.md) for production and temporary tunnel setup.


## Chat reliability and history loading

Session checks on window focus and at one-minute intervals preserve active replies for the same account. Switching accounts or leaving the chat still cancels its pending request.

Completed answers are committed with a fallback conversation title before optional AI title generation. The title request has a separate 20-second deadline; its failure does not discard the saved answer. Manual renames are preserved when the generated title arrives.

Conversation messages load in pages of 50. Use **Load earlier messages** to view older exchanges. Message queries use an index on conversation ID and message ID. AI context starts with at most the latest 200 messages and then applies the provider's character budget; older history stays in SQLite.

Docker Compose is explicitly the optional OpenAI cloud stack and requires an API key. It does not run the Windows local model. Use root `npm start` for the fully local application.
