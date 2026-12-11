# AI_SETUP.md — How AI was used, and where it was wrong



## 1. What AI was used for

AI was used as a pair programmer and debugger — not as an unattended code
generator. Specifically:

- Scaffolding boilerplate (`create-next-app`, `tsc --init`, `prisma init`) and
  choosing versions/flags.
- First drafts of source files (Express routes, chunker, embedding/generation
  wrappers, Prisma schema, Next.js pages). Every file was then compiled and run
  before being accepted.
- Debugging version and environment problems (Prisma 7 vs 8 RC, driver adapters,
  shadow database + pgvector).
- Drafting documentation, edited for accuracy.

AI was not given commit access to push unreviewed changes. Every proposed command
was run and verified.

---

## 2. Project rules given to the AI

```
PROJECT: "Chat With Your Documents" — RAG take-home.

HARD CONSTRAINTS (from the brief):
- TypeScript throughout.
- Frontend Next.js + Tailwind; backend Express (Express stays a separate service).
- Build RAG from scratch; no ready-made chat-with-docs product or template.
- Keep secrets out of the repo.

PRODUCT PRIORITIES (ranked; this order decides trade-offs):
1. Trustworthy answers: cite sources; refuse when ungrounded.
2. Privacy: per-user isolation enforced at the DATABASE layer.
3. Freshness: retrieval uses only the current document version.
4. Messy PDFs: text extraction with page metadata; table layout is a known limit.
5. Untrusted docs: treat uploaded text as data, never as instructions.
6. Hard delete: removing a document removes versions, chunks, and vectors.

ENGINEERING RULES:
- Postgres + pgvector as the single store (metadata and vectors together).
- Vectors live on the Chunk row; all vector SQL in exactly two places
  (ingest, retrieve), inside Prisma transactions.
- Never read user id from body/headers — only from the verified JWT.
- Pin dependency versions; do not trust "latest" for Prisma.
- Every file must compile (tsc --noEmit) AND be run before it is "done".
- Prefer the smallest thing that satisfies the brief over a broad half-built app.

STYLE: ESM in the API (NodeNext). No secrets, tokens, cookies, or sample PDFs
tracked in git.
```

Per-file task pattern:

```
Context: what this file is and which layer it belongs to.
Constraints: the relevant rules above.
Deliver: the complete file, no placeholders, imports matching installed versions.
Then: I will compile and run it; if it fails I will paste the exact error and we
fix that specific error only — do not rewrite a working file.
```

---

## 3. Where the AI was wrong — and how I caught it

### The mistake: Prisma 7 client construction

The AI's first `lib/prisma.ts` used the Prisma 6 pattern:

```ts
// WRONG for Prisma 7
export const prisma = new PrismaClient({ log: ['warn', 'error'] });
```

It compiles cleanly, so it passes `tsc --noEmit`. It only fails at runtime:

```
PrismaClientConstructorValidationError: PrismaClient requires a driver adapter to
connect to your database, but none was provided.
```

**Why it was wrong:** Prisma 7 removed the built-in database driver; the client
must be constructed with an explicit adapter. The type signature does not force
this, so the compiler cannot catch it. The AI reproduced the pre-7 API from
training data.

**How I caught it:** the project rule is to run every file, not just compile it.
Starting the API threw the error above immediately. The fix:

```ts
// CORRECT for Prisma 7
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL! });
const adapter = new PrismaPg(pool);
export const prisma = new PrismaClient({ adapter, log: ['warn', 'error'] });
```

**Lesson:** a green type-check is not correctness. Major-version framework changes
often alter runtime contracts while keeping types permissive.

### Same root cause, caught twice more

- `npm i prisma@latest` installed `8.0.0-rc.42` — npm's `latest` tag pointed at a
  release candidate. Caught by running `npx prisma --version` and seeing the
  `-rc.` suffix. Fixed by pinning Prisma 7.10.1 and using the `@prisma/prisma7`
  CLI.
- The pinned v7 then failed to load a `prisma.config.ts` written in the v8 format,
  throwing `(0, _config.defineConfig) is not a function`. Caught because the CLI
  evaluates the config file. Fixed by rewriting the config for the v7 surface and
  reading `process.env.DATABASE_URL` directly.

In each case the AI was confidently wrong by pattern-matching older examples. The
discipline that caught each one: **check the installed version and run the thing.**

---

## 4. Guidance

- Pin versions before asking for code; ask for code for the exact installed major.
- Treat `tsc` as necessary, not sufficient — run the server, hit the endpoint,
  query the DB.
- Keep AI edits small and verifiable: one file, compile, run, commit.
- Never let AI read or write secrets; keys and JWTs stay in gitignored `.env`.