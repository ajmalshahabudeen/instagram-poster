# Instagram Poster

A local dashboard for scheduling Instagram feed posts, Reels, and carousels from a computer or phone. Each connected account has its own queue and saved audio library.

## One-click launch

With Node.js installed and Kiri's first-run setup complete, double-click **run.bat** on **Windows**. On **macOS or Linux**, open **run.sh** with your terminal or run `./run.sh` from the repository.

The launcher connects to Kiri, builds missing application images, starts the services, exports the local HTTPS certificate, and opens the dashboard when its health check passes. It shows the computer and Wi-Fi addresses, along with the password and certificate file paths. On first use, trust the certificate on each device as described below.

After editing the application, run `.\run.bat --build` or `./run.sh --build` to rebuild the images. Use `--no-open` for unattended runs. Both launchers retry temporary startup failures with increasing delays and show service status if startup fails. Set `NO_COLOR=1` for plain terminal output.

### Manual startup

With Kiri running, the equivalent commands are:

```powershell
node scripts/setup.mjs
docker --context kiri compose up --build -d
docker --context kiri compose ps
docker --context kiri compose cp gateway:/data/caddy/pki/authorities/local/root.crt .poster/poster-root.crt
```

Setup prints the local HTTPS addresses and writes the generated dashboard password to `.poster/dashboard-password.txt`. Re-running setup preserves your credentials. To choose a specific Wi-Fi address, pass its IPv4 address to `node scripts/setup.mjs`. After an address change, recreate the gateway with `docker --context kiri compose up -d --force-recreate gateway`.

Open **https://localhost:38467** on the host or **https://YOUR-WIFI-IP:38467** on the same private network. Trust the exported public root certificate on each device. In Windows, import it into the current user's *Trusted Root Certification Authorities*. On iOS, install the certificate profile, then enable full trust in *Settings → General → About → Certificate Trust Settings*. On Android, use the system setting to install a CA certificate. Transfer only `poster-root.crt` to your phone. If Windows Firewall blocks phone access, allow inbound TCP 38467 on your Private network profile for the local subnet.

## Publish a batch

1. Sign in with the dashboard password. In **Accounts**, connect an Instagram account and enter any requested verification code. Instagram can require additional verification in its app. Return to **Accounts** to reconnect after completing it.
2. In **Audio**, search for a track and save it to the selected account. The composer also supports using a search result directly.
3. In **Compose**, add JPEG, PNG, WebP, MP4, M4V, or MOV files (up to 512 MB per file). Choose separate feed posts, separate Reels, or one ordered carousel of 2–10 files. Single-image Reels render as six-second videos. Feed videos keep embedded audio. A Reel, feed photo, or eligible carousel can use catalog music.
4. Choose **Post now** or enter a start time and interval in **Asia/Kolkata**. Review the destination, order, captions, scheduled times, and selected tracks. Random tracks are chosen during preview. Confirm the batch to queue it.
5. Open **Queue** for live progress and Instagram links. Select pending posts to edit their captions individually or reschedule or cancel them in bulk. After downtime, review missed items. For an unknown publishing outcome, check the Instagram profile before retrying.

## Storage and operation

The gateway publishes TCP port 38467. The Next.js service owns Prisma 7 and the SQLite database. FastAPI handles sessions, file uploads, music search, and WebSocket connections. Celery and Redis dispatch due posts. FFmpeg prepares video and image Reels. Instagram sessions are encrypted at rest; password and code prompts are transient.

Use `docker --context kiri compose stop` and `docker --context kiri compose start` to stop and resume. The database, uploads, Redis data, and certificate authority use named volumes. Back up the stopped project's volumes together with the ignored `.poster/secrets` directory. The encryption key is needed to read existing Instagram sessions.

## Verification

Run `bun run lint` and `bun run typecheck` after installing dependencies with `bun install --frozen-lockfile` and generating the client with `bunx prisma generate`. The web image also performs a production build. After building the images, run:

```powershell
./scripts/check.ps1
```

The check creates a uniquely named Compose project, runs FastAPI and Prisma against an isolated SQLite volume, simulates Instagram login and posting, and removes that test project's volumes. The browser smoke test (`python tests/test_browser.py`, with Playwright and Chrome installed) exercises phone and desktop layouts on the running dashboard using intercepted publishing requests.

For a live check, connect your chosen Instagram account, choose a single image you intend to publish, review its handle and caption, and press **Publish now**. Verify the resulting Instagram link in **Queue**.

[Kiri](https://runkiri.com/) · [instagrapi media guide](https://subzeroid.github.io/instagrapi/latest/usage-guide/media/) · [instagrapi track guide](https://subzeroid.github.io/instagrapi/latest/usage-guide/track/)
