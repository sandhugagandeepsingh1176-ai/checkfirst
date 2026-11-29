# CheckFirst: one-screenshot scam checker for India

[![CI](https://github.com/sandhugagandeepsingh1176-ai/checkfirst/actions/workflows/ci.yml/badge.svg)](https://github.com/sandhugagandeepsingh1176-ai/checkfirst/actions/workflows/ci.yml) [![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

> **India built five anti-scam databases. CheckFirst is the first app that checks all of them for you, from one screenshot.**

Share a screenshot, screen recording, chat, link, QR code, offer letter or app name. CheckFirst:

1. **reads it on the device** with Gemini Nano (Firebase AI Logic hybrid inference): the chat never leaves the phone;
2. **works out the scam type and extracts every identifier**: UPI IDs, phone numbers, bank accounts + IFSC, links, app names, agent licence numbers, fees, visa type, "officer" names;
3. **routes each identifier to the right official Indian check** (I4C Suspect Registry, SEBI Check, RBI DLA directory / Sachet, eMigrate) and to a **deterministic rule pack**;
4. shows a verdict: **Safe / Check more / Danger**, naming the rule broken and its official source;
5. offers **one-tap actions**: report on cybercrime.gov.in, call 1930, open the right official checker (ID copied to the clipboard), warn family on WhatsApp.

CheckFirst does **not** claim to detect all scams. It gives a risk level with reasons, not a guarantee.

Built for **#BuildHybridAI** (Firebase AI Logic hybrid inference). Web (Chrome + Gemini Nano) and Android (Gemini Nano via ML Kit Prompt API).

## Features

| Area | What it does |
|---|---|
| **Inputs** | Screenshot (upload, drag-and-drop, paste), **screen recording**, pasted text/links, QR codes (decoded on device), Android "Share to CheckFirst", web share target, 9 fictional demo samples |
| **Screen recording** | Share a window or tab (e.g. WhatsApp Web) and scroll; CheckFirst keeps up to 12 distinct frames (near-duplicates skipped), lets you check one frame or **all frames merged into one verdict**, and offers the video as a local download. Nothing is uploaded |
| **On-device AI** | Gemini Nano reads the image/text and extracts every identifier plus 20 scam signals into a validated JSON schema (~13 s text, ~21 s screenshot on an RTX 4050 laptop) |
| **Hybrid cloud** | Consented "Read with cloud" for Hindi/regional text, redacted "AI opinion" for unknown scam types, cloud weekly summary for analysts; live ON DEVICE / CLOUD / RULES ONLY badge |
| **Verdict engine** | Deterministic rules (no AI): 9 scam packs + universal checks, each flag names the rule and its official source; prompt injection can't change a verdict |
| **Official checks** | One tap copies the ID and opens I4C Suspect Registry, SEBI Check, RBI DLA/Sachet, eMigrate or Safe Browsing; cached RBI and eMigrate lists; ₹35,400 agent fee cap |
| **Act** | Call 1930, report on cybercrime.gov.in, warn family on WhatsApp (no personal data), anonymous crowd report |
| **16 languages** | English, हिन्दी, বাংলা, తెలుగు, मराठी, தமிழ், اردو (right-to-left), ગુજરાતી, ಕನ್ನಡ, മലയാളം, ଓଡ଼ିଆ, ਪੰਜਾਬੀ, অসমীয়া, नेपाली, कोंकणी, मैथिली: UI, rule messages, buttons and FAQ; auto-detects the browser language; AI opinions answer in the chosen language |
| **Privacy & security** | Sextortion is never sent to the cloud, identifiers redacted before any cloud call, EXIF stripped, App Check on every request, strict CSP, HMAC-only crowd reports, default-deny Firestore rules |
| **Offline & access** | PWA (works offline with cached rules and lists), large-text mode, screen-reader labels, keyboard navigation, dark mode |
| **Analyst dashboard** | Police/NGO view of anonymous counts by scam type and week, most-reported HMACs, cloud-written weekly summary (`analyst` claim required) |
| **Android** | Kotlin + Compose app with the same rule packs, regexes and backend; Play Integrity App Check |

---

## How it works: flow diagrams

### 1. The user's journey: from a suspicious message to action

```mermaid
flowchart LR
    A(["📩 Suspicious message<br/>WhatsApp · SMS · call · job offer"]) --> B{"How do you<br/>share it?"}
    B -->|Screenshot / QR| C["🖼️ Image"]
    B -->|Screen recording| D["🎥 Distinct frames"]
    B -->|Paste text or link| E["📝 Text"]
    C --> F["🔒 Read on your device<br/>Gemini Nano"]
    D --> F
    E --> F
    F --> G["🔎 Every ID extracted<br/>UPI · phone · account · link · app · licence"]
    G --> H["⚖️ Official rules<br/>SEBI · RBI · eMigrate · I4C · MHA"]
    H --> I{"Verdict"}
    I -->|"🔴 Danger"| J["Don't pay"]
    I -->|"🟠 Check more"| K["Verify first"]
    I -->|"🟢 No red flags"| L["Stay alert"]
    J --> M["📞 Call 1930 · 🏛️ cybercrime.gov.in<br/>🔗 One-tap official check · 💬 Warn family"]
    K --> M
```

### 2. Hybrid AI routing: where each task runs, and why

```mermaid
flowchart TD
    S(["New check"]) --> X{"Sextortion?<br/>keyword pre-screen +<br/>on-device classification"}
    X -->|Yes| DEV1["🔒 ONLY_ON_DEVICE<br/>never uploaded, cloud never offered"]
    X -->|No| N{"Gemini Nano<br/>ready on this device?"}
    N -->|Yes| DEV2["🔒 ONLY_ON_DEVICE<br/>read screenshot / text"]
    N -->|No| R["⚖️ Rules-only check<br/>deterministic extractor"]
    DEV2 --> Q{"Hindi / regional text<br/>or nothing found?"}
    R --> Q
    Q -->|"Yes, and the user taps<br/>'Read with cloud'"| CLOUD1["☁️ ONLY_IN_CLOUD<br/>Gemini via Firebase AI Logic"]
    Q -->|No| V["⚖️ Verdict: rules engine<br/>(no AI, exact and explainable)"]
    CLOUD1 --> V
    DEV1 --> V
    V --> E1["💬 Explain in simple words<br/>PREFER_ON_DEVICE · rule text only"]
    V --> U{"No rule pack<br/>matched?"}
    U -->|Yes| CLOUD2["☁️ PREFER_IN_CLOUD<br/>'AI opinion' on REDACTED text"]

    classDef device fill:#e3f6ec,stroke:#067647,color:#0b2a5b
    classDef cloud fill:#ede9fe,stroke:#6d28d9,color:#0b2a5b
    classDef rules fill:#dbe7fd,stroke:#1d4ed8,color:#0b2a5b
    class DEV1,DEV2,E1 device
    class CLOUD1,CLOUD2 cloud
    class R,V rules
```

### 3. One check, step by step: what stays on the device

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant App as CheckFirst (browser / phone)
    participant Nano as Gemini Nano (on device)
    participant Rules as Rules engine (no AI)
    participant Fn as Cloud Function (App Check)
    participant FS as Firestore
    U->>App: Share screenshot or recording
    App->>App: Resize ≤1024 px, strip EXIF, decode QR
    App->>Nano: Image + prompt (ONLY_ON_DEVICE)
    Nano-->>App: JSON: scam type, IDs, 20 signals
    App->>App: Validate schema · merge with regex extractor
    App->>Rules: Extraction + cached RBI / eMigrate lists
    Rules-->>App: Flags with official sources
    opt Crowd check (never for sextortion)
        App->>Fn: Normalised IDs only
        Fn-->>App: HMAC-SHA256 (key in Secret Manager)
        App->>FS: get reports/{hmac}
        FS-->>App: count (flag only if ≥ 3 reporters)
    end
    App-->>U: Verdict + reasons + one-tap official checks
    Note over U,Nano: The screenshot and the chat text never leave the device
```

### 4. Screen recording

```mermaid
flowchart LR
    A["🎥 Record screen<br/>(browser asks what to share)"] --> B["Scroll through the chat"]
    B --> C["Grab a frame every 1.2 s"]
    C --> D{"Different from<br/>the last frame?"}
    D -->|"No (still scrolling<br/>the same view)"| C
    D -->|Yes| E["Keep frame<br/>(max 12)"]
    E --> C
    B --> F["⏹ Stop"]
    F --> G["Frame strip<br/>tap one to check it"]
    F --> H["Check all frames<br/>merged into one verdict"]
    F --> I["💾 Save recording<br/>local download only"]
```

### 5. Crowd reports without storing anyone's data

```mermaid
flowchart LR
    U["User taps<br/>'Report these IDs'"] --> Q["Offline-safe queue<br/>(sent when online)"]
    Q --> F["submitReport<br/>App Check token consumed"]
    F --> N["Re-normalise ID<br/>on the server"]
    N --> H["HMAC-SHA256<br/>secret key"]
    H --> D{"Already reported<br/>by this user?"}
    D -->|Yes| X["Ignored"]
    D -->|No| C["reports/{hmac}<br/>count + 1"]
    C --> W["weeklyStats<br/>anonymous counts"]
    W --> A["Analyst dashboard<br/>+ cloud weekly summary"]
    F -. "rate limits: 20/user/day,<br/>100/IP/day" .-> F
```

### 6. Shipping a new scam type without an app update

```mermaid
flowchart LR
    P["✍️ Add rulepacks/new_scam.json"] --> T["npm test<br/>(pack validation)"]
    T --> RC["npm run rulepacks<br/>→ Remote Config template"]
    RC --> DEP["firebase deploy --only remoteconfig"]
    DEP --> APP["Web + Android fetch rulePacks"]
    APP --> VAL{"Valid pack?<br/>allow-listed ops · safe regex ·<br/>https sources"}
    VAL -->|Yes| USE["Used immediately"]
    VAL -->|No| FALL["Ignored: bundled pack used"]
```

## Scams covered

| Scam type | Share of 2025 losses | Official check that exists | What CheckFirst adds |
|---|---|---|---|
| Investment / stock tips / trading apps | 77% | SEBI Check; registered brokers use **`@valid`** UPI handles | Flags non-`@valid` investment UPI IDs, "guaranteed returns", pay-to-withdraw; copies the ID and opens SEBI Check |
| Digital arrest | 8% | None (it is simply not a legal procedure) | Reads the call/chat and says "Digital arrest is not a legal procedure in India. Hang up and call 1930." |
| Bank / KYC / card | 7% | Bank helplines | OTP/PIN/CVV requests, remote-access apps, urgent KYC links |
| Sextortion | 4% | cybercrime.gov.in | **On-device only**, never uploaded; calm, non-judgemental guidance |
| E-commerce / fake shops | 3% | Google Safe Browsing | UPI-only to an individual, impossible discounts, non-marketplace links |
| Loan apps | (counted elsewhere) | RBI DLA directory, Sachet | App not in the cached RBI DLA list, no regulated lender named |
| Fake overseas jobs / scam compounds | (counted elsewhere) | eMigrate registered agents | Reads the offer letter: tourist visa, missing/unlisted RC number, fee above ₹35,400, hub-city-then-"by road" route |
| Part-time "task" jobs | counted under investment | None | Paid-to-like then deposit-to-withdraw pattern |
| Lottery / parcel | – | – | Prize never entered, fee to release a parcel |
| **Any phone / UPI / account / email / handle** | all of the above | **I4C Suspect Registry** | One tap per ID: copied + registry opened. Plus CheckFirst's own HMAC-protected crowd list |

## Hybrid routing (Firebase AI Logic)

| Task | Mode | Why |
|---|---|---|
| Classify + extract identifiers from screenshot/chat | **ONLY_ON_DEVICE** (stricter than PREFER_ON_DEVICE: the SDK can never silently fall back to cloud with a screenshot) | Private chats stay on the phone |
| Same task for Hindi/regional text or when on-device returns empty/invalid fields | **ONLY_IN_CLOUD, only after the user taps "Read with cloud"** | On-device is validated for English |
| Anything classified or pre-screened as **sextortion** | **ONLY_ON_DEVICE**, never cloud, never upload | Most sensitive category |
| Verdict scoring | **No AI**: deterministic rules engine (TypeScript + Kotlin) | Must be exact and explainable |
| Plain-language explanation | **PREFER_ON_DEVICE** (input: rule messages only, no IDs) | Short, private, works offline |
| Unknown scam type (no pack matched) | **PREFER_IN_CLOUD** on **redacted** text, labelled "AI opinion, not an official check" | General judgement |
| Weekly trend summary (dashboard) | **ONLY_IN_CLOUD** on anonymous counts | No personal data |

The live `response.inferenceSource` is shown as a badge (**ON DEVICE** / **CLOUD** / **RULES ONLY**) on every verdict and AI answer. The policy lives in one pure function ([web/src/routing.ts](web/src/routing.ts), [Routing.kt](android/app/src/main/java/app/checkfirst/Routing.kt)) and is unit-tested.

## Architecture

```mermaid
flowchart LR
  subgraph Device["User's device (Chrome / Android)"]
    IN[Screenshot · text · link · QR] --> PRE[Resize ≤1024px JPEG · strip EXIF · QR decode]
    PRE --> LOC[Deterministic extractor<br/>config/heuristics.json]
    PRE --> NANO[Gemini Nano<br/>ONLY_ON_DEVICE]
    NANO --> VAL[JSON schema validation<br/>re-ask once]
    VAL --> MERGE[Merge: union IDs · OR signals]
    LOC --> MERGE
    MERGE --> RULES[Rules engine · no AI<br/>9 packs + universal]
    LISTS[(Cached RBI DLA +<br/>eMigrate lists)] --> RULES
    RULES --> V[Verdict + flags + sources]
    V --> ACT[Copy ID → I4C / SEBI / RBI / eMigrate<br/>Call 1930 · WhatsApp warning]
    MERGE -. normalised IDs only .-> HMACF
    V -. explanation: rule text only .-> EXPL[PREFER_ON_DEVICE]
    MERGE -. redacted text, unknown type .-> OPIN[PREFER_IN_CLOUD]
  end
  subgraph Firebase
    AC{{App Check<br/>reCAPTCHA Enterprise · Play Integrity}}
    RC[(Remote Config<br/>rulePacks · feeCapInr · hubCities ...)]
    HMACF[[hmacIdentifier fn]] --> FS[("Firestore reports/{hmac}<br/>count only")]
    SUB[[submitReport fn<br/>consumes App Check token]] --> FS
    SEC[(Secret Manager<br/>CROWD_HMAC_KEY)] --- HMACF & SUB
    WK[[weeklySummary · scheduled]] --> WS[(weeklyStats)]
    GEM[Gemini Developer API<br/>via Firebase AI Logic proxy]
  end
  RC --> RULES
  NANO -. consented cloud fallback .-> GEM
  OPIN --> GEM
  WS --> DASH[Analyst dashboard<br/>analyst claim · ONLY_IN_CLOUD summary]
  AC -. guards .- HMACF & SUB & GEM & FS
```

Every network hop to Firebase carries an App Check token. The Gemini API key lives only in Firebase's AI Logic proxy, never in the app.

## Repository layout

```
checkfirst/
  web/src/         firebase.ts, ai.ts, extract.ts, schema.ts, local.ts, routing.ts, redact.ts,
                   rules.ts, packs.ts, config.ts, crowd.ts, image.ts, i18n.ts, sw.ts, ui/*, dashboard.ts
  web/public/data/ rbi-dla.json, emigrate-agents.json   (generated by scripts/build-lists.ts)
  web/test/        rules.test.ts, privacy.test.ts
  rulepacks/       9 packs + universal (source of truth, uploaded to Remote Config)
  config/          defaults.json (Remote Config defaults), heuristics.json (regexes shared by web + Android)
  functions/       hmacIdentifier.ts, submitReport.ts, weeklySummary.ts, normalize.ts
  android/         Kotlin + Compose app, same packs, heuristics, lists and backend
  scripts/         build-lists.ts, upload-rulepacks.ts, set-analyst.ts
  samples/         9 fictional scam messages (rendered as chat screenshots in the app)
  tests/           Firestore security-rules tests (emulator)
  firestore.rules, firebase.json, LICENSE (Apache-2.0), SECURITY.md, docs/demo-script.md
```

## Setup

### Prerequisites
- Node.js 22.18+ (scripts run TypeScript natively), Java 21+ (Firestore emulator), Chrome 139+ desktop for on-device AI.
- A Firebase project on the **Blaze** plan (Cloud Functions and Secret Manager need it; the free Gemini Developer API tier is enough for AI).

### 1. Firebase console (one time)
1. **Build → Authentication**: enable **Anonymous** and **Email/Password**.
2. **Build → Firestore**: create the database (region `asia-south1`).
3. **Build → AI Logic**: get started with the **Gemini Developer API**.
4. **Build → App Check**:
   - Web app: register with **reCAPTCHA Enterprise** (create a site key for your domain + `localhost`).
   - Android app: register with **Play Integrity** (add your SHA-256).
   - Click **Enforce** for **Cloud Firestore**, **Firebase AI Logic** and **Authentication**. (Cloud Functions enforce App Check in code: `enforceAppCheck: true`.)
5. **Project settings → Your apps**: add a Web app (copy the config) and an Android app with package `app.checkfirst` (download `google-services.json` into `android/app/`, it is git-ignored).
6. **Google Cloud console → APIs & Services → Credentials**: restrict the browser API key to your HTTP referrers (`https://<project>.web.app/*`, `http://localhost:5173/*`) and to the Firebase APIs it needs; restrict the Android key to your package + SHA-256. See [SECURITY.md](SECURITY.md).

### 2. Local config (never committed)
```bash
cp .firebaserc.example .firebaserc        # set your project id
cp web/.env.example web/.env              # paste the web config + reCAPTCHA Enterprise site key
npm run setup                              # installs root, web and functions dependencies
```

### 3. Server secret for crowd reports
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))" | npx firebase functions:secrets:set CROWD_HMAC_KEY --data-file=-
```

### 4. Official lists
CheckFirst never scrapes government portals. Download the files yourself and convert them:
- RBI: rbi.org.in → *Citizen's Corner* → *DLAs deployed by Regulated Entities* → save as CSV.
- MEA: emigrate.gov.in → *List of active RA* → save as CSV.
```bash
npm run lists -- --rbi scripts/input/rbi-dla.csv --emigrate scripts/input/emigrate-agents.csv
```
The repo ships **fictional sample lists** (`npm run lists:sample`), and the UI labels them "Sample data" until you replace them. The `fetchedAt` date is shown in the footer.

### 5. Run, test, deploy
```bash
npm run dev            # http://localhost:5173 (App Check debug token: set VITE_APPCHECK_DEBUG=true in web/.env)
npm test               # web (55 tests) + functions
npm run test:rules     # Firestore security rules on the emulator
npm run deploy         # builds, writes remoteconfig.template.json from rulepacks/, deploys hosting, rules, functions, Remote Config
npm run analyst -- officer@example.org     # grant the dashboard "analyst" claim (needs gcloud ADC)
```

**On-device AI in Chrome:** open the app, click **Prepare on-device AI** (the download must start from a click; progress is shown). If Chrome reports the model unavailable, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and check `chrome://on-device-internals`. On a public origin, add a Prompt API origin-trial token in `VITE_PROMPT_API_ORIGIN_TRIAL_TOKEN` if the API is still in trial for your Chrome version. Without Gemini Nano the app still works in **rules-only** mode and offers the consented cloud reading.

**Windows note:** if the Firestore emulator fails with "Unable to establish loopback connection" (a JDK issue with apostrophes or `~` in the temp path), run it with `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/Users/Public/cf-jtmp`.

### Android
Open `android/` in Android Studio (Ladybug+), add `google-services.json`, run on a device supported by the ML Kit Prompt API. The build copies `rulepacks/`, `config/` and `web/public/data/` into the app's assets, so both platforms evaluate the same rules. Unit tests (`./gradlew test`) run the same fictional samples through the Kotlin engine and must agree with the web results. The debug build uses the App Check debug provider (token printed in Logcat; add it in the console); release uses Play Integrity.

## Official data: what is and isn't integrated
- **Cached and checked automatically:** RBI DLA directory and the eMigrate active recruiting-agent list (from your downloads), the ₹30,000 + 18% GST (= ₹35,400) agent fee cap, SEBI's `@valid` UPI handle format.
- **One tap, ID copied, official page opened:** I4C Suspect Registry (cybercrime.gov.in → Report & Check Suspect → Check Suspect), SEBI Check, RBI Sachet, eMigrate, Google Safe Browsing.
- These portals have no public API that we know of, and CheckFirst does not scrape them or bypass CAPTCHAs. **Live API integration requires partnership with I4C/SEBI.**

## Crowd reports (privacy design)
Phone numbers and UPI IDs are low-entropy, so a plain SHA-256 could be brute-forced. The device normalises the ID and calls an **App Check-protected callable function**, which returns **HMAC-SHA256** with a key held in Secret Manager. Firestore stores only `reports/{hmac} = { type, count, firstSeen, lastSeen, scamType }`: no raw IDs, screenshots or user IDs. A flag shows only at **count ≥ 3 distinct reporters** (Remote Config `minReportsToFlag`); reporter de-duplication uses `HMAC(uid|hmac)`, which can't be linked to the user. Limits: 20 reports per user per day plus a per-IP cap, enforced server-side; lookups are rate-limited too, so the HMAC function can't be used as an enumeration oracle. Details in [SECURITY.md](SECURITY.md).

## Languages and translations
English lives in [web/src/i18n.ts](web/src/i18n.ts); each other language is one JSON file in [web/src/locales](web/src/locales) (UI, rule messages, scam-type titles, action labels), loaded on demand. The 15 non-English files were drafted with Gemini through Firebase AI Logic and checked automatically: every `{placeholder}`, number, ₹ amount and URL must survive, and a test fails if any key is missing. They should still be reviewed by native speakers before a public launch. To regenerate only missing or invalid keys (hand-fixed translations are kept):
```bash
npm run dev    # plus a Chrome on http://localhost:5173 started with --remote-debugging-port=9333
node scripts/translate-locales.ts            # or: node scripts/translate-locales.ts ta ur
```
Rule packs added later through Remote Config fall back to English until translated.

## Remote Config keys
`rulePacks` (JSON, validated on device before use), `feeCapInr`, `hubCities`, `cloudFallbackEnabled`, `minReportsToFlag`, plus `marketplaces`, `remoteAccessApps`, `cloudModel`. New scam types ship by adding a JSON file to `rulepacks/` and running `npm run deploy`: no app update.

## Demo data
`samples/samples.json` holds 9 fictional messages (one per pack). Phone numbers use the invalid prefix `00000`, UPI IDs use the non-existent handle `@exampleupi`, links use `example.com`. The app renders each as a chat screenshot (**Try a fictional sample**) so the image pipeline can be shown live. No real person's number or UPI ID is used anywhere.

## Limitations (stated honestly)
- A "Safe" verdict means no rule was broken, not that the message is safe.
- Gemini Nano is validated for English; Hindi/regional text needs the consented cloud path or the deterministic extractor.
- Crowd counts can be gamed by a determined attacker with many devices; App Check, per-user and per-IP limits and the 3-reporter threshold raise the cost, and crowd flags are always labelled as user reports.
- The RBI and eMigrate lists are only as fresh as your last download (date shown in the UI).

## License
[Apache-2.0](LICENSE). Not affiliated with I4C, MHA, SEBI, RBI, MEA or Google.
