-
An app where anyone can sign up, upload their own PDFs, and ask questions in plain
language. Answers are grounded in the uploaded documents and come with inline
citations you can click through to the source page. If the documents don't cover
the question, the app refuses instead of guessing — and tells you what it *can*
answer about.

Built from scratch with retrieval-augmented generation (RAG). No ready-made
"chat with your docs" product or template.

---

## Quick start

### Prerequisites
- Node.js 20+
- Docker Desktop (for Postgres + pgvector)
- An OpenAI API key (embeddings + generation)

### One command (full stack)

```bash
# root .env with OPENAI_API_KEY and JWT_SECRET
docker compose up --build
```

Then open http://localhost:3000. This starts Postgres+pgvector, the Express API,
and the Next.js frontend.

### Local development (two terminals)

```bash
docker compose up -d db          # Postgres + pgvector

# packages/db/.env and apps/api/.env: DATABASE_URL + OPENAI_API_KEY + JWT_SECRET
npm install
cd packages/db && npx prisma7 migrate deploy --schema=prisma/schema.prisma && cd ../..
npx prisma7 generate --schema=packages/db/prisma/schema.prisma

npm run dev:api   # Express on http://localhost:4000
npm run dev:web   # Next.js on http://localhost:3000
```

> **Prisma 7 note.** npm's `latest` tag currently points at Prisma 8 release
> candidates. This project pins Prisma **7.10.1** (stable) and invokes it via the
> `@prisma/prisma7` CLI to avoid RC API churn.

---

## How it works

```
Browser (Next.js)
   │  same-origin fetch to /api/*
   ▼
Next.js middleware ──► Express API (:4000)
                          │
                          ├─ Auth (bcrypt + JWT httpOnly cookie)
                          ├─ Upload: PDF → text (unpdf) → chunk → OpenAI embeddings
                          │          → Postgres (Prisma + pgvector)
                          └─ Chat: embed question → pgvector cosine search
                                    (scoped to user + current version)
                                    → gpt-4o-mini grounded answer + citations
                          │
                          ▼
                    Postgres + pgvector
                    (one store for users, docs, versions, chunks, vectors)
```

A Next.js **middleware** proxies `/api/*` to the Express service at `API_URL`,
read at request time — so Docker targets `http://api:4000` while local dev targets
`http://localhost:4000`, with no rebuild between environments.

### Data model (`packages/db/prisma/schema.prisma`)

- **User** — email (unique), password hash.
- **Document** — owned by a user; `currentVersionId` points at the live version.
- **DocumentVersion** — `@@unique([documentId, versionNumber])`; holds raw text.
- **Chunk** — belongs to a version, carries `userId` **and** `documentId`
  (denormalized for fast, isolated filtered search), text, `pageNumber`,
  `orderIndex`, and `embedding vector(1536)`.

Every foreign key uses `onDelete: Cascade`, so deleting a document removes its
versions and chunks — including their embedding vectors — in one transaction.

### Retrieval (`apps/api/src/routes/chat.ts`)

```sql
SELECT c.id, c."documentId", c."versionId", c."pageNumber", c.content,
       1 - (c.embedding <=> $1::vector) AS similarity
FROM "Chunk" c
JOIN "Document" d ON d.id = c."documentId"
WHERE c."userId" = $2
  AND d."currentVersionId" = c."versionId"
  AND ($3::text IS NULL OR c."documentId" = $3)
ORDER BY c.embedding <=> $1::vector
LIMIT 6;
```

- `WHERE c."userId" = $2` → tenant isolation at the database layer.
- `JOIN ... d."currentVersionId" = c."versionId"` → superseded versions are
  structurally unreachable.
- Weak matches are dropped; if nothing passes, the app returns a friendly refusal
  that names the user's documents.

---

## Decisions and trade-offs

**Postgres + pgvector over a dedicated vector DB.** One store for metadata and
vectors makes isolation and hard-delete single-transaction operations with no
cross-system drift. Cost: raw SQL for the vector column.

**Prisma 7 pinned, not `@latest`.** `latest` resolves to an 8.0.0 RC; a 48-hour
build can't absorb RC API churn.

**Prisma 7 driver adapter.** Prisma 7 requires an explicit adapter
(`@prisma/adapter-pg` + `pg`); `new PrismaClient()` alone throws at runtime. See
`AI_SETUP.md`.

**Vectors via raw SQL.** Prisma can't type `Unsupported("vector")` columns, so
embedding insert/query is raw SQL inside Prisma transactions. All vector SQL lives
in exactly two places (ingest, retrieve).

**Self-contained auth.** Email + password, bcrypt, JWT httpOnly cookie. No provider,
so isolation is explicit and auditable.

**Next.js middleware over `rewrites()`.** `rewrites()` is baked at build time and
can't see the Docker runtime `API_URL`. Middleware reads it per request.

**OpenAI.** `text-embedding-3-small` (1536 dims, matches the schema) and
`gpt-4o-mini` for generation. The wrapper design is provider-agnostic.

**Refusal over guessing.** The brief says "a wrong answer is worse than no answer,"
so retrieval is tuned to over-refuse, and the refusal names the documents the user
has.

---

## What I chose not to build, and why

- **Streaming responses** — the answer is short; groundedness matters more. Cut.
- **Table-aware PDF extraction** — `unpdf` extracts text + page numbers (enough for
  citations); full table reconstruction is a large problem. Documented limit:
  table-heavy PDFs lose layout.
- **Email verification / password reset / OAuth** — auth is deliberately minimal to
  keep isolation visible. Not production auth.
- **Per-document chat scoping in the UI** — the API supports `documentId`; the UI
  searches across all of the user's documents.
- **Full prompt-injection classifier** — sources are treated as data and retrieval
  is scoped by `userId` at SQL level; a dedicated classifier is not built (see
  risks).

---

## Biggest risks

1. **Prompt injection via uploaded documents.** Mitigated structurally (retrieval
   scoped to caller's `userId`; answers only cite retrieved chunks). Residual: an
   injection can distort answer *content* within the user's own corpus. A classifier
   is the next step.
2. **Embedding-model drift.** Changing model/dimension invalidates vectors; the
   schema pins `vector(1536)`, so a model change needs a re-embed migration.
3. **PDF parsing is the weakest link.** Image-only PDFs yield no text; complex
   layouts lose structure. Called out, not hidden.
4. **Cost/abuse.** No per-user rate limits or spend caps yet.
5. **Vercel deploy is provided, not exercised.** The tested path is
   `docker compose up`. `vercel.json` documents the services shape; the documented
   fallback is two Vercel projects with `API_URL` and CORS.

---

## Project layout

```
virallens-rag/
├── apps/
│   ├── web/                # Next.js + Tailwind (App Router, React 19)
│   └── api/                # Express + TypeScript
├── packages/db/            # Prisma schema + migrations (pgvector)
├── docker-compose.yml      # db + api + web
├── vercel.json
├── README.md · DESIGN.md · AI_SETUP.md
└── .env.example
```

---

## API surface

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/signup` | — | create account, set JWT cookie |
| POST | `/api/auth/login` | — | log in, set JWT cookie |
| POST | `/api/auth/logout` | — | clear cookie |
| GET | `/api/auth/me` | cookie | current user |
| POST | `/api/documents` | cookie | upload PDF → parse, chunk, embed, store |
| DELETE | `/api/documents/:id` | cookie | hard-delete doc + versions + chunks + vectors |
| GET | `/api/chat/documents` | cookie | list the caller's documents |
| POST | `/api/chat` | cookie | ask a question → grounded answer + citations |

---

## Testing notes

- **Isolation:** user A uploads a doc; user B asks — B's retrieval can't see A's
  chunks (`WHERE userId` in SQL).
- **Hard delete:** note `count(*)` and `count(embedding)` in `"Chunk"`, delete the
  document, re-count — both drop, no orphaned vectors.
- **Grounded refusal:** ask something unrelated — the app refuses and names the
  documents it *can* answer about.