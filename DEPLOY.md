# Make the UI live

## Quick public URL (temporary)

From this folder, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\make-live.ps1
```

The script:

1. Replaces the placeholder `JWT_SECRET` in `.env` if needed
2. Starts `frontend` + `backend` with Docker Compose
3. Downloads `cloudflared` into `.tools/`
4. Opens a public HTTPS tunnel to `http://localhost:5173`
5. Prints the public URL and saves it to `public-url.txt`

Example result:

```text
UI is live at: https://something-random.trycloudflare.com
```

This URL works while your computer is on and the script/tunnel is running. It changes when you restart the tunnel.

## Stop it

```powershell
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
docker compose down
```

## Permanent deployment

For a permanent URL, deploy to a host such as Render, Railway, Fly.io, Vercel/Netlify (frontend only), or your own VPS. You will need an account and the host's CLI/token. The two containers are already prepared:

- `frontend/` — Nginx on port `80`
- `backend/` — Express on port `3001`

Remember to set a real `JWT_SECRET` and use HTTPS (`COOKIE_SECURE=true`) in production.
