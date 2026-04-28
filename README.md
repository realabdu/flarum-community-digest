# Flarum Community Digest

Daily read-only email digests for Flarum communities.

The job reads the previous community calendar day from a Flarum MySQL database, asks OpenAI for a compact maintainer-oriented summary, and sends the result with Resend.

## Features

- Read-only Flarum queries against `posts`, `discussions`, `discussion_tag`, `tags`, and `users`.
- Previous-day window based on your configured community timezone.
- Compact bilingual Arabic/English digest layout.
- Clickable discussion references.
- Plain-text and HTML email bodies.
- Dry-run and DB smoke-test modes.

## Requirements

- Node.js 20+
- A Flarum MySQL database
- A read-only database user
- OpenAI API key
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
- `OPENAI_API_KEY`
- `RESEND_API_KEY`
- `EMAIL_TO`
- `EMAIL_FROM`
- `FORUM_BASE_URL`

Optional environment variables:

- `DB_PORT`, default `3306`
- `OPENAI_MODEL`, default `gpt-5-mini`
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

## Deployment

This repository intentionally does not include a production scheduler or GitHub Actions workflow. Keep deployment automation in your private infrastructure repo, and provide configuration through environment variables or your secret manager.

Run `npm start` once per day after the community's local midnight. The app will read the previous calendar day according to `COMMUNITY_TIME_ZONE`.

## Database Safety

Create a database user with read-only permissions. The app does not write to Flarum, but database permissions should still enforce that boundary.

The queries are capped and filter out hidden, private, and unapproved posts/discussions.

## Limitations

- The SQL assumes a Flarum-compatible schema.
- The digest quality depends on the activity data passed to the model.
- Resend sandbox senders can only send to the account owner; verify a domain before sending to real maintainers.

## License

MIT
