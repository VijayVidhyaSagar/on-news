# Deploying ON to GitHub Pages

ON is a **fully static site**: HTML, CSS, JavaScript modules, JSON snapshots, and media files. There is no build step, no package install, and no server required in production. GitHub Pages serves the repository directly from its root.

The only moving part is the snapshot workflow: a scheduled GitHub Action fetches RSS feeds and commits fresh `data/news-<lang>.json` files. GitHub Pages republishes automatically when those commits land.

> For local development, architecture, and test procedures, see [DEVELOPMENT.md](DEVELOPMENT.md). For OBS/YouTube streaming, see [STREAMING.md](STREAMING.md).

---

## 1. What gets deployed

| Path | Purpose | Required |
| --- | --- | --- |
| `index.html` | Main reader | yes |
| `studio.html` | Full-screen broadcast studio | yes |
| `assets/` | JavaScript, CSS, 3D model, BGM, icons | yes |
| `data/news-<lang>.json` | Scheduled news snapshots | yes |
| `data/fallback-<lang>.json` | Last-resort offline briefings | yes |
| `feeds.json` | Feed list used by the server and the workflow | yes |
| `.nojekyll` | Disables Jekyll processing | yes |
| `server.py`, `tools/` | Local development and snapshot generation | not required at runtime; Pages still publishes them as static files |
| `*.md` | Documentation | optional |

Static hosting reads `data/news-<lang>.json` first and falls back to `data/fallback-<lang>.json`. It never needs the Python server.

Current payload is roughly **28 MB total**: about 27 MB of assets (`model.glb` ≈ 11 MB, `on_news_bgm.flac` ≈ 16 MB) plus about 1.3 MB of JSON. That is well inside GitHub Pages limits.

---

## 2. Prerequisites

- A GitHub account.
- The repository contents, either as a local checkout or as files uploaded through the web UI.
- A **public** repository on GitHub Free. GitHub Pages for a private repository requires GitHub Pro, Team, or Enterprise.
- Optional: `git` and `gh` for command-line setup. This workspace does not include a `git` binary, so use another machine or GitHub's web uploader if needed.

---

## 3. Deploy from a branch (recommended)

This is the setup the repository is designed for. The snapshot workflow commits to `main`; Pages rebuilds on every push.

### 3.1 Create and push the repository

On a machine with Git:

```bash
cd /path/to/on-news
git init
git add .
git commit -m "ON news site"
git branch -M main
git remote add origin git@github.com:<user>/<repo>.git
git push -u origin main
```

If the repository already exists, just push the current contents.

<details>
<summary>No Git? Upload through the browser</summary>

1. Create a new repository on GitHub.
2. Use **Add file → Upload files**.
3. Upload the repository contents, keeping the folder structure.
4. The web uploader accepts up to **100 files at a time** and **25 MiB per file**. `model.glb` (11 MB) and `on_news_bgm.flac` (16 MB) are under that per-file limit, but upload them separately if the batch fails.
5. Commit to `main`.

The web uploader is fine for a one-time publish, but the snapshot workflow needs a real repository and Actions enabled.

</details>

### 3.2 Enable Pages

1. Open the repository on GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Set **Branch** to `main` and the folder to **/ (root)**.
5. Click **Save**.

Wait for the first deployment to finish. The site appears at:

```text
https://<user>.github.io/<repo>/
```

The studio is at:

```text
https://<user>.github.io/<repo>/studio.html
```

Do **not** choose the “GitHub Actions” source unless you also add a Pages deployment workflow. The included workflow only refreshes data; it does not upload a Pages artifact.

### 3.3 Verify the first publish

Open the site and check:

- The main page renders headlines and the **ON Studio** link.
- `studio.html` loads and **Go live** starts the broadcast.
- The eight language channels load.
- The browser console has no errors.
- `data/news-<lang>.json` is reachable.

A quick command-line smoke test:

```bash
BASE="https://<user>.github.io/<repo>"

for path in / /studio.html /assets/app.js /assets/studio.js \
            /assets/on_news_bgm.flac /data/news-ta.json /data/fallback-ta.json; do
  printf '%s  %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$path")" "$path"
done
```

Every path should return `200`. If `studio.html` or the assets return `404`, check the Pages branch/folder setting and filename case (GitHub Pages is case-sensitive).

Check the media type:

```bash
curl -sI "$BASE/assets/on_news_bgm.flac" | grep -i '^content-type'
```

GitHub Pages serves `.flac` as `audio/flac` or `audio/x-flac`; both are accepted by current Firefox, Chrome, Edge, and Safari. If a proxy or custom CDN rewrites it to `application/octet-stream`, configure that layer to send an audio type.

---

## 4. Enable the snapshot workflow

The site is static, so news is only as fresh as the last committed snapshot.

### 4.1 Allow the workflow to write

1. Go to **Settings → Actions → General**.
2. Under **Workflow permissions**, select **Read and write permissions**.
3. Save.

The workflow requests `contents: write` and commits with the `on-news-bot` identity.

### 4.2 Run it once manually

1. Open the **Actions** tab.
2. Select **Refresh news snapshots**.
3. Click **Run workflow** on `main`.
4. Confirm the job succeeds and a commit such as `chore: refresh news snapshots [skip ci]` appears.

The scheduled run then executes every 30 minutes:

```yaml
on:
  schedule:
    - cron: '*/30 * * * *'
  workflow_dispatch:
```

GitHub's scheduler is best-effort; runs can be delayed during busy periods. Treat 30 minutes as a floor, not a guarantee.

### 4.3 What happens when a feed fails

`tools/build_snapshot.py` writes each language independently:

- A language with usable stories gets a new `data/news-<lang>.json`.
- A language where every source fails keeps its previous snapshot.
- The workflow commits the languages that succeeded. If **no** language produced a usable snapshot, it exits without committing.

This keeps one broken publisher from freezing all eight channels. Check the Actions log for `SKIPPED` or `ERROR` lines.

### 4.4 Scheduled workflow caveats

- Scheduled workflows run only on the **default branch**.
- In a public repository, GitHub disables scheduled workflows after **60 days without repository activity**. The snapshot commits normally count as activity; if the workflow starts failing for two months, re-enable it from the Actions tab.
- On a private repository, each run consumes Actions minutes. A 30-minute cron is about **96 runs/day**; if each run takes 1–2 minutes, that can exceed the Free plan's 2,000 private-repo minutes per month. Use a public repository, reduce the frequency, or switch to a custom Pages deployment workflow if this matters.
- A fork does not inherit a working write-enabled schedule for the parent repository. Enable Actions and the workflow permissions in the fork, then run the workflow once.

---

## 5. Custom domain

### 5.1 Add the domain in GitHub

1. Go to **Settings → Pages → Custom domain**.
2. Enter the domain (for example `news.example.com`) and save.
3. GitHub creates a `CNAME` file in the publishing source. Do not delete it.
4. Wait for DNS, then enable **Enforce HTTPS**.

### 5.2 DNS records

For a `www` or subdomain, create a CNAME:

```text
www.example.com  CNAME  <user>.github.io
```

For an apex domain (`example.com`), use GitHub Pages' A/AAAA records. Verify the current values in GitHub's documentation before creating them; the commonly published IPv4 addresses are:

```text
185.199.108.153
185.199.109.153
185.199.110.153
185.199.111.153
```

If you use an apex domain, also configure the `www` CNAME and choose one as the canonical host.

### 5.3 Static mode on a custom domain

ON detects `*.github.io`, `*.pages.dev`, `?static=1`, and `<html data-mode="static">`.

A custom domain does not contain `github.io`, so the first page load tries `/api/news`, receives a 404 from Pages, and then falls back to `data/news-<lang>.json`. This works, but it costs one failed request per page load and puts a 404 in the console.

For a clean setup, choose one:

- Link to the studio with `?static=1`, for example `https://news.example.com/studio.html?static=1`.
- Add `data-mode="static"` to the `<html>` element in both `index.html` and `studio.html`:

  ```html
  <html lang="en" data-lang="en" data-mode="static">
  ```

The attribute approach is best if the custom domain is the permanent home. Note that it forces static mode **on every host**, including local development from the same files; use `?static=1` instead if you still run the live Python server locally.

---

## 6. GitHub Pages limits and ON's footprint

Official limits (see [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)):

| Limit | Value | ON today |
| --- | --- | --- |
| Published site size | 1 GB | ≈ 28 MB |
| Source repository | 1 GB recommended | ≈ 30 MB plus history |
| Single file | 100 MiB hard limit; 50 MiB warning | largest is 16 MB |
| Browser upload | 25 MiB per file | both media files fit |
| Bandwidth | 100 GB/month soft limit | depends on traffic |
| Branch builds | 10/hour soft limit | ≈ 48/day, about 2/hour |
| Deployment timeout | 10 minutes | a static publish is seconds |
| Request rate limiting | possible `429` | no action needed at normal traffic |

Notes:

- The 16 MB FLAC is fetched only by the studio, not the main page. At 16 MB per studio session, 100 GB is roughly **6,000 sessions/month** before the soft limit. The main page also loads the 11 MB `model.glb` once per browser (cached afterwards).
- If the studio is embedded in an always-on stream or opened frequently, consider transcoding the BGM to Opus/MP3 and changing the `<audio>` source. Keep the FLAC master if you want lossless.
- Each snapshot commit adds a small amount to Git history. At 48 commits/day the repository grows slowly; it is not a problem at the current size, but review repository size after a year.
- GitHub Pages is not a general-purpose high-bandwidth CDN. For a popular public stream, put a CDN in front or host media separately.

---

## 7. Caching and freshness

- `data/news-<lang>.json` is fetched with `cache: 'no-store'`, so the browser bypasses its HTTP cache on each load.
- GitHub Pages' CDN can still serve a cached copy for a short period. Expect new snapshots to appear within roughly **10 minutes** of the Pages build completing.
- Static assets (JavaScript, CSS, model, BGM) may be cached by the browser and CDN. After a code change, do a hard refresh or add a cache-busting query string when testing.
- The main reader re-fetches while idle every **2 minutes**; the studio re-fetches after a full story pass when auto-advance is on.
- A snapshot commit triggers a Pages rebuild. The build plus CDN propagation is usually under a few minutes, but it is not instant.

If a deploy looks stale:

1. Confirm the snapshot commit exists on `main`.
2. Confirm the latest Pages deployment succeeded in **Settings → Pages** (or the Actions run linked there).
3. Hard-refresh the page.
4. Check `generatedAt` in the JSON:

   ```bash
   curl -s "$BASE/data/news-ta.json" \
     | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["generatedAt"], d["articleCount"], d["okSourceCount"], "/", d["sourceCount"])'
   ```

---

## 8. Launch checklist

### Static hosting

- [ ] Repository is public (or the account supports private Pages).
- [ ] Pages source is **Deploy from a branch**, branch `main`, folder **/ (root)**.
- [ ] `.nojekyll` exists at the repository root.
- [ ] `index.html` and `studio.html` return `200`.
- [ ] `assets/app.js`, `assets/studio.js`, `assets/model.glb`, and `assets/on_news_bgm.flac` return `200`.
- [ ] `data/news-<lang>.json` exists for all eight languages.
- [ ] The BGM response is an audio MIME type, not `application/octet-stream`.
- [ ] The site works at the project URL (`/<repo>/`), not just at a domain root.

### Content and channels

- [ ] All eight channels load: `ta`, `en`, `hi`, `te`, `ml`, `kn`, `bn`, `mr`.
- [ ] The main page shows a lead story, cards, source filters, and the studio link.
- [ ] A first-time visitor resolves a channel by region; `?geo=0` falls back to browser language, then English.
- [ ] The studio opens on English with no `?lang=` and switches with `?lang=ta` (or another channel).
- [ ] The studio loads headlines and **Go live** starts the broadcast.
- [ ] Background music starts with the broadcast and pauses with Play/Pause.
- [ ] `?music=0`, `?musicVolume=0.25`, and `?speechVolume=0.8` behave as documented.
- [ ] The operator panel opens on click or `C` and fits at 1600×900 and 390×844.
- [ ] No console errors on load.

### Automation

- [ ] **Settings → Actions → General → Workflow permissions** is **Read and write**.
- [ ] **Refresh news snapshots** has run successfully at least once.
- [ ] A `chore: refresh news snapshots [skip ci]` commit exists.
- [ ] The latest `generatedAt` is recent.
- [ ] The scheduled workflow is enabled and has not been disabled for inactivity.

### Domain and security

- [ ] Custom domain DNS resolves (if used).
- [ ] **Enforce HTTPS** is on.
- [ ] `CNAME` was not deleted (if used).
- [ ] Custom-domain static mode is handled with `?static=1` or `data-mode="static"`.
- [ ] No secrets, API keys, or private data are committed.

---

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Site shows GitHub's 404 page | Pages not enabled, wrong branch/folder, or deployment failed | Settings → Pages; confirm `main` / root; check the deployment log |
| Assets 404 but HTML loads | Wrong repository path, case mismatch, or Jekyll processing | Confirm filenames match exactly; keep `.nojekyll`; check the browser Network tab |
| Blank page | JavaScript error or blocked module | Open the console; check that `.js` is served as JavaScript; check the CDN if the anchor fails |
| “Latest snapshot” but old headlines | Workflow has not run or Pages has not rebuilt | Run the workflow manually; check the commit and Pages deployment |
| Snapshot JSON 404 | `data/` not committed, wrong branch, or workflow failure | Run **Refresh news snapshots**; confirm `data/news-*.json` on `main` |
| Workflow fails at `git push` | Workflow permissions or branch protection | Set **Read and write**; allow the bot to push to `main` |
| Workflow runs but commits nothing | All sources failed for every language | Check the Actions log; the previous snapshot remains live |
| Scheduled workflow stopped | Disabled after 60 days of inactivity, or schedule delayed | Re-enable it in Actions; run manually; check the default branch |
| Studio has no music | Autoplay blocked, `music=0`, volume at 0, or muted tab | Click **Go live** once; check the music toggle and slider; check the tab/device volume |
| Music plays but speech is silent | No OS voice for the language, or Linux Chromium lacks speech-dispatcher | Install a system voice; use Firefox; launch Chromium with `--enable-speech-dispatcher` (see `start-browser.sh`); try the offline voice beta |
| Studio says “3D anchor unavailable” | jsDelivr blocked or WebGL unavailable | The audio-only broadcast still works; allow `cdn.jsdelivr.net` or self-host Three.js |
| Publisher images are blank | Publisher blocks hotlinking or the image is gone | The monogram fallback is expected; no deployment fix |
| Custom domain 404s | DNS not propagated, `CNAME` missing, or HTTPS not ready | Recheck DNS; keep `CNAME`; wait for the certificate |
| Custom domain logs a 404 for `/api/news` | Static host has no API | Expected; use `?static=1` or `data-mode="static"` |
| BGM does not play only in Safari/iOS | Device volume is the only volume control; autoplay policy is stricter | Start with a tap; use device volume; test on the target browser |
| `429` responses | GitHub Pages rate limiting | Reduce request volume or put a CDN in front |

---

## 10. Rollback and recovery

Because the site is the repository:

- **Bad code deploy:** revert the offending commit and push. Pages republishes the previous content.
- **Bad snapshot:** the previous `data/news-<lang>.json` is still in Git history; revert the snapshot commit or restore the file.
- **Workflow broke snapshots:** disable the workflow, restore the last good JSON files, and fix the feed or parser before re-enabling.
- **Custom domain mistake:** remove or correct the domain in **Settings → Pages**, then fix DNS.

Keep a known-good commit tagged or noted before changing feeds, the snapshot script, or the studio audio.

---

## 11. Alternative static hosts

ON also works on Cloudflare Pages, Netlify, Vercel, or any static file server:

- Publish directory: repository root.
- Build command: none.
- Output directory: `/`.
- Keep `.nojekyll` (harmless elsewhere).
- Ensure `.flac` is served as an audio type if the host's MIME table is incomplete.
- The `?static=1` fallback works everywhere; `*.pages.dev` is detected automatically.
- The GitHub Actions snapshot workflow can keep committing to the repository, or you can run `python3 tools/build_snapshot.py` on another scheduler and publish the result.

---

## 12. Useful commands

```bash
# Local live mode (RSS proxy + static files)
python3 server.py
# http://127.0.0.1:8080/

# Local static mode (no API)
python3 -m http.server 8081
# http://127.0.0.1:8081/?static=1

# Regenerate snapshots manually
python3 tools/build_snapshot.py

# Regenerate offline fallbacks (requires the live server on :8080)
python3 tools/refresh_fallback.py

# Syntax-check the shell tools
bash -n tools/stream.sh start.sh start-browser.sh

# Inspect the published response headers
curl -sI https://<user>.github.io/<repo>/assets/on_news_bgm.flac
```

---

## 13. Security and hosting notes

- GitHub Pages serves **public files**, including `server.py`, `feeds.json`, and the `tools/` scripts. Never commit API keys, stream keys, `.env` files, or private data. The studio's YouTube key belongs in `tools/stream.sh`'s environment or a local secret store, never in the repository.
- GitHub Pages does **not** let you set custom response headers, so the CSP and security headers in `server.py` do not apply in production. If you need a CSP, HSTS, or `X-Frame-Options`, put Cloudflare or another proxy in front.
- There is no server-side code on Pages. The `/api/news` path is expected to 404; the front end falls back to snapshots.
- On a first visit with no saved language, the main page makes one HTTPS request to `ipwho.is` to map the visitor's region to a channel. The visitor's IP is necessarily visible to that service, as with any external request. Add `?geo=0` to opt out; a saved manual choice skips the lookup entirely.
- If you put a proxy or CSP in front of Pages, allow `https://ipwho.is` in `connect-src` or the lookup silently falls back to the browser language.
- The RSS feeds are fetched by GitHub Actions runners, not by visitors. Preview images are loaded from publisher CDNs with `referrerpolicy="no-referrer"`.
- `studio.html` is marked `noindex`; the main page is indexable. Add `robots.txt` or a sitemap if you want more control.
- HTTPS is provided by GitHub Pages. Enable **Enforce HTTPS** after the certificate is issued.

---

## 14. Maintenance

- **Weekly:** check the Actions tab for repeated feed failures and the site for missing channels.
- **Monthly:** review source health, update `feeds.json` if a publisher changes its feed URL, and confirm the snapshot commit cadence.
- **Quarterly:** regenerate `data/fallback-*.json` with `python3 tools/refresh_fallback.py` so the offline copy is not ancient.
- **After a code change:** run the local static and live smoke tests, then check the Pages deployment and browser console.
- **Repository size:** review after a year. If history growth matters, reduce the cron frequency or move snapshots to a separate publishing branch/workflow.

---

## 15. Current verification status (2026-12-07)

The build in this repository was verified with Python's static server and Firefox:

- All eight languages render on the main page and in the studio.
- A first visit resolves the channel by region: Tamil Nadu/Puducherry → Tamil, Telangana/Andhra Pradesh → Telugu, Karnataka → Kannada, Kerala/Lakshadweep → Malayalam, West Bengal/Tripura/Andaman and Nicobar → Bengali, Maharashtra → Marathi, the Hindi belt → Hindi, Sri Lanka → Tamil, Bangladesh → Bengali. Unsupported regions fall back to browser language, then English.
- `?lang=`, `?geo=0`, the 24-hour geo cache, failed/timeout lookups, and the saved-choice override were verified with a mocked `ipwho.is` response.
- The studio defaults to English when no `?lang=` is present.
- Static snapshots load from `data/`; the fallback path works when a snapshot is missing.
- A simulated GitHub Pages subpath (`/on/`) loads every asset with relative URLs.
- A simulated custom domain with no API (`/api/news` → 404) falls back to snapshots and renders.
- The studio BGM starts/pauses with the broadcast, the music toggle and `M` work, and speech/music volumes apply independently.
- URL parameters (`music`, `musicVolume`, `speechVolume`, `lang`, `shot`, `static`, `autoplay`, `controls`) survive a reload.
- No horizontal overflow at 1600×900 or 390×844; the operator panel fits both.
- Live mode (`server.py`) serves `/api/news` and `/api/health` for all eight languages.

The workspace has no Git binary, so the changes are not committed here. Commit and push from a machine with Git to publish.
