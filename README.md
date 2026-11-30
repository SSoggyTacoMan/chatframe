# Chatframe

Paste a raw chat export and get a clean, read-only chat page. The server-side AI restores speakers, timestamps, reply quotes and system events; the app renders them as a plain chat with participant stats. Share the result as a link with an optional password, or download a self-contained HTML file.

**Live:** <https://chatframe-iota.vercel.app>

No chat content is bundled with the project. The app opens on an empty paste screen.

## Run locally

Requires **Node 22+**.

```bash
npm install
npm start
```

Open <http://localhost:3000>. Locally, share records are stored as JSON files under `data/shares`.

Without an AI key, the app still works with its built-in parser for Snapchat, WhatsApp, Discord and `Name: message` copies. AI actions show a clear message until the server is configured.

### AI configuration

Any OpenAI-compatible endpoint works. Set these in `.env` locally, or in the Vercel project's environment variables and redeploy:

```env
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
OPENAI_BASE_URL=https://api.openai.com/v1
```

Local model example:

```env
OPENAI_API_KEY=local
OPENAI_MODEL=llama3.1
OPENAI_BASE_URL=http://localhost:11434/v1
```

The key is only read by the server. It is never sent to the browser.

## Deploying to Vercel

The project is already deployed on Vercel and connected to a private Vercel Blob store.

For a fresh deployment:

1. Import the repo into Vercel.
2. Create a private Blob store, connect it to the project, and make sure `BLOB_READ_WRITE_TOKEN` is set for production/preview.
3. Add `OPENAI_API_KEY` only if you want AI enabled.
4. Deploy.

Static files live in `public/`; API routes are Vercel Functions in `api/`. Share links require persistent storage. If `BLOB_READ_WRITE_TOKEN` is missing on Vercel, link creation is disabled in the UI and the offline file still works.

## What happens

1. Paste a raw copy (or upload a `.txt` file), including indentation, repeated names, timestamps, quote blocks and system events.
2. With AI on, the raw text is sent to `POST /api/ai/parse`. The server instructs the model to reconstruct the conversation as strict JSON, preserving wording. The result is normalized and given speaker counts, percentages and a time range.
3. The overview is shown as a plain chat: a short overview, participant cards, then the conversation. You can filter by participant, edit the title/overview, and switch Light/Dark and Bubbles/Feed.
4. Share it as a password-protected link, or download a standalone HTML file (which can also be password-encrypted in the browser).

If the AI request fails, the built-in parser is used as a fallback.

## Sharing and passwords

### Link

- Stored in a private Vercel Blob store in production, or `data/shares` locally.
- Without a password, the page is served to anyone with the link.
- With a password, the HTML is encrypted at rest with a key derived from the password (scrypt + AES-256-GCM). The stored record contains only the certificate hash and ciphertext.
- The unlock page is server-rendered. A correct password decrypts the page in memory and serves it directly; the plaintext is not written back to storage or cached in a cookie. Refreshing the page asks for the password again.
- Unlock attempts are rate-limited. There is no password recovery.
- Revoke a link by deleting its record (`shares/<id>.json`) from the Blob store or `data/shares` locally.

### Offline file

- A single self-contained HTML file with the CSS inline. No scripts and no external assets.
- With a password, the file is encrypted in the browser with PBKDF2 + AES-256-GCM. The password never reaches the server.

## Privacy and security

- No demo transcript is included in the repository. Nothing is prerecorded or shipped as an example.
- Pasting alone sends nothing. When AI is on and you press restore, the raw chat is sent to the AI provider configured on the server. The provider's retention policy applies.
- Protected share links are encrypted at rest. The Blob store is private; only the function can read it.
- The app serves a strict CSP and security headers. Share pages use a stricter CSP with scripts disabled, `noindex`, `no-referrer`, and `X-Frame-Options: DENY`.
- API bodies are size-limited and JSON endpoints require `application/json` plus a same-origin browser request.
- No CORS is enabled.
- If you enable AI on a public deployment, anyone with the app URL can use the AI endpoints (subject to basic in-memory rate limits). Protect the deployment with Vercel Firewall/Deployment Protection or add an access gate before adding a paid key.
- The current app has no user accounts. The app itself is public; individual share links have optional passwords.

## Project layout

```text
public/            static app (index.html, app.js, parser.js, renderer.js)
api/               Vercel Functions: health, shares, share gate, AI
lib/app.js         request routing, AI proxy, share logic, password encryption
lib/store.js       local filesystem / private Vercel Blob storage
lib/gate-css.js    CSS for the server-rendered password gate
scripts/dev-server.js  local Node server entry
vercel.json        static output, rewrites, headers, function limits
data/              local share storage only (gitignored)
```

## API

- `GET /api/health` → `{ ok, backend, ai, model, shares }`
- `POST /api/ai/parse` → `{ overview, title, summary }`
- `POST /api/ai/summary` → `{ summary }`
- `POST /api/shares` → `{ id, url, protected }`
- `GET /s/:id` → share page or password gate
- `POST /s/:id` → decrypt and serve after a valid password

AI endpoints are rate-limited per IP; the parse endpoint accepts up to 60,000 characters.

## Notes / limits

- Share records are JSON objects in Blob (or local JSON files); there is no database or account system.
- AI quality depends on the configured model. The prompt is written for faithful reconstruction, not summarization; check the output.
- No analytics, no external fonts, no CDN assets.
- Dependencies are pinned and audited. The app uses `@vercel/blob@2.4.0` for private share storage.
