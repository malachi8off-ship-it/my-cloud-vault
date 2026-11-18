# CloudVault 🛡️☁️

**CloudVault** is a modern, high-performance, dark-mode-first personal camera-roll backup and gallery system. It runs simultaneously as:
1. **A live Progressive Web App (PWA)** hosted 100% for free on **Cloudflare Pages + Cloudflare Pages Functions + Cloudflare D1 (SQLite)**, accessible from any desktop or mobile browser.
2. **A sideloadable Capacitor Android APK** built from the exact same React/Vite frontend that points to the live Cloudflare Pages API URL and runs true automatic background camera-roll sync via **Android WorkManager**.

All media is stored **100% uncompressed and unlimited** using a standard Telegram Bot connected to a private multi-admin Telegram channel.

---

## 🌟 Key Features

- **Google Photos-like UI**: Dark-mode-first gallery with Month & Year timeline grouping, date range filters, filename search, and grid scaling.
- **Dual Authentication**:
  - Web Browsers: Signed 30-day HTTP-only, Secure session cookies.
  - Capacitor Android APK: Signed Bearer token stored in `@capacitor/preferences` sent in `Authorization: Bearer <token>` to bypass WebView 3rd-party cookie restrictions.
  - Zero Telegram credentials exposed to client.
- **Parallel Resumable Upload Engine**:
  - Files > 19 MB automatically sliced into `19 * 1024 * 1024` byte chunks using `file.slice()`.
  - Configurable worker pool (1 to 4 parallel workers, default: 3) with ~1.5s staggered start.
  - Automatic HTTP `429 Too Many Requests` (`retry_after`) exponential backoff avoiding Telegram rate limits.
  - Chunk metadata cached in **IndexedDB** keyed by fingerprint (`name_size_lastModified`) for pause, resume, and offline recovery.
- **Zero-RAM Disk Streaming & IDB Fallback Downloads**:
  - Direct disk streaming via `window.showSaveFilePicker` (`FileSystemWritableFileStream`) so 5 GB+ files consume minimal RAM.
  - IndexedDB chunk caching fallback for mobile WebViews / Safari.
- **Android WorkManager Background Auto-Sync**:
  - Scans `DCIM/Camera`, `Pictures/Screenshots`, and custom folders.
  - Wi-Fi Only and Charging Only constraints.
  - Deduplication before upload (`POST /api/media/check-duplicate`).
  - Foreground notification during active uploads.
- **Automated & One-Click Disaster Recovery**:
  - One-click JSON backup export and restore.
  - Automatic 7-day snapshot `#DB_BACKUP_YYYY_MM_DD` sent as a `.json` document directly into the Telegram channel.
- **Expiring Public Share Links**:
  - Generate unlisted links expiring in 1 Hour, 24 Hours, 7 Days, 30 Days, or Never.
  - Dedicated public viewer (`/s/[token]`) with views counter and revocation management.

---

## 🚀 Quick Start & Deployment Guide

### Prerequisites
- [Node.js](https://nodejs.org/) v18+ or v20+ / v22+
- A Cloudflare account ([free tier](https://dash.cloudflare.com/))
- A Telegram Account ([Telegram](https://telegram.org/))

---

### Step 1: Telegram Bot & Channel Setup

1. Open Telegram and message [@BotFather](https://t.me/BotFather):
   - Send `/newbot` and follow the prompts to create your bot.
   - Copy the provided **HTTP API Token** (e.g. `7891234567:AAFn_your_bot_token_here`).
2. Create a new **Private Channel** in Telegram (e.g., `My Vault Storage`).
3. Add your bot as an **Administrator** to this channel with permissions to **Post Messages** and **Delete Messages**.
4. Retrieve your **Channel Chat ID**:
   - Forward any message from the channel to [@userinfobot](https://t.me/userinfobot) or [@JsonDumpBot](https://t.me/JsonDumpBot).
   - The channel ID will be a negative number starting with `-100` (e.g. `-1002345678901`).

---

### Step 2: Cloudflare D1 Database Setup

1. Login to Cloudflare Wrangler CLI:
   ```bash
   npx wrangler login
   ```

2. Create the D1 Database:
   ```bash
   npx wrangler d1 create my_cloud_vault_db
   ```
   *Copy the `database_id` output from this command.*

3. Update `wrangler.toml` with your `database_id`:
   ```toml
   name = "my-cloud-vault"
   compatibility_date = "2024-11-01"
   pages_build_output_dir = "dist"

   [[d1_databases]]
   binding = "DB"
   database_name = "my_cloud_vault_db"
   database_id = "PASTE_YOUR_DATABASE_ID_HERE"
   ```

4. Apply the SQLite database schema migration:
   ```bash
   # Apply locally for testing
   npx wrangler d1 execute my_cloud_vault_db --local --file=./schema.sql

   # Apply to production Cloudflare D1
   npx wrangler d1 execute my_cloud_vault_db --remote --file=./schema.sql
   ```

---

### Step 3: Deploy to Cloudflare Pages

1. Build the production web bundle:
   ```bash
   npm run build
   ```

2. Deploy the project to Cloudflare Pages:
   ```bash
   npx wrangler pages deploy dist --project-name=my-cloud-vault
   ```

3. Set your production environment secrets on Cloudflare Pages:
   ```bash
   # 1. Your private master PIN or password for unlocking the gallery
   npx wrangler pages secret put APP_PASSWORD --project-name=my-cloud-vault

   # 2. Your Telegram Bot Token from @BotFather
   npx wrangler pages secret put TELEGRAM_BOT_TOKEN --project-name=my-cloud-vault

   # 3. Your private Telegram Channel ID (e.g. -100...)
   npx wrangler pages secret put TELEGRAM_CHAT_ID --project-name=my-cloud-vault
   ```

4. Bind your D1 database to Cloudflare Pages in the Cloudflare Dashboard:
   - Go to **Workers & Pages** -> Select **my-cloud-vault** -> **Settings** -> **Functions**.
   - Under **D1 database bindings**, click **Add binding**:
     - Variable name: `DB`
     - D1 database: `my_cloud_vault_db`
   - Save and redeploy.

Your live PWA is now accessible at `https://my-cloud-vault.pages.dev`!

---

### Step 4: Compiling the Sideloadable Android APK

The Capacitor Android APK is built directly from the exact same codebase and communicates with your deployed Cloudflare Pages backend.

1. Create a `.env.production` file (or set environment variable) with your deployed Cloudflare Pages URL:
   ```env
   VITE_API_BASE_URL=https://my-cloud-vault.pages.dev
   ```

2. Build the web app with the API URL:
   ```bash
   npm run build
   ```

3. Sync the assets into the Android native wrapper:
   ```bash
   npx cap sync android
   ```

4. Compile the installable Android `.apk`:
   - **Using Gradle CLI (Linux/macOS)**:
     ```bash
     cd android
     ./gradlew assembleDebug
     ```
   - **Using Gradle CLI (Windows PowerShell)**:
     ```powershell
     cd android
     .\gradlew.bat assembleDebug
     ```
   - **Using Android Studio**:
     ```bash
     npx cap open android
     ```
     Click **Build** -> **Build Bundle(s) / APK(s)** -> **Build APK(s)**.

5. Sideload the APK onto your Android device:
   - The compiled debug APK will be located at:
     ```
     android/app/build/outputs/apk/debug/app-debug.apk
     ```
   - Transfer to your phone via USB or adb:
     ```bash
     adb install android/app/build/outputs/apk/debug/app-debug.apk
     ```

---

## 📱 Using Android Background Auto-Sync

1. Open CloudVault on your Android device and log in with your master PIN.
2. Navigate to **Settings & Synchronization**.
3. Under **Android WorkManager Background Auto-Sync**:
   - Toggle **Enable Background Auto-Sync** to **ON**.
   - Select your desired constraints:
     - **Wi-Fi Only** (default: ON) - prevents mobile data usage.
     - **Only While Charging** - runs sync when plugged in overnight.
   - Choose your watched folders (`DCIM/Camera`, `Pictures/Screenshots`, etc.).
   - Choose your target Album (e.g. `Camera Roll`).
4. Android WorkManager will now periodically inspect your camera roll in the background, skip files that are already backed up, and upload new media in 19 MB chunks to Telegram!

---

## 🗄️ Database Architecture (`schema.sql`)

```sql
albums (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    cover_thumbnail TEXT,
    created_at INTEGER NOT NULL
)

media (
    id TEXT PRIMARY KEY,
    album_id TEXT REFERENCES albums(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    taken_at INTEGER NOT NULL,
    uploaded_at INTEGER NOT NULL,
    is_chunked INTEGER DEFAULT 0,
    total_chunks INTEGER DEFAULT 1,
    thumbnail_base64 TEXT
)

media_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id TEXT REFERENCES media(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    telegram_file_id TEXT NOT NULL,
    telegram_message_id INTEGER NOT NULL,
    chunk_size INTEGER NOT NULL
)

share_links (
    token TEXT PRIMARY KEY,
    media_id TEXT REFERENCES media(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    views_count INTEGER DEFAULT 0
)

app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
)
```

---

## 🛡️ Disaster Recovery & Telegram Backup

- **One-Click Export**: Download a full JSON snapshot of your entire database index from **Settings** -> **Disaster-Recovery**.
- **One-Click Restore**: Upload an exported `.json` file to rebuild or restore your D1 database.
- **Automated Telegram Snapshots**:
  - The backend automatically checks on batch uploads; if more than 7 days have passed since the last snapshot, it generates `#DB_BACKUP_YYYY_MM_DD.json` and posts it directly to your Telegram channel.
  - You can also trigger an immediate snapshot anytime by clicking **Send to Channel** in Settings.

---

## 📄 License

MIT License. Built for personal, private, and unlimited media backup.
