# Design: Dockerise the course site with an external courses folder

- **Date:** 1 June 2026
- **Status:** Approved (design) — POC, target image version `0.1.0`
- **Author:** Allan Nielsen (with Claude)

## Problem

The course site (`site/`, Next.js 16.2.6 App Router) must run on a server that
has an old Node version and cannot install the required tooling. The chosen
solution is to ship the site as a self-contained Docker image published to
Docker Hub (private repo `jjswaste/jjs-course-site`).

The course **content** (the repo-root `courses/` folder) must **not** live
inside the image. Instead it lives in a folder on the server that the team can
update simply by copying new/updated course folders and files in. New or changed
courses must appear on the site **live, without restarting the container**.

## Key findings from the codebase

- `site/src/lib/course-paths.ts` defines
  `COURSES_ROOT = path.join(process.cwd(), "..", "courses")` — courses are read
  at **runtime** via Node `fs`, relative to the working directory.
- `site/src/lib/courses.ts` reads course folders/markdown/`course.json` at
  request time, but has an **in-memory production cache**
  (`listCoursesCache`, `courseByIdCache`) that never expires — newly-copied
  courses would not appear until the process restarts.
- `site/next.config.ts` is empty: **not** a static export (`output: "export"`),
  and **not** standalone. The `/courses/[courseId]` route is dynamic (it awaits
  `searchParams`). The `/` and `/courses` listing pages have no dynamic flag, so
  Next would try to **prerender them at build time** — when the image has no
  courses folder.
- Bundled Next 16 docs confirm: `engines.node = ">=20.9.0"`; Turbopack is the
  **default** for `next build`; `--webpack` is a valid build flag. AGENTS.md
  records that Turbopack spawned 200+ workers on this hardware, so the project
  pins the dev script to `--webpack`. The Docker build will do the same.

## Decisions

1. **Image strategy: full production dependencies** (not Next standalone output).
   A multi-stage build whose final image contains the production `node_modules`
   (`npm ci --omit=dev`) plus the built `.next` output, run via `next start`.
   Chosen for simplicity and robustness — no reliance on Next's dependency
   tracing. (Note: isolation from the server comes from Docker itself, not from
   bundling deps; the standalone variant would be equally isolated but smaller.)
2. **Courses are external, read-only, live.** Mounted as a read-only volume; the
   app reads them fresh per request.
3. **Run method: docker-compose.** Target arch **linux/amd64**. The container
   binds to **127.0.0.1:3000**, fronted by an existing reverse proxy (TLS/domain).
4. **Versioning: `0.1.0`** (POC). No `latest` tag — the server pulls an explicit
   version and bumps deliberately.

## Changes

### 1. App code (three surgical changes)

**`site/src/lib/course-paths.ts`** — env-configurable courses root, dev behaviour
unchanged:

```ts
export const COURSES_ROOT = process.env.COURSES_DIR
  ? path.resolve(process.env.COURSES_DIR)
  : path.join(process.cwd(), "..", "courses");
```

**`site/src/lib/courses.ts`** — remove the production in-memory caches so copied-in
courses appear immediately. Delete the `isProd` cache short-circuits in
`listCourses()` and `getCourseById()` (and the `listCoursesCache` /
`courseByIdCache` declarations). The functions otherwise stay identical.

**`site/src/app/page.tsx`** and **`site/src/app/courses/page.tsx`** — add:

```ts
export const dynamic = "force-dynamic";
```

so Next renders them per-request and does not prerender them at build time (when
the image has no courses folder). `/courses/[courseId]` is already dynamic.

### 2. `site/Dockerfile` (multi-stage)

- **Stage `builder`** — `node:22-bookworm-slim`; `npm ci` (all deps); copy source;
  `npm run build` (where the `build` script runs `next build --webpack`).
- **Stage `runner`** — `node:22-bookworm-slim`; `NODE_ENV=production`;
  `npm ci --omit=dev` (production deps only); copy `.next`, `public`,
  `package.json`, `next.config.ts`; run as a non-root user; `EXPOSE 3000`;
  `CMD ["npm","run","start"]` (`next start`).

The `site/package.json` `build` script changes from `next build` to
`next build --webpack` to avoid the Turbopack worker storm on the build host.

### 3. `site/.dockerignore`

Excludes `node_modules`, `.next`, `.git`, Playwright/Vitest output, `*.log`,
local env files. The Docker build context is **`site/`**, so the repo-root
`courses/` folder is outside the context and cannot be copied into the image.

### 4. `site/docker-compose.yml`

```yaml
services:
  course-site:
    image: jjswaste/jjs-course-site:0.1.0
    restart: unless-stopped
    environment:
      - NODE_ENV=production
      - COURSES_DIR=/courses
    volumes:
      - /srv/jjs-courses/courses:/courses:ro
    ports:
      - "127.0.0.1:3000:3000"
```

Read-only mount — the site never writes course content. Bound to localhost for
the reverse proxy to forward to.

### 5. Build & publish (private Docker Hub repo)

Documented workflow, optionally wrapped in `site/scripts/publish.ps1`:

```
docker login
docker build --platform linux/amd64 -t jjswaste/jjs-course-site:0.1.0 ./site
docker push jjswaste/jjs-course-site:0.1.0
```

Repo is private; the server runs `docker login` once before pulling.

### 6. Server / team workflow (documented in `site/DOCKER.md`)

- **Update content:** copy/replace a course folder under
  `/srv/jjs-courses/courses/` → visible within one page load, no restart.
- **Update the app:** bump the tag in `docker-compose.yml`, then
  `docker compose pull && docker compose up -d`.
- Includes an Nginx reverse-proxy example forwarding to `127.0.0.1:3000`.

## Testing

- **Existing unit tests** (`courses.test.ts`, `course-filter.test.ts`) must still
  pass after the code changes (`npm run test`).
- **Local container smoke test:** build the image, run it with a host folder of
  sample courses mounted at `/courses`, confirm `/`, `/courses`, and a course
  page render; then copy a new course folder into the mounted host folder and
  confirm it appears on refresh **without** restarting the container.
- **Build-without-courses check:** the image must build successfully with no
  `courses/` folder present in the build context (proves nothing is baked in and
  the listing pages are not prerendered).

## Out of scope (POC)

- Multi-arch image (amd64 only for now).
- TLS / reverse-proxy configuration itself (server-owned; only an example given).
- Authentication / private course access controls.
- Any short-TTL caching layer (per-request reads are acceptable at this scale).
