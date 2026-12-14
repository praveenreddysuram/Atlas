# How Atlas AI works

Atlas AI is a chat application that runs on your Windows computer. React provides the interface, Express handles requests, SQLite saves accounts and conversations, and a downloaded Qwen model generates replies through llama.cpp. Normal local use does not require an OpenAI key or an internet connection after setup.

## Project stack and local requirements

| Area | What this project uses |
| --- | --- |
| User interface | JavaScript ES modules, React 19, React Router, Vite, and `react-markdown` with GitHub-flavored Markdown support |
| API server | Node.js 24.12 or newer and Express 5 |
| Accounts and security | `bcryptjs` password hashing, signed JWTs in HTTP-only cookies, and server-side session records |
| Database | SQLite through Node's built-in `node:sqlite`; the local database is a file, not a separately installed database server |
| Local AI | llama.cpp's Windows CPU runtime and Qwen2.5 1.5B Instruct in quantized GGUF format |
| AI request client | The OpenAI JavaScript SDK speaks the compatible chat-completions protocol to the local llama.cpp server; local mode does not send prompts to OpenAI |
| Optional container deployment | Docker Compose, Dockerfiles, and Nginx; these are separate from and not required by the normal local `npm start` workflow |
| Tests and quality checks | Node's test runner, Vitest, ESLint, and Playwright |

To run the complete local application, you need:

- A Windows x64 computer. The one-time setup downloads the project's Windows x64 CPU build of llama.cpp.
- Node.js 24.12 or newer, which includes npm. The root, frontend, and backend package manifests all require this Node version.
- PowerShell and `curl.exe`, both available on supported Windows installations; the setup script uses them to download and verify the model/runtime.
- A modern browser, such as Microsoft Edge or Chrome.
- Internet access for the initial `npm ci` dependency installs and `npm run setup:local` downloads. After setup, local chat does not need internet access.
- About 1.15 GB for the runtime and model downloads, plus additional space for installed npm dependencies, the SQLite database, and logs.
- Available CPU capacity: the local launcher runs model inference on the CPU using four threads. No separate GPU, API key, account with an AI provider, Docker installation, or database server is required for local use. The project does not define a minimum RAM specification.

The local launcher uses these loopback-only ports; stop another Atlas instance if a port is already occupied:

| Port | Service | Purpose |
| --- | --- | --- |
| 5174 | Vite | Serves the browser UI and proxies `/api` requests to the backend |
| 3002 | Express | Handles login, registration, conversations, and AI requests |
| 11435 | llama.cpp | Loads Qwen and generates local AI responses |

The API stores local accounts and conversations in `backend/data/auth.sqlite` by default. The model executable, weights, and model log are kept under the ignored `.tools/local-ai/` directory. These files are local project data, not global software installations.

## Architecture and end-to-end flow

Atlas is a local, three-process application. The browser displays the React app, Vite serves it and proxies API requests, Express implements the API and application rules, and SQLite plus llama.cpp provide persistence and AI inference.

```text
Browser (React UI)
     | loads frontend assets
     v
Vite :5174
     | proxies /api requests
     v
Express :3002 -------- reads/writes -------> SQLite file
     |                                       accounts, sessions,
     | prompt + recent turns                 conversations, messages
     v
llama.cpp :11435
     |
     v
Qwen2.5 1.5B model
     |
     | generated text stream
     v
Express -- server-sent events --> Vite proxy --> Browser
```

All three services bind to `127.0.0.1` in the local launcher. Their HTTP connections stay on this computer. The Vite proxy makes browser API calls appear same-origin at `/api`, while forwarding them to Express. SQLite is embedded in the backend process and persists to a local file; it is not another server to start.

### Startup flow

1. From the project root, `npm start` runs `scripts/local.mjs`.
2. The launcher checks that dependencies and downloaded model files exist and verifies that ports 11435, 3002, and 5174 are available.
3. It starts Express with local model management enabled. Express starts llama.cpp with the selected installed model.
4. It waits for the Express health endpoint. The UI can open while the model is still loading.
5. It starts Vite, configures its API proxy to the backend, and waits for the UI to respond at `http://127.0.0.1:5174`.
6. Keep the terminal open while using the app. Ctrl+C tells the launcher to stop the processes it started.

If a prerequisite is missing or the API/UI exits unexpectedly, the launcher reports the failure and stops its child processes. A model failure appears in Settings and can be retried by loading a model. It does not kill unrelated programs or switch to a cloud AI service.

### Sign-up, sign-in, and session flow

1. The browser renders the sign-in or sign-up form. The React app obtains the current session from `/api/auth/me` through `frontend/src/api.js`.
2. The form submits to `/api/auth/register` or `/api/auth/login`. Vite forwards the request to Express.
3. Express validates the submitted values, checks credentials for sign-in, and hashes a new password with bcrypt for registration.
4. The backend creates a server-side session in SQLite and returns a signed JWT in an HTTP-only cookie. Browser JavaScript cannot read that cookie.
5. `AuthContext.jsx` refreshes the signed-in user on app load, window focus, and periodically. The router displays the chat for a signed-in user and the auth pages for a guest.
6. On logout, the backend revokes the active session and clears the cookie.

### Chat and AI reply flow

1. `frontend/src/pages/Chat.jsx` loads the account's conversation list and selected conversation through the chat API client. A new chat is created through `POST /api/chats`.
2. When you send text, `frontend/src/api.js` posts it to `/api/chats/:id/messages` with the session cookie and reads the response as a stream.
3. `backend/src/chats.js` verifies the session and conversation ownership, validates the message, enforces request limits, and prevents overlapping generations for the same account.
4. The backend reads recent complete user/assistant turns from SQLite and combines them with the new message. Local mode keeps the context to approximately 12,000 characters; older turns can remain saved and visible but may not be sent to the model.
5. `backend/src/ai.js` adds Atlas's system instructions and calls the OpenAI-compatible chat-completions endpoint on `http://127.0.0.1:11435/v1`. The OpenAI JavaScript SDK is used as the HTTP client; in local mode it is configured with a dummy key and a loopback URL, not OpenAI's service.
6. The llama.cpp server runs Qwen2.5 1.5B Instruct on the computer's CPU. It generates an answer from the instructions and supplied conversation context. It does not browse the web, search the saved database for answers, train itself on the chat, or perform external actions.
7. As text is generated, the backend forwards server-sent events to the browser. The chat UI displays each text delta as it arrives. The model is configured for four CPU threads, a 16,384-token context, and at most 1,024 generated tokens per response.
8. After the answer finishes, the selected AI provider makes a brief title-generation request using the first message and, for uploads, file names and short samples of extracted text. It returns a concise subject-and-category title, such as `Java Programming Language` for “What is Java?” or `Python Fundamentals` for “Tell me about Python.” It is instructed not to repeat the question or use vague labels when a specific subject is clear. In local mode this is a separate, small inference on the local model; in explicit OpenAI mode it is an additional provider request. If title generation fails or returns no title, the backend logs a warning and uses a short first-message excerpt instead. Only the user's message and completed answer are saved as chat messages, together in a SQLite transaction. A title the user has renamed is preserved. If answer generation fails, is cancelled, or times out, the incomplete turn is not intentionally saved; the UI can report the error and let you retry.

The local model is compact and runs on CPU, but it can be slower or less capable than larger hosted models. Its answers may be incorrect or incomplete, so verify important information. This project does not define a minimum RAM requirement.

### Source files and responsibilities

| File or directory | Responsibility |
| --- | --- |
| `package.json` | Root commands: `npm start` launches the full local app; `npm run setup:local` downloads the runtime and model. |
| `scripts/local.mjs` | Checks local prerequisites and ports, starts model/API/UI in order, waits for health checks, and stops its child processes. |
| `scripts/setup-local.ps1` | Downloads the Windows CPU runtime and Qwen GGUF model, verifies SHA-256 checksums, and places them under `.tools/local-ai/`. |
| `frontend/package.json` | Frontend dependencies and scripts for Vite, tests, linting, browser tests, and production builds. |
| `frontend/src/main.jsx` | Browser entry point that mounts the React application. |
| `frontend/src/App.jsx` | Declares app routes and chooses chat or authentication pages according to session state. |
| `frontend/src/AuthContext.jsx` | Shares signed-in user state, restores and refreshes the session, and handles logout. |
| `frontend/src/pages/SignIn.jsx` | Sign-in form and submission behavior. |
| `frontend/src/pages/SignUp.jsx` | Registration form, confirmation, validation feedback, and submission behavior. |
| `frontend/src/pages/Chat.jsx` | Chat workspace, conversation list/history, message composer, streamed reply display, stop/retry, and conversation actions. |
| `frontend/src/components/` | Reusable authentication layout, branding, form fields, and password input controls. |
| `frontend/src/api.js` | Same-origin `/api` client for auth and chat; includes credentials, parses errors, and reads streamed server-sent events. |
| `frontend/src/vite.config.js` | Configures React/Vite and proxies `/api` to the backend; the launcher supplies the local target. |
| `frontend/src/styles.css` | Application layout, responsive behavior, and visual styling. |
| `backend/package.json` | Backend dependencies and scripts for starting the API, tests, syntax checks, and database backup. |
| `backend/src/server.js` | Creates the Express app, installs JSON/cookie middleware, checks origins and rate limits, handles auth/health routes, mounts chat routes, and reports errors. |
| `backend/src/config.js` | Loads backend environment settings and validates the JWT secret, port, and production cookie configuration. |
| `backend/src/validate.js` | Validates and normalizes registration and sign-in input. |
| `backend/src/auth.js` | Signs and verifies JWTs, manages HTTP-only cookies, and connects tokens to revocable database sessions. |
| `backend/src/store.js` | Opens SQLite, creates account/session tables, imports legacy user data once, provides account/session operations, and makes database backups. |
| `backend/src/chats.js` | Implements authenticated conversation routes, ownership checks, request limits, context selection, streaming coordination, and transactional message persistence. |
| `backend/src/ai.js` | Selects the configured provider, checks AI readiness, and streams local llama.cpp responses (with optional explicit OpenAI mode). |
| `backend/src/backup.js` | Runs the SQLite database backup command. |
| `backend/data/auth.sqlite` | Default persistent local database for accounts, sessions, conversations, and messages; generated when the backend starts. |
| `.tools/local-ai/` | Ignored local runtime, downloaded model weights, and model log; generated by one-time setup. |
| `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` | Optional containerized deployment configuration. These files are not used by the local launcher. |
| `DEPLOY.md` | Notes for deployment and temporary tunnel setup; production hosting is separate from local development. |

## Start and stop the project

Open a terminal in the project root, the folder containing both `backend` and `frontend`, and run:

```powershell
npm start
```

Open http://127.0.0.1:5174 in your browser. Leave the terminal open while using Atlas. Press Ctrl+C in that terminal to stop the three processes started by the launcher.

| Component | Local address | Responsibility |
| --- | --- | --- |
| Frontend | http://127.0.0.1:5174 | Displays forms, chat history, and replies |
| Backend | http://127.0.0.1:3002 | Authentication, validation, storage, and AI coordination |
| AI model server | http://127.0.0.1:11435 | Runs the downloaded model and generates text |

`127.0.0.1` means this computer. These services bind to that address, so the local launcher does not expose them to other computers on your network.

### What npm start does

The root `package.json` runs `scripts/local.mjs`. The launcher checks that dependencies and model files exist and that the three ports are available. It starts the backend with model management enabled, then Vite; the model loads in parallel and its status appears in the UI. If startup fails, it stops its own child processes rather than leaving a partially started application.

Running `npm run dev` from `backend` starts only the API. Running it from `frontend` starts only Vite. Neither command starts the AI model. Use the root `npm start` for the complete local application.

### Setup on another Windows computer

Install Node.js 24.12 or newer, then run:

```powershell
cd backend
npm ci
cd ../frontend
npm ci
cd ..
npm run setup:local
npm run setup:features
npm start
```

The one-time setup downloads about 1.15 GB of runtime/model files and checks their SHA-256 hashes. Internet is required for these downloads and dependency installation. The files remain inside `.tools/local-ai`, which Git ignores. The setup does not install Ollama or change system environment variables.

## Accounts and sessions

Registration validates your name, email, password, and confirmation. The backend hashes the password using bcrypt before saving the account. Plain passwords are not stored in the user table.

Successful registration or login creates a server-side session and a signed JWT in an HTTP-only cookie. Browser JavaScript cannot read that cookie. Authenticated requests must have both a valid token and an active session record.

`AuthContext.jsx` checks `/api/auth/me` when the app loads, when the window gains focus, and periodically. That restores the signed-in state after refresh and detects expired sessions.

Without Remember me, the session lasts up to 12 hours and uses a browser-session cookie. Remember me enables a persistent cookie and a seven-day session. Logout revokes the session and clears the cookie. If logout fails, the UI keeps you signed in and shows an error.

Without a configured JWT secret, development uses a random secret on startup. Restarting the backend can therefore require signing in again; it does not delete your account or saved conversations.

## Where data is stored

The default SQLite database is `backend/data/auth.sqlite`. `DATABASE_FILE` can override the location. SQLite can also create companion WAL and SHM files while running.

| Table | What it contains |
| --- | --- |
| users | Account ID, name, email, password hash, and creation time |
| sessions | Active session IDs and expiration times |
| conversations | Conversation owner, title, and timestamps |
| messages | User and assistant text linked to each conversation |
| attempts | Authentication and chat rate-limit counters |
| chat_jobs | Temporary leases preventing simultaneous replies for an account |
| migrations | Records of completed legacy-data imports |

Every conversation API checks ownership. Another account cannot fetch, rename, delete, or send messages to your conversation merely by knowing its ID.

Deleting a conversation removes its messages from the active database. Previous backups may still contain that conversation. Existing legacy users.json data can be imported once without deleting the original file.

### Backups

From the backend folder, use a new destination filename:

```powershell
npm run backup -- ./data/atlas-backup.sqlite
```

`backup.js` uses SQLite's backup facility to create a consistent database copy. To restore, stop the backend and configure DATABASE_FILE to use the backup in a separate directory without old WAL files. Do not replace an active database file while the application is writing to it.

## Configuration and the OpenAI import

`backend/.env` configures direct backend execution. The root `.env` primarily configures Docker Compose. They are different files. Environment values explicitly supplied by the launcher take precedence over backend/.env.

For local startup, the launcher explicitly sets:

```text
AI_PROVIDER=local
LOCAL_AI_URL=http://127.0.0.1:11435/v1
PORT=3002
BIND_HOST=127.0.0.1
```

It also supplies an empty OPENAI_API_KEY for its backend process. You do not need to purchase or enter an API key.

`ai.js` imports the OpenAI JavaScript SDK because llama.cpp supports the same chat-completions request format. In local mode, that SDK points to your loopback URL and uses a dummy local key. The SDK's name does not mean the request is going to OpenAI. Remote URLs and redirects are rejected by the local provider.

Cloud mode remains available for a future explicit configuration change. The root local launcher always selects local mode; it never automatically switches to cloud when the local model fails.

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /api/health | Check that the backend is running |
| POST | /api/auth/register | Create an account and session |
| POST | /api/auth/login | Authenticate an account |
| POST | /api/auth/logout | Revoke the current session |
| GET | /api/auth/me | Read the signed-in user |
| GET | /api/chats/status | Check selected AI provider and readiness |
| GET | /api/chats | List your conversations |
| POST | /api/chats | Create a conversation |
| GET | /api/chats/:id | Read one conversation and its messages |
| PATCH | /api/chats/:id | Rename a conversation |
| DELETE | /api/chats/:id | Delete a conversation |
| POST | /api/chats/:id/messages | Generate and save a streamed reply |

## Common problems

| Symptom | What to do |
| --- | --- |
| Port already occupied | Stop the previous Atlas terminal with Ctrl+C before launching again. Do not terminate unrelated applications. |
| Local model missing | Run npm run setup:local from the project root while connected to the internet. |
| AI setup notice or no replies | Use root npm start, not only the frontend command. Check .tools/local-ai/model.log. |
| Origin not allowed | Use the frontend URL and its configured proxy. Vite must preserve the browser-facing host. |
| Signed out after restart | Sign in again; the development signing secret may have changed. |
| Slow replies | Close memory-heavy applications and try a shorter prompt. The model runs on your CPU. |
| Incorrect or outdated answer | The model is small and has no live web search. Verify important information independently. |
| Too many requests | Wait for the rate-limit window to reset. Chat currently allows 60 attempts per account per hour. |

## Testing and current scope

Backend tests cover authentication, validation, conversation ownership, persistence, and provider behavior. Frontend tests cover session restoration, chat interaction, retry behavior, and stream parsing. Playwright exercises the browser, including registration and saved conversations. An opt-in local-model browser test sends real prompts to the local server and verifies follow-up context and history after refresh.

```powershell
cd backend
npm test
npm run check
cd ../frontend
npm test
npm run lint
npm run build
```

Normal automated tests do not make paid AI calls. Run browser tests with `npm run test:e2e` from frontend. The real model test requires the local model to be running and ATLAS_LIVE_LOCAL=1.

Atlas currently supports text conversations. It supports local PDF/text attachments, but does not implement web browsing, image generation, or actions in other apps. This is a local development setup; production deployment is a separate future task.

After setup, normal local chat works offline and has no cloud API fee. Your computer still supplies memory, CPU time, storage, and electricity. Clicking an external link in an answer can open an internet website.


## Chat reliability and history loading

Session checks on window focus and at one-minute intervals preserve active replies for the same account. Switching accounts or leaving the chat still cancels its pending request.

Completed answers are committed with a fallback conversation title before optional AI title generation. The title request has a separate 20-second deadline; its failure does not discard the saved answer. Manual renames are preserved when the generated title arrives.

Conversation messages load in pages of 50. Use **Load earlier messages** to view older exchanges. Message queries use an index on conversation ID and message ID. AI context starts with at most the latest 200 messages and then applies the provider's character budget; older history stays in SQLite.

Docker Compose is explicitly the optional OpenAI cloud stack and requires an API key. It does not run the Windows local model. Use root `npm start` for the fully local application.

## Settings, profile, and conversation organisation

Open **Settings** at the bottom of the sidebar (on mobile, first open **Menu**). Choose one of seven colour themes, standard or large chat text, and whether Enter sends a message. When Enter-to-send is off, Enter inserts a new line and the Send button submits the prompt. Settings can be closed with Close or Escape. Themes apply to sign-in screens as well as chat.

Open **Profile details** to view your email, account creation date, and conversation counts, or edit your display name. The name updates your greeting and avatar initial and is saved to your account. Email is currently read-only.

The sidebar has four conversation views:

- **Recent:** all active pinned chats, followed by the ten most recently updated unpinned chats.
- **History:** all unarchived conversations, with pinned chats first.
- **Pinned:** only your active pinned conversations.
- **Archived:** conversations you have put away without deleting.

Search checks titles and message content, including older messages, within the selected view. It returns up to 100 matching conversations with text snippets. Searching Recent searches beyond the ten displayed chats. Use a conversation's **Actions** menu to pin/unpin, archive/restore, rename, or delete it. Archiving keeps messages and pin status; restoring returns the chat to the active views. Deletion still requires confirmation and permanently removes the conversation and its messages.

Pins and archive flags are saved in SQLite's `conversation_preferences` table and are scoped to the signed-in conversation owner. Existing conversations need no manual migration: the table is created automatically on backend startup and existing chats start unpinned and unarchived. Display names remain in the users table. Theme selection is browser-wide; text size and Enter-to-send preferences are stored per account in this browser's localStorage. If browser storage is blocked, these preferences work for the current page session.

New endpoints: `PATCH /api/auth/me` accepts a display name of 2–80 characters; `PATCH /api/chats/:id` accepts a title and/or boolean `pinned` and `archived` fields. Both require an authenticated session and enforce ownership. No new external service or API key is needed for these features. Restart the backend after updating so the new endpoints and table are available.

## Editing, documents, exports, models, and backups

- **Edit a message:** select **Edit question** below a saved question, change it in the composer, and send. **Regenerate reply** repeats a saved question. Both create a new branch containing the earlier turns; the original conversation and its later responses remain unchanged. Branches retain attached documents. A failed reply leaves the branch and draft available for retry.
- **Model status:** the header shows checking, loading, ready, or offline. It refreshes every ten seconds for signed-in users. **Retry** checks the connection immediately. To restart an offline managed model, open Settings and load the selected model.
- **Export:** the header's **Export chat** menu downloads Markdown or text, including messages older than the current page. Text exports retain Markdown characters that were part of the original message.
- **Search:** Ctrl/Command + K focuses history search. Matches include stored message content; snippets provide context. Use History or Archived to choose the relevant collection, and Load earlier messages when a match is in an older part of a long chat.
- **Documents:** in local mode, click **+** in the composer or drop files onto it. Select up to five files per prompt, 5 MB each. Atlas reads Word (.doc and .docx), Excel (.xlsx), PowerPoint (.pptx), OpenDocument (.odt, .ods, .odp), PDF, PNG/JPEG text via OCR, and UTF-8 files such as source code, CSV and Markdown. Office import reads text, not embedded images. Other binary files are stored locally as download-only attachments, excluded from JSON backup and unavailable to the AI. PDFs are limited to 100 pages; extracted text is limited to 500,000 characters per file. Atlas automatically runs offline English OCR with Tesseract.js on PNG/JPEG images and PDF pages without selectable text. Images can be up to 16 megapixels and 10,000 pixels per side. PDF.js renders scans locally. Pages with a text layer use that text only. Clear printed text works best. Verify numbers and names against the original. Files appear beside the question after sending. The latest set of sent files appears only on the original question and is searched automatically for follow-ups in this chat, including after reopening it. Page numbers are optional. Sending a new set replaces the active files. Earlier attachments remain on their original questions. Editing or regenerating reuses the original question’s files. Older unassigned uploads appear as pending files and can be removed before sending. Removing a document does not erase earlier answers that quoted it.
- **Local retrieval:** PDF.js extracts text in a bounded worker on this computer. Extracted pages are stored in SQLite; original bytes are retained for image analysis and download-only attachments. Hybrid keyword and semantic search selects up to five roughly 1,200-character excerpts, with filename/page labels, for the local model. The model is asked to cite these labels and identify missing evidence. This is excerpt retrieval, not whole-document understanding or guaranteed citations. Documents are never sent to OpenAI; document-assisted conversations require local mode. Processing is limited to two concurrent extractions globally, one per account, with a 120-second timeout. Split long scans into smaller files if processing times out.
- **Model choice:** Settings lists installed `.gguf` files in `.tools/local-ai/models`, along with file size and a rough RAM estimate. The bundled model is Qwen2.5 1.5B; no additional weights are downloaded automatically. Add compatible llama.cpp GGUF models to this folder and reopen Settings to choose them. RAM estimates are approximate, not compatibility guarantees. **Load selected model** stops the managed model and loads your selection; switching is blocked during active replies. Selection is remembered for the next launch. Models are shared by accounts on this local server. This feature needs root `npm start`; direct backend startup does not manage an external model process.
- **Shortcuts:** Ctrl/Command + Shift + O starts a new chat; Ctrl/Command + K opens search; Ctrl/Command + / focuses the composer. Existing dark mode is in Settings > Appearance. Escape closes settings and dialogs.
- **Backup:** Settings > Backup & restore downloads an account-scoped JSON file containing conversations, messages, pin/archive flags, and extracted document text. It excludes passwords, sessions, profile fields, browser preferences, model weights, and original document files. Keep the downloaded file private if your chats contain private information.
- **Restore:** choose a version 1 Atlas JSON backup, review the conversation count, then select **Restore as new conversations**. Validation happens before a transaction imports any records. Existing data stays intact; repeated imports create duplicates. Restore accepts up to 10 MB and 1,000 conversations, with at most 10,000 messages and five documents per conversation. For larger complete databases, use the existing backend SQLite backup command instead. This JSON restore does not recreate user accounts.

The backend now manages llama.cpp when launched with `ATLAS_MANAGE_MODEL=1`. The root launcher sets this automatically. It starts the UI without waiting for model readiness so loading/offline status is visible. On Windows, Ctrl+C stops the launcher-owned process trees, including the model; unrelated processes are not targeted.

Implementation: `backend/src/workspace.js` contains account-owned feature routes, `documents.js` and `extract-worker.js` handle extraction/retrieval, and `models.js` manages installed models. `frontend/src/components/AdvancedSettings.jsx` provides model and backup controls. PDF extraction uses Mozilla PDF.js's Node API: https://github.com/mozilla/pdf.js/blob/master/examples/node/getinfo.mjs.

## Chat tools and local AI features

Open **Chat tools** under New conversation after signing in. On mobile, first open Menu.

- **Memory** stores only notes you deliberately save. Atlas sends those notes with regular questions, including to the configured provider if you later enable cloud mode. You can edit or clear them.
- **Assistants** includes Coding, Writing, Learning and Interview presets. Create a named assistant with instructions, select its name to apply it to future messages, or pick Default Atlas. Saving an existing name updates it.
- **Projects** groups conversations into folders. Creating a folder selects it for new chats. Use the sidebar selector to filter or return to All projects. To move an open chat, choose its folder in Projects. Files in the selected folder open their source chat. Files do not automatically become context for unrelated chats.
- **Prompts** lets you save named templates, reuse the current draft and insert a template into the composer for editing before sending.
- Regular **drafts** return on refresh for the new-chat composer and when reopening each saved chat. Sending clears the draft. Memory, assistants, prompts, project assignments and drafts use localStorage keyed by account in this browser. Clearing site data removes these preferences. They are outside the conversation backup.
- **Temporary chat** keeps text turns in page memory only. Leave the chat, end it or refresh to clear it. This mode skips saved memory, file uploads and draft storage. The selected assistant still applies. Temporary replies appear when complete.
- **Dictate** records up to 29 seconds with browser microphone permission. Finish dictation inserts editable English text from local Whisper. **Listen** reads a reply with an installed offline system voice. Select Stop reading to interrupt.
- Code blocks automatically detect common languages or follow the language tag. Copy code preserves the original whitespace. Very long blocks over 24,000 characters remain plain for responsiveness.
- Local MiniLM ranks passages by meaning plus keyword matches. Larger files use up to 80 candidates, and general summaries sample across the document. Short files fit directly. If the model is missing, retrieval falls back to keywords. Up to five excerpts are used, so details can be missed.
- Upload a PNG or JPEG with **+** to ask visual questions. SmolVLM processes the image locally alongside English OCR. Image bytes are saved with that chat for follow-up questions and removed when its conversation is deleted. JSON backups preserve extracted text only. Small visual models can misread fine details.

### Setup on another computer

After installing backend and frontend dependencies and running the existing local runtime setup, run `npm run setup:features` in the project root. It downloads about 345 MB of local model files and verifies their SHA-256 checksums. This installation includes Xenova Whisper Tiny English, Xenova all-MiniLM-L6-v2 and ggml-org SmolVLM 256M Instruct Q8 with its vision projector. Normal inference uses local files. On this computer these models are already installed. Use `npm start` as usual.

## Personalization, canvas and desktop access

Settings includes response style, reply language, chat font, background pattern and pattern colour. Reply language applies to generated answers. The interface and voice dictation use English. The usage dashboard measures elapsed time from sending a regular prompt to the completion event, including title generation. It groups the last 500 measured turns by model in this browser.

Use Open canvas below a saved reply to edit a document or code alongside the chat and download it as Markdown. Each reply has its own editor. Summary opens a selection of key sentences from the complete saved conversation. Canvas edits and Helpful or Unhelpful ratings are stored for the signed-in account in this browser. Use the sidebar toggle on desktop and Latest reply after scrolling up.

On Windows the Atlas AI Assistant desktop shortcut starts local services and opens an Edge app window. It requires the installed project dependencies and models. Closing the window leaves the local services running for the next launch. To recreate the shortcut after moving the project, run npm run desktop:install from its new location.


## Sources, recovery and regional language controls

Open Sources below a new document-assisted reply to inspect the retrieved passage. The text viewer highlights the excerpt and allows page changes. Newly uploaded PDFs also show the original PDF page. Source links identify passages provided to the model, rather than independently verified claims. Use + in an existing chat to select earlier documents together or upload new files. Search snippets open and highlight the matching turn, loading older history as needed.

Delete moves a chat to Trash. Undo restores the last deletion and the sidebar Trash dialog restores older deletions. Settings backups now include trash, sources, available original attachments, and this account's browser workspace and preferences. Browser settings from an imported backup are applied after reload. Restore accepts files up to 128 MB. Older files whose original bytes were discarded retain only their saved text.

Settings > Menus and dictation switches core sidebar and composer labels and selects English, Hindi or Telugu for local speech recognition. Detailed tools and settings still use English. Reply language is independently configurable. Fresh installations need npm run setup:features to install the multilingual Whisper model.
