/**
 * Capacitor config for the SmartVoice Android shell.
 * Replace `server.url` with your deployed Vercel URL (e.g. https://smartvoice-tv.vercel.app)
 * so UI and English/Telugu parser updates deploy from Vercel without rebuilding the APK.
 */
const config = {
  appId: "com.smartvoice.samsungremote",
  appName: "SmartVoice",
  webDir: "www",
  server: {
    url: "https://YOUR-PROJECT.vercel.app",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
