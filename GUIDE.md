# SmartVoice Setup Guide — Samsung `UA43T5450AKXXL`

## Architecture Overview
- **Zero always-on PC**
- **Zero paid SmartThings API plan** (works around Samsung's Dec 2026 API paywall)
- **Vercel** hosts the UI + `/api/parse` bilingual engine (**English**, **Telugu**, and **Tenglish**) + optional Gemini fallback.
- **Android Capacitor APK** (installed once) loads your live Vercel URL and opens a direct local Wi-Fi WebSocket to `wss://<TV_IP>:8002` + Wake-on-LAN UDP magic packet.

---

## Phase 0 — Check Your Samsung TV (2 minutes, no code)
1. Connect your **Samsung `UA43T5450AKXXL`** and **Android phone** to the **same home Wi-Fi network**.
2. On the TV, open:
   `Settings → General → Network → Network Status → IP Settings`
   Write down:
   - **IP Address** (example: `192.168.1.50`)
   - **MAC Address** (example: `AA:BB:CC:DD:EE:FF`)
3. On the TV, set device access permission so it doesn't keep nagging you:
   `Settings → General → External Device Manager → Device Connect Manager → Access Notification → First Time Only`
4. Optional (for turning TV ON from standby): check `Settings → General → Network → Expert Settings → Power On with Mobile` (if available on your firmware).
5. Optional tip: In your Wi-Fi router settings, reserve a **Static/DHCP IP** for the TV so its IP address never changes.

---

## Phase 1 — Test in Antigravity / Local Browser
```bash
cd smartvoice
npm test          # Runs 8 English / Telugu / Tenglish parser + protocol unit tests
npm run dev       # Starts preview at http://localhost:3000
```
- Leave mode on **Simulator**.
- Tap the coral mic button (or type/tap quick chips) with:
  - `"volume up 4"`
  - `"sound penchu 3"`
  - `"వాల్యూమ్ తగ్గించు"`
  - `"యూట్యూబ్ ఓపెన్ చేయి"`
  - `"mute chesi home vellu"`
  - `"channel 105"`
- Watch the virtual `UA43T5450` screen update live!

---

## Phase 2 — Deploy the Brain to Vercel
1. Push this `smartvoice/` folder to a GitHub repository.
2. Import the repo in [Vercel](https://vercel.com/new) (Framework Preset: **Next.js** — auto-detected).
3. *(Optional)* In Vercel **Settings → Environment Variables**, add `GEMINI_API_KEY` to enable Tier 2 AI parsing for natural mixed Telugu/English sentences. Leave it unset to run 100% free on Tier 1 rules.
4. Click **Deploy**. Note your live URL, e.g. `https://smartvoice-tv.vercel.app`.

---

## Phase 3 — Build the One-Time Android APK (Capacitor Bridge)
Because mobile browsers block self-signed `wss://<TV_IP>:8002` certificates from HTTPS pages, wrap your live Vercel URL in a tiny Android APK once:

```bash
mkdir smartvoice-android && cd smartvoice-android
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init SmartVoice com.smartvoice.samsungremote --web-dir www
mkdir www && echo "<h1>Loading SmartVoice...</h1>" > www/index.html
```
1. Copy `capacitor-bridge/capacitor.config.ts` into `smartvoice-android/capacitor.config.ts` and replace `https://YOUR-PROJECT.vercel.app` with your real Vercel URL.
2. Run `npx cap add android`.
3. Copy `capacitor-bridge/android-plugin/SamsungTvPlugin.java` into:
   `android/app/src/main/java/com/smartvoice/samsungremote/SamsungTvPlugin.java`
4. In `android/app/src/main/java/com/smartvoice/samsungremote/MainActivity.java`, register the plugin before `super.onCreate`:
   ```java
   @Override
   public void onCreate(Bundle savedInstanceState) {
       registerPlugin(SamsungTvPlugin.class);
       super.onCreate(savedInstanceState);
   }
   ```
5. In `android/app/src/main/AndroidManifest.xml`, ensure these permissions exist:
   ```xml
   <uses-permission android:name="android.permission.INTERNET" />
   <uses-permission android:name="android.permission.RECORD_AUDIO" />
   <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
   ```
6. Ensure OkHttp is in `android/app/build.gradle`:
   ```gradle
   implementation "com.squareup.okhttp3:okhttp:4.12.0"
   ```
7. Build the APK using Android Studio (**Build → Build APK(s)**) *or* CLI (`cd android && ./gradlew assembleDebug`) *or* a GitHub Actions workflow, then install the `.apk` on your Android phone.

---

## Phase 4 — Pair & Use on Your Phone
1. Open **SmartVoice** on your Android phone (connected to the same home Wi-Fi as the TV).
2. Tap **Settings (gear icon)**:
   - Switch **Transport Mode** to **Real TV (Android APK · LAN wss://:8002)**.
   - Enter your TV **IP Address** and **MAC Address**.
   - Tap **Save Settings**.
3. Send your first command (e.g., `"volume up"`).
4. Look at your TV screen and press **Allow** using your physical remote once.
5. SmartVoice automatically saves the pairing token locally — future voice commands execute instantly with **no PC** and **no popup**!

> **Note on TV App IDs:** Default app IDs for YouTube, Netflix, Prime Video, and JioHotstar are included in `src/lib/commands.ts`. If any app fails to launch on your specific firmware, inspect the TV's installed app IDs via `ed.installedApp.get` and update its `defaultAppId`.
