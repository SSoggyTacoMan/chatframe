# Chatframe

Paste a chat you copied from Snapchat, WhatsApp, Discord or any `Name: message` export and read it as chat bubbles again, or as a plain list. A live preview shows the result while you paste. Search messages, filter by person, share an expiring link (password optional), download one offline HTML file, or print it.

**Live:** <https://chatframe.ssoggy.com>

A chat page is rebuilt from pasted text, so it can be wrong or edited and is not proof of what was sent. Most of this code was written with AI assistance and it has not had an independent security audit; read it before trusting it with anything sensitive.

## Run locally

Requires **Node 22+**.

```bash
npm install
npm start        # http://localhost:3000
npm test
npm run build    # minified static files in dist/
```

Locally, share records are JSON files under `data/shares`.

## Configuration

All settings are optional environment variables (`.env` locally, project settings on Vercel).

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Enables the AI clean-up and summary actions. Any OpenAI-compatible provider. |
| `OPENAI_MODEL`, `OPENAI_BASE_URL` | Default `gpt-4o-mini` at `https://api.openai.com/v1`. |
| `AI_HOURLY_LIMIT` | Total AI requests per hour across all visitors. Default 200. |
| `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob store. Required for share links on Vercel. |
| `PUBLIC_BASE_URL` | Base URL used in share links behind a custom domain or proxy. |
| `TRUST_PROXY` | Set to `1` behind your own reverse proxy so rate limits see client addresses. |

On Vercel: import the repo, connect a private Blob store, add the AI variables if wanted, deploy.

## Behaviour

- Parsing runs in the browser with one self-hosted font and no external assets. AI is off by default; when enabled, raw text goes through `POST /api/ai/parse` to the configured provider.
- Share links are rendered by the server from validated fields. They expire after 30 days unless the sharer picks 1 day, 7 days or no expiry. Expired links are refused immediately and deleted on next access or by a sweep during link creation.
- Deleting requires the delete token, kept in the tab or saved as a private delete link.
- Protected links are encrypted with scrypt + AES-256-GCM. Downloaded HTML files use PBKDF2 + AES-256-GCM in the browser.

## Security

- Share pages: no scripts, `sandbox` CSP, `noindex`, `no-referrer`, `no-store`; link previews never quote the chat.
- Every chat field is escaped by one renderer, covered by tests.
- Password attempts are limited per visitor (per instance) and per link (shared across instances through Blob).
- Share creation and AI calls have per-visitor and total limits. Per-visitor limits are in memory, so add a Vercel Firewall rule if you need hard guarantees.
- Error reports go to Sentry without breadcrumbs, URL queries or fragments.

## Layout

```text
public/        static app: index.html, app.css, app.js, parser.js, renderer.js
api/           Vercel Function entry points
lib/app.js     routing and static files
lib/shares.js  share links, password gate, encryption
lib/ai.js      AI proxy
lib/store.js   filesystem or private Blob storage, expiry, shared counters
lib/http.js    headers, body parsing, rate limiting
test/          node:test suites
```

## API

- `GET /api/health` → `{ ok, backend, ai, model, shares, version }`
- `POST /api/ai/parse` `{ text, meName }` → `{ overview, title, summary }`
- `POST /api/ai/summary` `{ transcript }` → `{ summary }`
- `POST /api/shares` `{ title, summary, data, theme, style, avatars, meName, meKey, password, hint, expiresIn }` → `{ id, url, protected, createdAt, expiresAt, manageToken }`
- `DELETE /api/shares?id=:id` with `x-share-token`
- `GET /s/:id`, `POST /s/:id` (password)

## License

Released under the [MIT License](LICENSE). The Chatframe name, wordmark and logo are not covered by the license. Third-party notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
