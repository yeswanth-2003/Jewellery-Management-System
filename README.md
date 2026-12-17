# Yeswanth Jewellery Works — Jewellery Management System

**A production local-first retail ledger, order/repair tracker, and Android app built through direct field discovery at a family jewellery store.**

[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](#codebase-structure)
[![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](#2-dependencies-packagejson)
[![MongoDB Atlas](https://img.shields.io/badge/MongoDB-Atlas%20Sync-47A248?style=flat-square&logo=mongodb&logoColor=white)](#3-where-to-get-your-mongodb-url-mongodb_uri--database-name)
[![Capacitor Android](https://img.shields.io/badge/Android-Capacitor%209%20%2B%20Node.js-3DDC84?style=flat-square&logo=android&logoColor=white)](#testing--android-apk-build)
[![Unit Tests](https://img.shields.io/badge/Tests-21%2F21%20Passing-15803D?style=flat-square)](#testing--android-apk-build)

> **Built as a Forward Deployed Engineer (FDE) case study:** Embedded directly with the store operator (my brother) over several weeks to translate real jewellery-counter operations into an offline-resilient, multi-device system—directed end-to-end with AI from discovery and architecture to security auditing and Android APK shipping.

---

## Why This Project Exists (FDE Case Study)

I built this system by sitting with my brother—who runs our family jewellery store—for a few weeks to understand how the business actually works behind the counter. Generic accounting apps fail in traditional Indian jewellery shops because real operations have strict domain constraints:

- **Gold and silver never mix:** Balances must stay strictly separated by metal and purity (`24K 999`, `22K 916`, `18K 750`, `Fine 999`, `Sterling 925`, etc.), with fine-weight math and manual reference rates used for valuation—never altering historical ledger numbers.
- **Shop-floor workflows:** Worker wastage on metal returns, order advances automatically mirrored into Cash, post-completion repair charge adjustments, subsidised closing discounts rolled up monthly to keep the database lean, and **instant counter speed** even when mobile internet drops.
- **Forward Deployed Engineering in practice:** Treated our store as a live customer deployment—shadowing workflows, gathering direct operator feedback, iterating rapidly by directing AI, and resolving real production issues (offline sync conflicts, R8 JNI stripping, and Android `mongodb+srv://` DNS failures).

### Hard Engineering Problems Solved

| Real-World Problem | Root Cause | Solution Shipped |
|---|---|---|
| **Offline counter reliability + multi-phone sync** | Shop internet drops mid-bill; multiple family phones share one ledger | Local-first **Dexie (IndexedDB)** writes (`<1s` UI) + batched push (`50` items / `1.5 MB` cap) + pull merge that preserves any local `syncStatus === 'pending'` edits |
| **Running Node.js + MongoDB directly inside an APK** | Capacitor only packages web UI; `mongodb+srv://` fails on Android because `/etc/resolv.conf` is absent | Embedded `server.ts` inside the APK via `@capawesome/capacitor-nodejs` on `127.0.0.1:38742`, plus DNS-over-HTTPS SRV/TXT resolution (`resolveMongoUriForRuntime`) |
| **Concurrent store-rate resets & pull truncation** | `owner-setup` omitted `storeId`, causing `/api/sync/push` to upsert a second store doc; `/api/sync/pull` had `1000`/`2000` caps | Normalized `stores` lookups/upserts to `{ id: 'primary-store' }`, removed pull limits, and captured `serverTime` before query execution |
| **Release APK startup crash & opaque setup state** | R8 stripped `Nodejs.onMessageReceived` (called via JNI), and `LoginScreen` hid connection errors | Fixed R8 config, added `uncaughtException`/`unhandledRejection` guards, removed listener thread race, and added a live server/MongoDB status banner with **Retry** |

---

## System Architecture

```mermaid
flowchart LR
    UI["React 19 + Tailwind UI<br/>(Web PWA / Android WebView)"] <--> IDB["Dexie IndexedDB<br/>(Local-First Store + Pending Queue)"]
    UI <-->|"HTTPS / HTTP 127.0.0.1:38742<br/>HS256 JWT in JS Memory"| API["Express REST API (server.ts)<br/>PC Node.js or Embedded Android Nodejs"]
    API <-->|"DoH SRV Resolution (Android)<br/>TLS + RBAC + Sanitization"| DB[("MongoDB Atlas<br/>Shared Family Ledger")]
```

---

## Local Setup, Dependencies & Using the Website

### 1. Prerequisites
- **Node.js** `v20.19+` (tested on Node 26) and **npm**
- **Git** (to clone the repository)
- **MongoDB Atlas** account (free M0 cluster is enough) for cloud persistence and multi-device sync
- *(Only needed for building the Android APK)* **Java 21+**, **Android Studio / Android SDK** (with NDK & CMake)

### 2. Dependencies (`package.json`)
All JavaScript/TypeScript dependencies are installed automatically with `npm install`:
- **Frontend & Local-First Storage:** `react` (`^19.0.1`), `react-dom`, `dexie` (`^4.4.7` IndexedDB wrapper), `lucide-react`, `motion`, `tailwindcss` (`^4.3.3`) + `@tailwindcss/vite`, `vite` (`^7.3.8`), `vite-plugin-pwa`
- **Backend & Security:** `express` (`^4.21.2`), `mongodb` (`^7.10.0`), `bcryptjs` (`^3.0.3`), `jsonwebtoken` (`^9.0.3`), `dotenv` (`^17.2.3`)
- **Mobile & Build Tooling:** `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` (`^9.1.1`), `@capawesome/capacitor-nodejs` (`^0.3.1`), `esbuild`, `tsx`, `typescript`

### 3. Where to Get Your MongoDB URL (`MONGODB_URI`) & Database Name
1. Sign in to [MongoDB Atlas](https://www.mongodb.com/atlas) and create a cluster (the free **M0** tier works well).
2. Go to **Security → Database Access → Add New Database User**:
   - Create a username and strong password (use **Password** authentication).
   - If your password contains special characters (`@`, `#`, `$`, `%`, `/`, `:`), URL-encode them in the URI (for example, `@` → `%40`).
   - Grant read/write access to your store database (or `readWriteAnyDatabase`).
3. Go to **Security → Network Access → Add IP Address**:
   - Add your PC's current IP for local use, or allow `0.0.0.0/0` so phones on changing mobile data/Wi-Fi networks can sync.
4. Go to **Database → Connect → Drivers**, copy the `mongodb+srv://...` connection string, and replace `<username>` and `<password>` with your database user's credentials:
   ```text
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```
5. Choose any database name for `MONGODB_DB_NAME` (defaults to `yeswanth_jewellery`). MongoDB Atlas creates the database and collections (`stores`, `users`, `parties`, `ledger_entries`, `orders`, `repairs`, `stock_items`, `audit_log`, `monthly_subsidies`) automatically on first use.

### 4. Environment Variables (`.env`)
Copy `.env.example` to `.env` in the project root:
- **macOS / Linux:** `cp .env.example .env`
- **Windows PowerShell:** `Copy-Item .env.example .env`

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `MONGODB_URI` | Yes (for cloud sync) | *(empty)* | Your MongoDB Atlas `mongodb+srv://...` connection string. If left empty on PC, owner login stays in server RAM only and resets on restart |
| `MONGODB_DB_NAME` | No | `yeswanth_jewellery` | Name of the MongoDB database storing your shop data |
| `JWT_SECRET` | Recommended | Random per restart | Long random secret (`32+` chars) used to sign 24-hour login tokens (keeps sessions valid across server restarts) |
| `PORT` | No | `3000` | Port used by the local Express + Vite web server |
| `VITE_API_BASE_URL` | No | *(empty)* | Optional external backend URL at build time; leave empty when running locally on PC or using the embedded Android server |
| `OWNER_EMAIL` / `OWNER_PASSWORD` | No | *(empty)* | Optional env override for owner login credentials instead of interactive setup |

### 5. Install & Use the Website Locally
1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Start the local server (development mode with live reload):**
   ```bash
   npm run dev
   ```
   *(To test a production web build locally instead: run `npm run build`, then `NODE_ENV=production npm start` on macOS/Linux or `$env:NODE_ENV="production"; npm start` in Windows PowerShell.)*
3. **Open the website in your browser:**
   Visit **`http://localhost:3000`**.
4. **First-time store setup & daily usage:**
   - Wait for the status box under **Initial Store Setup** to turn green (**`Server connected · MongoDB connected`**).
   - Click **Initial Store Setup** once to register the Store Owner's name, email, and password.
   - Open **Settings → Metal Rates & Purities** to enter your 24K/22K gold and silver rates.
   - Open **Settings → Co-owners & Permissions** to add family/staff accounts with per-module **Read** or **Write** permissions.
   - Every entry (Cash, Customers, Workers, Dealers, Orders, Repairs, Stock) saves instantly to local IndexedDB and syncs automatically to MongoDB Atlas when online. You can also install the site as a desktop/mobile **PWA** from your browser's install icon or **Settings → Appearance & App**.

---

## Focus on UI & UX

Designed specifically for real shop-counter use—fast under pressure, readable at a glance, and calm on mobile and desktop:

- **Brand & Visual System:** Warm obsidian and burnished-gold palette (`#0E0D0B` / `#FAF8F4` / `#875B15` / `#E8BC6E`) with **System / Light / Dark** theme support ([src/index.css](src/index.css)), custom filigree crest ([BrandMark.tsx](src/components/BrandMark.tsx)), and a skippable 5-second startup reveal ([OpeningVideo.tsx](src/components/OpeningVideo.tsx)).
- **Counter-Ready Ergonomics:** Responsive desktop sidebar (`256px`) and mobile bottom navigation with `44px–50px` touch targets, Indian rupee (`₹`) and gram/kg formatting, and searchable dropdowns ([SearchableSelect.tsx](src/components/SearchableSelect.tsx), [PartyPicker.tsx](src/components/PartyPicker.tsx)) that create customers, workers, or dealers inline without leaving the current entry.
- **Quiet Sync & Honest Diagnostics:** A subtle status pill indicates `Synced`, `Syncing`, `N not yet backed up`, or `Saved on device`, while [LoginScreen.tsx](src/components/LoginScreen.tsx) surfaces clear server + MongoDB health and a one-tap **Retry** button.

---

## Codebase Structure

```text
yeswanth-jewellery-works/
├── server.ts                       # Express REST API, auth endpoints, RBAC, and MongoDB Atlas sync
├── server/
│   ├── phone.ts                    # On-device Node.js entrypoint for Android (127.0.0.1:38742)
│   └── build-phone.mjs             # esbuild bundler packing server + .env DB config for Android assets
├── src/
│   ├── App.tsx                     # Root state, local-first mutation handlers, session & sync lifecycle
│   ├── types.ts                    # Core TypeScript domain, ledger, RBAC, and sync types
│   ├── index.css                   # Tailwind CSS v4 setup and light/dark jewellery palette
│   ├── db/
│   │   └── localDb.ts              # Dexie IndexedDB schema & automatic month-end subsidy rollup
│   ├── services/
│   │   └── syncService.ts          # Embedded backend startup, batched push sync, conflict-safe pull
│   ├── utils/
│   │   ├── auth.ts                 # PBKDF2 password hashing, 24h tokens, WebAuthn biometrics
│   │   ├── ledger.ts               # Fine-weight math, party balances, RBAC helpers, subsidy plans
│   │   ├── image.ts                # Reference photo validation, compression, safe data-URL checks
│   │   └── *.test.ts               # Unit tests (21 tests via node:test / tsx)
│   └── components/
│       ├── LoginScreen.tsx         # 1-day pass/fingerprint unlock, owner setup, owner & co-owner login
│       ├── HomeView.tsx            # Daily cash metrics, open orders/repairs, quick actions
│       ├── CashView.tsx            # Credit/debit ledger, order/repair links, subsidies
│       ├── PartiesView.tsx         # Customers, Workers, Dealers & Manufacturers ledgers
│       ├── OrdersView.tsx          # Custom jewellery orders, worker assignment, advances, photos
│       ├── RepairsView.tsx         # Repair intake, due dates, post-completion charge edits
│       ├── StockView.tsx           # Finished & raw gold/silver inventory by purity
│       ├── SettingsView.tsx        # Owner-only rates, co-owners, subsidies, audit log, sync & theme
│       ├── PartyPicker.tsx         # Party selector with inline party creation
│       ├── SearchableSelect.tsx    # Filterable dropdown control
│       ├── BrandMark.tsx           # Peacock crest logo component
│       ├── OpeningVideo.tsx        # 5-second branded launch video with mute/skip
│       └── PWAInstallButton.tsx    # Browser PWA install prompt
├── public/                         # Static icons, PWA assets, and opening video
├── android/                        # Capacitor 9 Android project (@capawesome/capacitor-nodejs)
│   ├── app/
│   │   ├── build.gradle            # Android build config & optional release keystore signing
│   │   ├── proguard-rules.pro      # Keep rules for Capacitor & Node.js JNI bridge
│   │   └── src/main/
│   │       ├── AndroidManifest.xml
│   │       └── res/xml/network_security_config.xml  # Allows WebView -> 127.0.0.1 loopback HTTP
│   └── keystore.properties.example # Template for release APK signing credentials
├── capacitor.config.ts             # Capacitor & Nodejs plugin configuration
├── vite.config.ts                  # Vite + React + Tailwind + PWA (disabled in Android builds)
├── package.json                    # Dev, lint, test, web build, and build:android scripts
└── .env.example                    # Environment variable template (MONGODB_URI, MONGODB_DB_NAME, JWT_SECRET)
```

---

## Authentication

No store screen or API data is accessible without signing in (`App.tsx` gates the register behind `LoginScreen.tsx` whenever no active in-memory session exists):

1. **One-Time Initial Store Setup (`/api/auth/owner-setup`):**
   - Enabled only when MongoDB is connected (`serverHealth.mongoConnected`), ensuring all family phones share a single canonical owner record (`id: 'primary-store'`).
   - Atomically stores the owner's email and a `bcryptjs` hash (cost 10) in MongoDB, and stores a salted **PBKDF2-SHA256** hash locally in IndexedDB for offline sign-in.
2. **Owner & Co-Owner Password Login:**
   - **Owner (`/api/auth/owner-login`):** Verifies email and password against MongoDB (`bcrypt.compare`) or an optional `OWNER_PASSWORD` env override, with offline PBKDF2 fallback against IndexedDB if the server is unreachable after initial setup.
   - **Co-Owner (`/api/auth/coowner-login`):** Verifies email/phone identifier and password against MongoDB `users` (`bcrypt.compare`, requiring `active: true`), and maintains a salted PBKDF2 local hash (`hashLocalPassword` / `verifyLocalPassword`) in IndexedDB for offline sign-in.
3. **1-Day (24-Hour) Device Pass & Fingerprint Unlock:**
   - Every successful password login generates a 256-bit random opaque `sessionToken` valid for `24 hours` (`SESSION_TTL_MS`). Its SHA-256 hash and `expiresAt` timestamp are saved in MongoDB and IndexedDB.
   - Within that 24-hour window, returning users can unlock the register via device biometrics (**WebAuthn** platform authenticator: Android fingerprint, Windows Hello, or Touch ID in `src/utils/auth.ts`) or active pass, validated against MongoDB (`/api/auth/session-unlock`) to re-issue a fresh short-lived **HS256 JWT** strictly in JS memory.
   - Expiration is enforced both on the server and client-side (via a 60-second interval and `visibilitychange` check). **Sign Out** immediately revokes the DB session token (`/api/auth/logout`).

---

## Authorization (Who Can Access What)

Authorization is enforced **on both the UI (`src/utils/ledger.ts`, `App.tsx`, `SettingsView.tsx`) and the backend (`server.ts`)**:

| Role / User | Website / App Access | Modules & Data Visible | Actions Permitted |
|---|---|---|---|
| **Unauthenticated Visitor** | Login screen only | None (no store data exposed) | Can only hit `/api/health` (exposes no secrets) or sign in / run first-time owner setup |
| **Store Owner** (`role: 'owner'`) | Full access | All 7 modules (`cash`, `customers`, `workers`, `dealers`, `orders`, `repairs`, `stock`), all `parties`, `audit_log`, `monthly_subsidies`, and `stores` settings | Read & Write across every module + Owner-only actions: edit **Metal Rates & Purities**, add/disable/configure **Co-owners**, view **Subsidised Amounts** & archive month-end subsidies, view **Activity Log**, and change owner password |
| **Co-owner** (`role: 'co-owner'`, `active: true`) | Authenticated register | Only modules where their `permissions[module]` is `'read'` or `'write'`; `parties` filtered by allowed types (`customer`, `worker`, `dealer`/`wholesale`); **never** sees `audit_log`, `monthly_subsidies`, or owner-only Settings panels | `'read'` = view only; `'write'` = create/update records in permitted modules (`canWriteCollection` enforced on `/api/sync/push`). Cannot modify `stores` settings or manage co-owners |
| **Disabled Co-owner** (`active: false`) | Blocked | None | Rejected at `/api/auth/coowner-login`, `/api/auth/session-unlock`, and `requireAuth` (`403` / `401`) |

---

## Security Architecture

- **Credential & Token Hygiene:**
  - Passwords on the server use `bcryptjs` (10 rounds); offline credentials on-device use Web Crypto **PBKDF2-SHA256** (`100,000` iterations, unique 16-byte random salt).
  - 24-hour device tokens are stored only as SHA-256 hashes in the database and compared using `crypto.timingSafeEqual`.
  - Bearer JWTs (`inMemoryToken` in `syncService.ts`) live **strictly in JS memory**—never written to `localStorage` or `sessionStorage`.
  - Sensitive fields (`ownerPasswordHash`, `activeSessionTokenHash`, `activeSessionExpiresAt`, `passwordHash`) are stripped from `/api/sync/pull` and `/api/coowners` projections and blocked from generic `/api/sync/push` overwrites.
- **NoSQL Injection & Payload Safety:**
  - `sanitizeDocument` recursively strips any key starting with `$`, `_id`, `__proto__`, `constructor`, or `prototype` up to depth 8.
  - Strict ID regexes (`^[a-zA-Z0-9_-]{2,128}$`), email validation, and image data-URL allowlists (`image/jpeg|jpg|png|webp|gif` base64 up to 2 MB; SVG and unsafe schemes blocked in `src/utils/image.ts`).
- **Append-Only Financial Integrity:**
  - Existing `ledger_entries` cannot be edited in amount or weight via `/api/sync/push`—they can only be marked `voided: true`, preserving complete history.
- **On-Device Android Server Isolation:**
  - On Android, `@capawesome/capacitor-nodejs` runs `server.ts` locally bound strictly to `127.0.0.1:38742` (`HOST=127.0.0.1`), with `network_security_config.xml` permitting cleartext HTTP only for loopback `127.0.0.1` / `localhost`.
  - `server.ts` resolves `mongodb+srv://` records over DNS-over-HTTPS when running on Android (where `/etc/resolv.conf` is absent) and batches sync uploads while preserving unsent (`syncStatus === 'pending'`) local edits during pull.
- **GitHub & Secret Hygiene:**
  - `.env`, `phone-config.json`, `*.jks`, `keystore.properties`, `local.properties`, and compiled `dist/` / `android/app/build/` outputs are excluded in [.gitignore](.gitignore).

---

## Testing & Android APK Build

### Type Check & Tests
```bash
npm run lint   # tsc --noEmit
npm test       # tsx --test src/utils/*.test.ts (21 unit tests)
```

### Build Android APK
1. Ensure `.env` has your `MONGODB_URI` (and `MONGODB_DB_NAME`).
2. *(Optional for signed release builds)* Copy `android/keystore.properties.example` to `android/keystore.properties` and supply your `.jks` keystore details.
3. Bundle web assets + phone Node server and sync Capacitor:
   ```bash
   npm run build:android
   ```
4. Build the release APK:
   ```bash
   cd android && ./gradlew assembleRelease
   ```
