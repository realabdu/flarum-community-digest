# Flarum Community Digest

Daily AI-assisted email digests for open source communities that use [Flarum](https://flarum.org/).

This is a small read-only job for maintainers who want a daily summary of what happened in their forum without manually scanning every new discussion and comment. It reads the previous community calendar day from a Flarum MySQL database, asks a configured LLM (OpenAI-compatible or Gemini) for a compact maintainer-oriented summary, and sends the result with Resend.

It is designed to be forked or deployed by individual communities. It does not require a Flarum extension, does not write to your forum, and does not include hosted infrastructure.

## Who This Is For

- Open source project maintainers running a Flarum forum.
- Community teams that want a daily private maintainer digest.
- Forums where maintainers need to spot active discussions, open questions, and notable contributors.
- Self-hosted deployments where database access, email delivery, and scheduler configuration live in the community's own infrastructure.

## Features

- Read-only Flarum queries against `posts`, `discussions`, `discussion_tag`, `tags`, and `users`.
- Previous-day window based on your configured community timezone.
- Compact bilingual Arabic/English digest layout.
- Clickable discussion references.
- Plain-text and HTML email bodies.
- Dry-run and DB smoke-test modes.

## How It Works

1. A scheduler in your infrastructure runs `npm start` once per day after local midnight.
2. The job reads public, approved, non-hidden Flarum activity for the previous community calendar day.
3. The activity is reduced to a compact JSON payload before it is sent to the configured LLM.
4. The LLM returns a structured digest with grounded discussion IDs and links.
5. The app validates model references against known Flarum discussion IDs and URLs.
6. Resend sends the HTML and plain-text email to your configured maintainers.

The intended output is a maintainer briefing, not a public newsletter. It helps maintainers decide what to read, answer, or follow up on.

## Requirements

- Node.js 20+
- A Flarum MySQL database
- A read-only database user
- OpenAI API key **or** Gemini API key (see `LLM_BACKEND`)
- Resend API key and a verified sender/domain for real recipients

## Configuration

Copy `.env.example` and fill in your values:

```sh
cp .env.example .env
```

Required environment variables:

- `DB_HOST`
- `DB_NAME`
- `DB_USER`
- `DB_PASSWORD`
- `RESEND_API_KEY`
- `EMAIL_TO`
- `EMAIL_FROM`
- `FORUM_BASE_URL`

Depending on `LLM_BACKEND`:

- `OPENAI_API_KEY` (required when `LLM_BACKEND=openai`, the default)
- `GEMINI_API_KEY` (required when `LLM_BACKEND=gemini`)

Optional environment variables:

- `LLM_BACKEND`, LLM provider backend: `openai` (default) or `gemini`
- `DB_PORT`, default `3306`
- `OPENAI_MODEL`, default `gpt-5.4-mini`
- `OPENAI_TIMEOUT_MS`, default `120000`
- `OPENAI_BASE_URL`, base URL for the LLM API (default: `https://api.openai.com`)
- `OPENAI_API_ENDPOINT`, API endpoint to use: `responses` (OpenAI default) or `chat` (Chat Completions, used by Ollama/vLLM/LM Studio etc.), default `responses`
- `OPENAI_API_PATH`, custom API path (e.g. `/api/v1/chat/completions` for Ollama)
- `GEMINI_MODEL`, default `gemini-2.5-flash`
- `COMMUNITY_NAME`, default `Community`
- `COMMUNITY_TIME_ZONE`, default `UTC`
- `LOGO_URL`, optional email header logo
- `MAX_POSTS_PER_RUN`, default `500`, max `1000`
- `DRY_RUN`, default `false`

`EMAIL_TO` supports comma-separated recipients:

```sh
EMAIL_TO=alice@example.com,bob@example.com
```

## Local Usage

Install dependencies:

```sh
npm install
```

Run tests:

```sh
npm test
```

Run a dry run. This still reads the database and calls OpenAI, but it does not send email:

```sh
DRY_RUN=true npm start
```

Test database connectivity and read queries without OpenAI or email:

```sh
npm run smoke:db
```

Send the digest:

```sh
npm start
```

## Deployment Model

This repository intentionally does not include a production scheduler, hosted service, Docker image, or GitHub Actions workflow. Public open source communities have different infrastructure and secret-management needs, so deployment automation should live in your own infrastructure repo or hosting platform.

Run `npm start` once per day after the community's local midnight. The app will read the previous calendar day according to `COMMUNITY_TIME_ZONE`.

Common deployment options:

- Cron on a VM or application server.
- A private scheduled GitHub Actions workflow.
- A scheduled job on your hosting platform.
- A container image built and run by your own infrastructure.

## Database Safety

Create a database user with read-only permissions. The app does not write to Flarum, but database permissions should still enforce that boundary.

The queries are capped and filter out hidden, private, and unapproved posts/discussions.

Only the reduced activity payload is sent to the LLM. The app does not include emails, IPs, or raw user account data in the model input.

## Code Structure

- `src/index.js` orchestrates one digest run.
- `src/config.js` owns environment parsing and defaults.
- `src/timeWindow.js` calculates the previous community calendar day.
- `src/flarumActivity.js` reads and normalizes Flarum activity from MySQL.
- `src/llmDigest.js` thin orchestrator: transforms activity, calls the provider, retries, and validates output.
- `src/llm/` LLM provider abstraction:
  - `index.js` factory — selects provider based on `LLM_BACKEND`.
  - `aiProvider.js` OpenAI-compatible backend (supports Ollama, vLLM, LM Studio, OpenAI, etc.).
  - `geminiProvider.js` Google Gemini backend.
- `src/prompts.js` system and user prompt templates.
- `src/schema.js` JSON schema defining the expected digest structure.
- `src/transform.js` groups comments into discussions for the model input.
- `src/validate.js` sanitizes model output: strips unknown IDs, enforces URL grounding, caps lengths.
- `src/fallback.js` graceful degradation when no activity or parsing fails.
- `src/emailDigest.js` renders HTML and plain-text email bodies, sends via Resend.
- `src/communityDigest.js` barrel re-export for tests and callers.

## Limitations

- The SQL assumes a Flarum-compatible schema.
- The job reads from the database directly instead of using the Flarum API.
- The email is intended for maintainers, not public posting.
- The default digest prompt is bilingual Arabic/English; fork or adjust the prompt/layout for other communities.
- The digest quality depends on the activity data passed to the model.
- Resend sandbox senders can only send to the account owner; verify a domain before sending to real maintainers.

## License

MIT
