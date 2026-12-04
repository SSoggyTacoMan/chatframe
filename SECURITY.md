# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

Use GitHub's private vulnerability reporting instead: open the repository's
**Security** tab and choose **Report a vulnerability**. This keeps the report
private until a fix is ready.

Please include:

- what you found and why it matters
- steps to reproduce it
- the affected URL, version or commit
- any proof-of-concept or logs (redact real secrets and chat content)

You can expect an initial response within a few days. Please give me a
reasonable amount of time to fix the issue before any public disclosure.

## Scope

In scope:

- the application code in this repository
- the live deployment at <https://chatframe.ssoggy.com>

Out of scope:

- findings that require access to my Vercel, Blob or AI provider accounts
- reports from automated scanners without a concrete, reproducible impact
- social engineering, spam or denial-of-service through raw traffic volume

## Secrets

API keys and tokens are configured only through environment variables and are
never committed. If you believe a secret has leaked, report it privately as
described above so it can be rotated.
