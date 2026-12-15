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

When a new image version is published, bump the image tag in the server's copy
of `docker-compose.yml` (the one placed in step 2 above), then:

```bash
docker compose pull
docker compose up -d
```

## Read-aloud (local TTS) assets

Lessons include a **Listen** button from the standalone `read-aloud` add-in (source: `M:\read-aloud`,
vendored here as `vendor/read-aloud-<version>.tgz`). The voice model runs in the learner's browser,
and its files are served from `public/read-aloud/` (git-ignored, ~115 MB).

`npm run build` (and `npm run dev`) runs `read-aloud-assets public/read-aloud` first. That copies the worker
and wasm out of the package and downloads the model from Hugging Face **once**. If `public/read-aloud/` already
exists locally, it is copied into the Docker build context and nothing is downloaded during `docker build`.
Otherwise the builder stage downloads it, so it needs internet access.

To update the add-in, run `npm run pack` in `M:\read-aloud`, copy the new tarball into `vendor/`, and then run
`npm install ./vendor/read-aloud-<version>.tgz`.

If you replace the tarball with a rebuilt one that has the **same version number**, delete `.next/cache` before
building. Webpack's persistent cache identifies packages by version and would otherwise keep the old add-in code.
