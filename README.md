# Personal Objectives

Part of EkPratishat, served at `objectives.ekpratishat.org`. No sign-in with the main site. People write measurable
objectives for 2027; everything sensitive is encrypted **in the browser** with a key derived from the answer to
a hint question, so the server (and its admin) only ever stores ciphertext.

## Run locally
```
npm install
cp .env.example .env     # placeholders only; never commit .env
npm run dev              # http://localhost:3000
npm test
```

## How it behaves
- Edit freely until `LOCK_DATE` (default 2027-01-10), or press "Lock my objectives now".
- After lock the original text is immutable (API and DB triggers); changes are added as dated comments.
- Late signups get a personal 7-day edit window.
- Mid-year (15 Jun to 31 Jul) and year-end (15 Dec to 31 Dec) rating windows.
- Optional letter to yourself with its own **Seal** button (and the same final date). Locking objectives does not seal it. Once sealed, the server withholds it until `LETTER_REVEAL_DATE`.
- Names and email are stored in plaintext (needed for reminders). Forgetting the answer means data loss by design.

## Where is the data?
SQLite file at `DB_PATH` (default `./data/objectives.db`). It is git-ignored, so never committed.
`npm run db:inspect` shows users and counts (add `-- --raw` for ciphertext previews). Goals are encrypted, so they cannot be read from the file.

## Public repo rules
No secrets in git. Config comes from env (`.env.example` lists the keys). `deploy/` holds templates only.

## Deploy (Raspberry Pi)
See `deploy/`: systemd unit, cloudflared config template, backup script.
