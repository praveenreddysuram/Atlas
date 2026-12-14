> This file describes the optional cloud deployment only. Docker Compose explicitly uses OpenAI and requires its API key. It cannot run the Windows model server. For local inference use `npm start` from the project root; see README.md. Do not set AI_PROVIDER=local in this Compose stack.

# Atlas AI deployment

Use Node.js 24.12+ or the included Node 24 containers. Production refuses missing/placeholder signing secrets and requires COOKIE_SECURE=true.

1. Copy `.env.example` to `.env`.
2. Generate JWT_SECRET with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and put the result in `.env`.
3. Set OPENAI_API_KEY in the root `.env` for Docker, and optionally OPENAI_MODEL. The key is passed only to the backend. Then set APP_ORIGIN to the exact public HTTPS origin (no trailing slash), and retain COOKIE_SECURE=true.
4. Put the frontend behind your HTTPS reverse proxy and run `docker compose up -d --build --wait`.

Only the frontend port is published. The backend trusts the fixed Nginx address on the private Compose network; Nginx replaces forwarded IP headers. If subnet 172.30.42.0/24 conflicts with your infrastructure, change both static addresses, the subnet and TRUSTED_PROXIES together.

The root `.env` configures Compose; `backend/.env` configures direct Node execution. Production cookies need HTTPS. For plain HTTP local development use the documented Node/Vite setup, not the production containers.

## Temporary public URL

With Docker running, execute:

```powershell
powershell -ExecutionPolicy Bypass -File ./make-live.ps1
```

The script generates a secret for recognized placeholders, enables secure cookies, checks Docker startup and API readiness, opens a Cloudflare tunnel, and configures its exact origin. It downloads cloudflared on first use. Keep the computer running. The URL changes when the tunnel restarts.

The tunnel is for demonstrations: requests arriving through the same upstream share the IP rate limit. A permanent proxy deployment must securely configure its real-client-IP handling rather than trust arbitrary browser headers.

Stop your tunnel process and run `docker compose down`. Avoid `docker compose down -v` unless you intend to delete the database volume. Back up the database before upgrades; see README.md.

Do not deploy the frontend alone without routing `/api` to the backend on the same origin. Configure backups, monitoring, and real account recovery before serving accounts that need those operational guarantees.

The Nginx API proxy disables response buffering and allows 120 seconds for streamed replies. Configure any upstream HTTPS proxy to preserve streaming too. SQLite storage includes conversations; back up the full database.
