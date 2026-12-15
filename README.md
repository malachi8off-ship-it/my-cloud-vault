# CloudVault

**Unlimited, uncompressed personal photo, video, and file cloud — powered by Telegram Bot API, Cloudflare Pages, Cloudflare D1, React PWA, and native Capacitor Android.**

CloudVault gives you a private Google Photos + Google Drive alternative with **zero storage fees**. Every file is automatically sliced into 19 MB chunks and stored as uncompressed documents in a private Telegram channel, while metadata, folder hierarchies, albums, and search indexes live in **Cloudflare D1 SQLite** behind **Cloudflare Pages Functions**.

---

## Core Features

- **Native Android Background Auto-Sync (`WorkManager`)**
  - Continuously scans device `MediaStore` folders (`DCIM/Camera`, `Pictures/Screenshots`, WhatsApp, etc.) with Wi-Fi Only and Charging Only constraints.
  - Silent ongoing Android progress notification (`cloudvault_transfers`) with a **Pause** action button, plus Pause / Resume / Stop controls in the app.
  - Local `MediaStore` thumbnail & device-folder backfill tool to repair missing previews and tag existing uploads with their original phone folders.
- **Google Drive–Style "Files" Explorer**
  - Nested folders (`My Drive > Folder > Subfolder`), List/Grid views, search, and sorting by Name, Date Modified, or Size.
  - **Bulk Hard-Drive Directory Upload:** Select entire multi-GB PC/external hard drive folders (`webkitdirectory`), pre-resolve the nested folder tree in one batch, skip already-uploaded `(folder_id, file_name, file_size)` files to resume cleanly after interruptions, slice lazily with `file.slice()`, and respect Telegram HTTP `429` `retry_after` rate limits.
  - Instant metadata-only **Make a Copy**, **Rename**, **Move to Folder**, recursive **Move to Trash**, and **Expiring Public Share Links** for both individual files and entire folders.
- **Instant HTTP `206` Byte-Range Video Streaming & Universal Previews**
  - Scrubbable HTML5 `<video>` playback across multi-chunk videos directly in the lightbox—no full-file download required before watching.
  - Inline previews for images, PDFs (`<iframe>`), and text/JSON/Markdown/CSV/code files, plus file-type badges (`PDF`, `ZIP`, `DOC`, `APK`, `XLS`) for binary archives.
- **Family Profiles, Phone-Switch Restore & 30-Day Trash Bin**
  - Netflix-style **"Who's Uploading?"** family profile switcher tagging every upload, album, and filter.
  - **Selective Phone-Switch Restore Wizard:** Query the full D1 vault by uploader, album, media type, date range, or manual multi-select checkboxes and restore in memory-safe batches.
  - **30-Day Soft-Delete Trash Bin:** Deleted gallery items, Drive files, and folders move to Trash with instant **Undo** toasts, per-item/bulk **Restore**, **Empty Trash**, and automatic 30-day expiry cleanup.
  - **Automated 7-Day Disaster Recovery:** Periodically exports a full D1 JSON snapshot (`#DB_BACKUP_YYYY_MM_DD`) straight to your private Telegram channel, with one-click JSON export/import in Settings.

---

## Architecture Overview

```text
┌──────────────────────────────┐       HTTPS (Cookie / Bearer Token)       ┌──────────────────────────────────┐
│  React 18 + Tailwind PWA     │ ────────────────────────────────────────▶ │  Cloudflare Pages Functions      │
│  & Capacitor 7 Android App   │                                           │  (Auth, Range Stream, Drive API) │
│  (WorkManager + 19MB Chunks) │ ◀──────────────────────────────────────── │                                  │
└──────────────────────────────┘       HTTP 206 Streams & JSON             └────────────────┬─────────────────┘
                                                                                            │
                                                        ┌───────────────────────────────────┴───────────────────────────────────┐
                                                        ▼                                                                       ▼
                                       ┌─────────────────────────────────┐                                     ┌─────────────────────────────────┐
                                       │  Cloudflare D1 (SQLite)         │                                     │  Telegram Bot API               │
                                       │  - media, media_chunks, albums  │                                     │  - Private Channel Storage      │
                                       │  - drive_folders, shares, trash │                                     │  - Uncompressed 19 MB Chunks    │
                                       └─────────────────────────────────┘                                     └─────────────────────────────────┘
```

---

## 5-Step Self-Hosting Guide

### Prerequisites
- [Node.js](https://nodejs.org/) v20 or v22+
- A [Cloudflare](https://dash.cloudflare.com/) account (free tier)
- A [Telegram](https://telegram.org/) account

### Step 1: Create a Telegram Bot & Private Channel
1. Message [@BotFather](https://t.me/BotFather) on Telegram, run `/newbot`, and copy your **Bot Token** (`TELEGRAM_BOT_TOKEN`).
2. Create a new **Private Channel** in Telegram (e.g., `CloudVault Storage`).
3. Add your bot as an **Administrator** of the channel with permission to **Post Messages** and **Delete Messages**.
4. Forward any message from the channel to [@userinfobot](https://t.me/userinfobot) or [@JsonDumpBot](https://t.me/JsonDumpBot) to get your **Channel Chat ID** (a negative number starting with `-100`, e.g., `-1001234567890`).

### Step 2: Fork/Clone & Create Your Cloudflare D1 Database
```bash
git clone https://github.com/your-username/my-cloud-vault.git
cd my-cloud-vault
npm install

# Authenticate Wrangler with Cloudflare
npx wrangler login

# Create the D1 database and copy the returned database_id into wrangler.toml
npx wrangler d1 create my-cloud-vault-db

# Apply the database schema to production D1
npx wrangler d1 execute my-cloud-vault-db --remote --file=schema.sql
```

### Step 3: Deploy to Cloudflare Pages & Set Secrets
1. Build and deploy the web app to Cloudflare Pages (or connect your forked GitHub repository in the Cloudflare Pages dashboard with build command `npm run build` and output directory `dist`):
   ```bash
   npm run build
   npx wrangler pages deploy dist
   ```
2. In the **Cloudflare Dashboard -> Pages -> Your Project -> Settings**:
   - **Functions -> D1 database bindings:** Bind `DB` to `my-cloud-vault-db`.
   - **Environment variables (Production & Preview):** Set the following **encrypted secrets**:
     - `TELEGRAM_BOT_TOKEN`: Your bot token from Step 1
     - `TELEGRAM_CHAT_ID`: Your `-100...` private channel ID
     - `APP_PASSWORD`: Your shared vault password

### Step 4: Build the Android APK (Locally or via GitHub Actions)
- **Option A — Local Build:**
  ```bash
  # Point the native APK to your deployed Cloudflare Pages URL
  VITE_API_BASE_URL=https://your-app.pages.dev npm run build
  npx cap sync android
  cd android
  ./gradlew assembleDebug
  ```
  Your installable APK will be generated at `android/app/build/outputs/apk/debug/app-debug.apk`.
- **Option B — GitHub Actions:**
  Push to `main` or push a version tag (e.g., `git tag v1.0.0 && git push origin v1.0.0`) to automatically build the APK and attach `CloudVault-Android-debug.apk` to your GitHub **Releases** page. *(Tip: Set `VITE_API_BASE_URL` in your `.env.production` or workflow env before building.)*

### Step 5: Initial Backup & Restore Workflow
1. Open your deployed CloudVault URL, sign in with `APP_PASSWORD`, and choose your family profile.
2. Open **Settings & Sync -> Disaster Recovery Backups** to verify your first JSON snapshot exports cleanly to your Telegram channel (CloudVault also runs an automatic 7-day snapshot on new uploads).
3. On Android, grant the first-launch media & notification permissions, toggle **Auto-Sync**, and select your watched device folders.

---

## Screenshots

| Gallery Timeline | Drive Files Explorer | Video Streaming Lightbox | Android Transfers & Background Sync |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/Gallery_timeline.jpg" width="220" alt="Gallery Timeline" /> | <img src="docs/screenshots/drive_files_explorer.jpg" width="220" alt="Drive Files Explorer" /> | <img src="docs/screenshots/vid_streaming_lightox.jpg" width="220" alt="Video Streaming Lightbox" /> | <img src="docs/screenshots/android_transfers_and_background_sync.jpg" width="220" alt="Android Transfers & Background Sync" /> |

---

## License

This project is licensed under the [MIT License](LICENSE).
