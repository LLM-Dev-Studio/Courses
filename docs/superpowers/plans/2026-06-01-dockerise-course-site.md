# Dockerise Course Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Next.js course site as a self-contained private Docker image (`jjswaste/jjs-course-site:0.1.0`) that reads course content live from an external, read-only volume the team copies into — no rebuild or restart required to publish a course.

**Architecture:** Multi-stage Docker build (`node:22-bookworm-slim`) producing an image with production `node_modules` + the built `.next` output, run via `next start`. The app's courses root becomes env-configurable (`COURSES_DIR`); the two listing pages are forced dynamic so they are not prerendered at build time and re-read the folder per request; the production in-memory cache is removed so copied-in courses appear immediately. Deployed via `docker-compose` bound to `127.0.0.1:3000` behind an existing reverse proxy.

**Tech Stack:** Next.js 16.2.6 (App Router, webpack build), Node 22, Vitest, Docker / docker-compose, Docker Hub (private).

**Branch:** `feat/dockerise-course-site` (already created; the design spec is committed there).

**Spec:** `docs/superpowers/specs/2026-06-01-dockerise-course-site-design.md`

---

## File Structure

| File | Responsibility | Action |
|------|----------------|--------|
| `site/src/lib/course-paths.ts` | Resolve the courses root from `COURSES_DIR` env or fall back to `<cwd>/../courses` | Modify |
| `site/src/lib/course-paths.test.ts` | Unit-test the pure path-resolution function | Create |
| `site/src/lib/courses.ts` | Remove the production in-memory caches | Modify |
| `site/src/lib/courses.live.test.ts` | Regression test: new courses appear without restart in production | Create |
| `site/src/app/page.tsx` | Force dynamic rendering of the home page | Modify |
| `site/src/app/courses/page.tsx` | Force dynamic rendering of the catalogue page | Modify |
| `site/package.json` | Build with webpack (not Turbopack) | Modify |
| `site/Dockerfile` | Multi-stage build → runnable production image | Create |
| `site/.dockerignore` | Keep build context lean; guarantee courses never enter the image | Create |
| `site/docker-compose.yml` | Run the image with the read-only courses volume on localhost | Create |
| `site/scripts/publish.ps1` | Build + push the image to Docker Hub | Create |
| `site/DOCKER.md` | Build/publish + server + content-update runbook | Create |

---

## Task 1: Make the courses root env-configurable

**Files:**
- Modify: `site/src/lib/course-paths.ts`
- Test: `site/src/lib/course-paths.test.ts`

- [ ] **Step 1: Write the failing test**

Create `site/src/lib/course-paths.test.ts`:

```ts
import path from "node:path";

import { resolveCoursesRoot } from "@/lib/course-paths";

describe("resolveCoursesRoot", () => {
  it("uses COURSES_DIR when it is set", () => {
    expect(resolveCoursesRoot({ COURSES_DIR: "/courses" }, "/app")).toBe(
      path.resolve("/courses"),
    );
  });

  it("falls back to <cwd>/../courses when COURSES_DIR is absent", () => {
    expect(resolveCoursesRoot({}, "/app/site")).toBe(
      path.join("/app/site", "..", "courses"),
    );
  });

  it("ignores a blank COURSES_DIR", () => {
    expect(resolveCoursesRoot({ COURSES_DIR: "   " }, "/app/site")).toBe(
      path.join("/app/site", "..", "courses"),
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm --prefix site run test -- course-paths`
Expected: FAIL — `resolveCoursesRoot is not a function` (it is not exported yet).

- [ ] **Step 3: Implement the resolver**

Replace the contents of `site/src/lib/course-paths.ts` with:

```ts
import path from "node:path";

export function resolveCoursesRoot(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.COURSES_DIR;
  if (configured && configured.trim() !== "") {
    return path.resolve(configured);
  }
  return path.join(cwd, "..", "courses");
}

export const COURSES_ROOT = resolveCoursesRoot();

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
```

Note: `COURSES_ROOT` keeps its existing name and type, so `courses.ts` needs no change here. The default branch reproduces the previous behaviour exactly.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm --prefix site run test -- course-paths`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add site/src/lib/course-paths.ts site/src/lib/course-paths.test.ts
git commit -m "feat: make courses root configurable via COURSES_DIR"
```

---

## Task 2: Remove the production in-memory cache (live updates)

**Files:**
- Modify: `site/src/lib/courses.ts:8`, `site/src/lib/courses.ts:387-422`, `site/src/lib/courses.ts:424-531`
- Test: `site/src/lib/courses.live.test.ts`

- [ ] **Step 1: Write the failing regression test**

Create `site/src/lib/courses.live.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, vi } from "vitest";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "courses-live-"));
  // course-paths.ts reads COURSES_DIR at import time, so stub env BEFORE importing.
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("COURSES_DIR", tmpDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

it("reflects newly added courses without a restart, even in production", async () => {
  fs.mkdirSync(path.join(tmpDir, "Course A"));

  const { listCourses } = await import("@/lib/courses");
  expect(await listCourses()).toHaveLength(1);

  fs.mkdirSync(path.join(tmpDir, "Course B"));
  expect(await listCourses()).toHaveLength(2);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm --prefix site run test -- courses.live`
Expected: FAIL — second assertion gets `1`, not `2`, because `listCoursesCache` returns the stale result under `NODE_ENV=production`.

- [ ] **Step 3: Remove the caches from `courses.ts`**

In `site/src/lib/courses.ts`:

(a) Delete the `isProd` constant near the top (currently line 8):

```ts
const isProd = process.env.NODE_ENV === "production";
```

(b) Replace the `listCourses` cache scaffolding. Delete this line above the function (currently line 387):

```ts
let listCoursesCache: CourseSummary[] | null = null;
```

Inside `listCourses`, delete the opening guard line:

```ts
  if (isProd && listCoursesCache) return listCoursesCache;
```

and the closing line before `return summaries;`:

```ts
  if (isProd) listCoursesCache = summaries;
```

(c) Replace the `getCourseById` cache scaffolding. Delete this line above the function (currently line 424):

```ts
const courseByIdCache = new Map<string, CourseData | null>();
```

Inside `getCourseById`, delete the opening guard line:

```ts
  if (isProd && courseByIdCache.has(courseId)) return courseByIdCache.get(courseId)!;
```

the success-path cache write before `return result;`:

```ts
    if (isProd) courseByIdCache.set(courseId, result);
```

and the not-found cache write before the final `return null;`:

```ts
  if (isProd) courseByIdCache.set(courseId, null);
```

After these deletions `listCourses` reads the directory and returns `summaries` on every call, and `getCourseById` scans and returns on every call — no caching.

- [ ] **Step 4: Run the regression test to verify it passes**

Run: `npm --prefix site run test -- courses.live`
Expected: PASS.

- [ ] **Step 5: Run the full test suite to confirm nothing else broke**

Run: `npm --prefix site run test`
Expected: PASS (existing `courses.test.ts`, `course-filter.test.ts`, plus the two new tests).

- [ ] **Step 6: Commit**

```bash
git add site/src/lib/courses.ts site/src/lib/courses.live.test.ts
git commit -m "feat: remove prod course cache so copied-in courses appear live"
```

---

## Task 3: Force dynamic rendering and switch the build to webpack

**Files:**
- Modify: `site/src/app/page.tsx`
- Modify: `site/src/app/courses/page.tsx`
- Modify: `site/package.json:7`

- [ ] **Step 1: Add `force-dynamic` to the home page**

In `site/src/app/page.tsx`, add this line immediately after the import block (before `export default async function HomePage`/`Home`):

```ts
export const dynamic = "force-dynamic";
```

- [ ] **Step 2: Add `force-dynamic` to the catalogue page**

In `site/src/app/courses/page.tsx`, add this line immediately after the import block (before `export default async function CoursesPage`):

```ts
export const dynamic = "force-dynamic";
```

- [ ] **Step 3: Switch the build script to webpack**

In `site/package.json`, change the `build` script from:

```json
    "build": "next build",
```

to:

```json
    "build": "next build --webpack",
```

(Turbopack is the Next 16 default and spawned 200+ workers on this hardware per `site/AGENTS.md`; `--webpack` is the project's known-good bundler.)

- [ ] **Step 4: Build to verify the pages are dynamic and the build succeeds**

Run: `npm --prefix site run build`
Expected: build completes successfully, and in the printed route table `/` and `/courses` are marked **`ƒ (Dynamic)`** (not `○ (Static)`). `/courses/[courseId]` remains dynamic.

- [ ] **Step 5: Commit**

```bash
git add site/src/app/page.tsx site/src/app/courses/page.tsx site/package.json
git commit -m "feat: render course listing pages dynamically; build with webpack"
```

---

## Task 4: Add the Dockerfile

**Files:**
- Create: `site/Dockerfile`

- [ ] **Step 1: Create `site/Dockerfile`**

```dockerfile
# syntax=docker/dockerfile:1

# ---- Stage 1: build ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Install all dependencies (incl. dev) for the build.
COPY package.json package-lock.json ./
RUN npm ci

# Build the app. Courses are NOT in the build context (see .dockerignore /
# build context note) and the listing pages are force-dynamic, so the build
# does not read or bake in any course content.
COPY . .
RUN npm run build

# ---- Stage 2: runtime ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV COURSES_DIR=/courses

# Production dependencies only (next start needs next + runtime deps, not the
# build/test tooling).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Built output + assets + runtime config.
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts

# Run as the image's built-in non-root user.
USER node

EXPOSE 3000
CMD ["npm", "run", "start"]
```

- [ ] **Step 2: Build the image locally to verify the Dockerfile**

Run (from the repo root): `docker build --platform linux/amd64 -t jjswaste/jjs-course-site:0.1.0 ./site`
Expected: build succeeds through both stages with no error. (This also proves the image builds with **no** `courses/` folder in the context — `./site` is the context and `courses/` lives at the repo root, outside it.)

- [ ] **Step 3: Commit**

```bash
git add site/Dockerfile
git commit -m "feat: add multi-stage Dockerfile for the course site"
```

---

## Task 5: Add `.dockerignore`

**Files:**
- Create: `site/.dockerignore`

- [ ] **Step 1: Create `site/.dockerignore`**

```
node_modules
.next
.git
.gitignore
coverage
playwright-report
test-results
npm-debug.log*
*.log
.env*
Dockerfile
.dockerignore
docker-compose.yml
```

- [ ] **Step 2: Re-build to confirm the context still builds and is leaner**

Run (from the repo root): `docker build --platform linux/amd64 -t jjswaste/jjs-course-site:0.1.0 ./site`
Expected: build succeeds; the `transferring context` size is small (source only, no `node_modules`/`.next`).

- [ ] **Step 3: Commit**

```bash
git add site/.dockerignore
git commit -m "chore: add .dockerignore to keep build context lean"
```

---

## Task 6: Add `docker-compose.yml`

**Files:**
- Create: `site/docker-compose.yml`

- [ ] **Step 1: Create `site/docker-compose.yml`**

```yaml
services:
  course-site:
    image: jjswaste/jjs-course-site:0.1.0
    restart: unless-stopped
    environment:
      - NODE_ENV=production
      - COURSES_DIR=/courses
    volumes:
      # Host folder the team copies course folders into (read-only for the app).
      - /srv/jjs-courses/courses:/courses:ro
    ports:
      # Localhost only; the existing reverse proxy forwards to this.
      - "127.0.0.1:3000:3000"
```

- [ ] **Step 2: Validate the compose file syntax**

Run (from `site/`): `docker compose -f site/docker-compose.yml config`
Expected: prints the resolved configuration with no error.

- [ ] **Step 3: Commit**

```bash
git add site/docker-compose.yml
git commit -m "feat: add docker-compose for localhost deploy behind reverse proxy"
```

---

## Task 7: Add the publish script and the runbook

**Files:**
- Create: `site/scripts/publish.ps1`
- Create: `site/DOCKER.md`

- [ ] **Step 1: Create `site/scripts/publish.ps1`**

```powershell
#requires -Version 7.0
[CmdletBinding()]
param(
  [string]$Version = "0.1.0",
  [string]$Image = "jjswaste/jjs-course-site"
)

$ErrorActionPreference = "Stop"

# Build context is this script's parent's parent: the site/ directory.
$siteDir = Split-Path -Parent $PSScriptRoot

Write-Host "Building $Image`:$Version (linux/amd64) from $siteDir"
docker build --platform linux/amd64 -t "${Image}:${Version}" $siteDir

Write-Host "Pushing $Image`:$Version to Docker Hub"
docker push "${Image}:${Version}"

Write-Host "Done. Deploy on the server with: docker compose pull && docker compose up -d"
```

- [ ] **Step 2: Create `site/DOCKER.md`**

````markdown
# Running the course site with Docker

The site is published as a private Docker Hub image,
`jjswaste/jjs-course-site`. Course **content lives outside the image**, in a
folder on the server that you update by copying course folders in. New or
changed courses appear on the site within one page load — no restart needed.

## Build & publish (maintainer)

Requires Docker and a Docker Hub login with access to the private repo.

```powershell
docker login
./site/scripts/publish.ps1 -Version 0.1.0
```

This builds `linux/amd64` and pushes `jjswaste/jjs-course-site:0.1.0`.

## Server: first-time setup

1. Install Docker + the compose plugin (one-time, by an admin).
2. Create the content folder and the compose file:
   - Content folder: `/srv/jjs-courses/courses/`
   - Copy `site/docker-compose.yml` to the server (e.g. `/srv/jjs-courses/docker-compose.yml`).
3. Authenticate to pull the private image: `docker login`.
4. Start it:

```bash
cd /srv/jjs-courses
docker compose pull
docker compose up -d
```

The container listens on `127.0.0.1:3000`. Point your reverse proxy at it.

### Nginx reverse-proxy example

```nginx
server {
    listen 443 ssl;
    server_name courses.example.com;

    # ssl_certificate / ssl_certificate_key managed by your proxy/TLS setup

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Adding or updating a course (the team)

1. Copy the course folder (the one containing `course.json`, `1-intro.md`, and
   `modules/`) into `/srv/jjs-courses/courses/`.
2. That's it — refresh the site; the course is listed. No restart.

A course folder's creation time on the server is used as its "added" date for
the newest-courses ordering on the landing page.

## Updating the app itself

When a new image version is published, bump the tag in `docker-compose.yml`,
then:

```bash
docker compose pull
docker compose up -d
```
````

- [ ] **Step 3: Commit**

```bash
git add site/scripts/publish.ps1 site/DOCKER.md
git commit -m "docs: add publish script and Docker runbook"
```

---

## Task 8: End-to-end container smoke test (live update proof)

**Files:** none created; this verifies the whole system. Run from the repo root (`m:\Courses`). Uses host port **3100** to avoid clashing with a local `next dev` on 3000.

- [ ] **Step 1: Create a throwaway courses fixture outside the build context**

```powershell
$fixture = Join-Path (Get-Location) "_smoke-courses"
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Smoke Course A") | Out-Null
```

- [ ] **Step 2: Ensure the image is built**

Run: `docker build --platform linux/amd64 -t jjswaste/jjs-course-site:0.1.0 ./site`
Expected: build succeeds.

- [ ] **Step 3: Run the container with the fixture mounted read-only**

```powershell
docker run -d --name jjs-course-smoke -p 127.0.0.1:3100:3000 `
  -v "${fixture}:/courses:ro" jjswaste/jjs-course-site:0.1.0
```

Expected: prints a container id. Then confirm it is healthy:

Run: `docker logs jjs-course-smoke`
Expected: a line like `▲ Next.js 16.2.6` and `Ready` (and **no** error loading `next.config.ts`).

- [ ] **Step 4: Verify the first course is listed**

```powershell
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3100/courses).Content -match "Smoke Course A"
```

Expected: `True`.

- [ ] **Step 5: Add a second course to the mounted folder and verify it appears live (no restart)**

```powershell
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Smoke Course B") | Out-Null
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3100/courses).Content -match "Smoke Course B"
```

Expected: `True` — proving the volume is read live with no container restart.

- [ ] **Step 6: Tear down the smoke test**

```powershell
docker rm -f jjs-course-smoke
Remove-Item -Recurse -Force $fixture
```

Expected: container removed, fixture deleted. (No commit — this task created no tracked files.)

---

## Self-Review

**Spec coverage:**
- External courses via env-configurable path → Task 1. ✓
- Live updates (no restart) → Task 2 (cache removal) + Task 3 (`force-dynamic`), proven in Task 8. ✓
- Courses never in the image → Task 5 (`.dockerignore`) + build context note in Task 4 Step 2. ✓
- Full-deps self-contained image, `next start` → Task 4. ✓
- Webpack build (Turbopack constraint) → Task 3 Step 3. ✓
- docker-compose, localhost:3000, reverse proxy → Task 6 + Nginx example in Task 7. ✓
- Private Docker Hub publish at `0.1.0`, no `latest` → Task 7 publish script. ✓
- Team/server runbook → Task 7 `DOCKER.md`. ✓

**Placeholder scan:** No TBD/TODO; every code and command step shows the actual content. ✓

**Type/name consistency:** `resolveCoursesRoot` and `COURSES_ROOT` (Task 1) are used consistently; `listCourses`/`getCourseById` names match `courses.ts`; image tag `jjswaste/jjs-course-site:0.1.0` and `COURSES_DIR=/courses` are identical across the Dockerfile, compose, publish script, and runbook. ✓
