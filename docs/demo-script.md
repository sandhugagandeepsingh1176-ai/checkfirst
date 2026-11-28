# CheckFirst: 3-minute demo script

**Setup before recording:** Chrome 139+ with Gemini Nano downloaded, app deployed (or `npm run dev`), DevTools Network tab ready on a second screen, the analyst account signed in on a second tab. Use only the fictional samples.

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | Home page | "India built five anti-scam databases: SEBI Check, RBI's loan-app directory, eMigrate, Sachet and the I4C Suspect Registry. Almost nobody uses them, because you have to know they exist and type every ID by hand. CheckFirst checks all of them for you, from one screenshot." |
| 0:15–0:30 | Click **Prepare on-device AI**, progress bar, chip turns green | "The model runs inside Chrome with Gemini Nano through Firebase AI Logic. The download starts from a click, as Chrome requires." |
| 0:30–1:05 | **Try a fictional sample → Fake CBI video call**, then **Check now**. Point to the **ON DEVICE** badge. Open the Network tab: no request carries the image. | "This is a digital-arrest scam. Nano read the screenshot on the device: the badge is the live `inferenceSource`. The verdict isn't the AI's opinion: a deterministic rules engine says *Digital arrest is not a legal procedure in India. Hang up and call 1930*, with the I4C/MHA source." |
| 1:05–1:30 | Scroll to **What CheckFirst found**, tap **Check on I4C** on the phone number | "Every phone number, UPI ID and account is extracted. One tap copies it and opens the official Suspect Registry. Nothing is scraped; live API integration needs a partnership with I4C." |
| 1:30–1:55 | Sample **VIP stock-tips group** → Danger: "not an @valid handle" → **Check on SEBI** | "77% of losses are investment scams. Since October 2025, SEBI-registered brokers and mutual funds collect money through validated `@valid` UPI handles. CheckFirst flags any other handle in an investment pitch and opens SEBI Check with the ID copied." |
| 1:55–2:15 | Sample **Data-entry job in Thailand** → tourist visa, no RC number, ₹1,50,000 fee over the ₹35,400 cap, "by road from Bangkok" | "It reads the offer letter for you: four rules from the Emigration Act and MEA advisories, each with its source." |
| 2:15–2:30 | Sample **Video-call blackmail** | "Sextortion is the most sensitive case. It is only ever processed on the device: the cloud option isn't even offered, and our tests prove the cloud is never called." |
| 2:30–2:45 | Switch to **हिंदी**, paste a Hindi message → **Read with cloud** consent → badge turns **CLOUD** | "Nano is validated for English. For Hindi, the user chooses to read with Gemini in the cloud. That's hybrid routing with a reason for every choice." |
| 2:45–3:00 | Analyst dashboard: counts by type, top HMACs, **Generate summary** (CLOUD badge) | "Reports are stored only as keyed hashes, never raw numbers, behind App Check and Firestore rules. Police and NGOs see trends, and a cloud summary runs on anonymous counts only. CheckFirst: check first, then pay." |

**Backup if Nano isn't available on the demo machine:** the badge reads **RULES ONLY** and every verdict above still works (deterministic extractor + rules), and "Read with cloud" demonstrates the cloud path.
