package com.smartvoice.samsungremote;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import okhttp3.ConnectionSpec;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Capacitor Android plugin for Samsung Tizen TVs (UA43T5450AKXXL / 20_KANTS2_FHD_BASIC2).
 *
 * Features:
 * 1. Dual-transport local Wi-Fi connect: fast TCP probe on requested port (default 8002 wss://),
 *    with automatic fallback to ws://<TV_IP>:8001 when 8002 is closed/unreachable on BASIC2 firmware.
 * 2. REST app launch fallback (POST http://<TV_IP>:8001/api/v2/applications/<appId>).
 * 3. Dual-broadcast Wake-on-LAN UDP magic packets.
 * 4. Native Android Google Voice Recognition (en-IN & te-IN Telugu) via RecognizerIntent.
 */
@CapacitorPlugin(name = "SamsungTv")
public class SamsungTvPlugin extends Plugin {
    private final Object socketLock = new Object();
    private WebSocket activeSocket;
    private String connectedKey = "";
    private String connectedEndpoint = "";
    private String activeIp = "";
    private volatile boolean imeActive = false;
    private volatile String lastTvEvent = "";
    private final ConcurrentHashMap<String, String> installedAppIdsByName = new ConcurrentHashMap<>();

    private static boolean isPrivateLanIp(String host) {
        return host.startsWith("192.168.")
                || host.startsWith("10.")
                || host.matches("^172\\.(1[6-9]|2\\d|3[0-1])\\..*");
    }

    private static boolean isTcpPortOpen(String host, int port, int timeoutMs) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), timeoutMs);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private OkHttpClient buildLanClient(String expectedHost, boolean useTls) throws Exception {
        OkHttpClient.Builder builder = new OkHttpClient.Builder()
                .connectTimeout(4, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(false)
                .connectionSpecs(Arrays.asList(
                        ConnectionSpec.MODERN_TLS,
                        ConnectionSpec.COMPATIBLE_TLS,
                        ConnectionSpec.CLEARTEXT
                ));

        if (useTls) {
            // Samsung Tizen TVs serve a self-signed TLS cert on port 8002.
            // Scoped strictly to private RFC-1918 LAN TV IPs.
            TrustManager[] lanTrust = new TrustManager[]{
                    new X509TrustManager() {
                        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) {}
                        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) {}
                        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                    }
            };
            SSLContext ssl = SSLContext.getInstance("TLS");
            ssl.init(null, lanTrust, new SecureRandom());
            builder.sslSocketFactory(ssl.getSocketFactory(), (X509TrustManager) lanTrust[0])
                    .hostnameVerifier((hostname, session) -> hostname.equals(expectedHost) && isPrivateLanIp(hostname));
        }

        return builder.build();
    }

    private static class ConnectAttemptResult {
        final boolean ok;
        final String token;
        final String endpoint;
        final String error;
        final WebSocket socket;

        ConnectAttemptResult(boolean ok, String token, String endpoint, String error, WebSocket socket) {
            this.ok = ok;
            this.token = token;
            this.endpoint = endpoint;
            this.error = error;
            this.socket = socket;
        }
    }

    private void cacheInstalledApps(JSONObject data) {
        if (data == null) return;
        JSONArray list = data.optJSONArray("data");
        if (list == null) return;
        for (int i = 0; i < list.length(); i++) {
            JSONObject app = list.optJSONObject(i);
            if (app == null) continue;
            String id = app.optString("appId", "").trim();
            String name = app.optString("name", "").trim().toLowerCase(Locale.ROOT);
            if (!id.isEmpty() && !name.isEmpty()) {
                installedAppIdsByName.put(name, id);
            }
        }
    }

    private void requestInstalledApps(WebSocket socket) {
        if (socket == null) return;
        try {
            JSONObject payload = new JSONObject()
                    .put("method", "ms.channel.emit")
                    .put("params", new JSONObject()
                            .put("event", "ed.installedApp.get")
                            .put("to", "host"));
            socket.send(payload.toString());
        } catch (Exception ignored) {
            // Optional enhancement; ignore if TV doesn't respond
        }
    }

    private ConnectAttemptResult attemptWsConnect(
            String ip,
            int port,
            boolean useTls,
            String encodedName,
            String token
    ) {
        String scheme = useTls ? "wss" : "ws";
        String endpoint = scheme + "://" + ip + ":" + port;
        String url = endpoint + "/api/v2/channels/samsung.remote.control?name="
                + encodedName
                + (token != null && !token.isEmpty() ? "&token=" + token : "");

        try {
            OkHttpClient client = buildLanClient(ip, useTls);
            CountDownLatch latch = new CountDownLatch(1);
            AtomicReference<String> receivedToken = new AtomicReference<>(token == null ? "" : token);
            AtomicReference<String> errorRef = new AtomicReference<>(null);
            AtomicReference<Boolean> successRef = new AtomicReference<>(false);
            AtomicReference<WebSocket> wsRef = new AtomicReference<>(null);

            Request request = new Request.Builder().url(url).build();
            WebSocket ws = client.newWebSocket(request, new WebSocketListener() {
                @Override
                public void onMessage(WebSocket socket, String text) {
                    try {
                        JSONObject json = new JSONObject(text);
                        String event = json.optString("event", "");
                        lastTvEvent = event;
                        if ("ms.remote.imeStart".equals(event)) {
                            imeActive = true;
                        } else if ("ms.remote.imeEnd".equals(event)) {
                            imeActive = false;
                        } else if ("ed.installedApp.get".equals(event)) {
                            cacheInstalledApps(json.optJSONObject("data"));
                        }
                        if ("ms.channel.connect".equals(event)) {
                            JSONObject data = json.optJSONObject("data");
                            if (data != null && data.has("token")) {
                                receivedToken.set(data.optString("token", ""));
                            }
                            successRef.set(true);
                            requestInstalledApps(socket);
                            latch.countDown();
                        } else if ("ms.channel.unauthorized".equals(event)) {
                            errorRef.set("TV denied pairing on " + endpoint + ". Press Allow on the TV popup (or check Device Connect Manager).");
                            latch.countDown();
                        } else if ("ms.channel.timeOut".equals(event)) {
                            errorRef.set("TV pairing popup timed out on " + endpoint + ".");
                            latch.countDown();
                        }
                    } catch (Exception e) {
                        errorRef.set("Invalid TV response on " + endpoint + ": " + e.getMessage());
                        latch.countDown();
                    }
                }

                @Override
                public void onClosed(WebSocket socket, int code, String reason) {
                    synchronized (socketLock) {
                        if (activeSocket == socket) {
                            activeSocket = null;
                            connectedKey = "";
                        }
                    }
                }

                @Override
                public void onFailure(WebSocket socket, Throwable t, Response response) {
                    String status = response != null ? (" HTTP " + response.code()) : "";
                    errorRef.set("Failed on " + endpoint + status + ": " + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName()));
                    synchronized (socketLock) {
                        if (activeSocket == socket) {
                            activeSocket = null;
                            connectedKey = "";
                        }
                    }
                    latch.countDown();
                }
            });
            wsRef.set(ws);

            boolean completed = latch.await(12, TimeUnit.SECONDS);
            if (!completed) {
                ws.cancel();
                return new ConnectAttemptResult(false, "", endpoint, "Timed out waiting for Allow popup on " + endpoint + ".", null);
            }
            if (!Boolean.TRUE.equals(successRef.get())) {
                ws.cancel();
                return new ConnectAttemptResult(false, "", endpoint, errorRef.get() != null ? errorRef.get() : "Connection rejected on " + endpoint, null);
            }
            return new ConnectAttemptResult(true, receivedToken.get(), endpoint, null, wsRef.get());
        } catch (Exception e) {
            return new ConnectAttemptResult(false, "", endpoint, e.getMessage(), null);
        }
    }

    @PluginMethod
    public void listenVoice(PluginCall call) {
        String lang = call.getString("lang", "en-IN");
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT,
                    "te-IN".equals(lang) ? "తెలుగులో చెప్పండి (SmartVoice)" : "Speak TV command (English / Tenglish)");
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            startActivityForResult(call, intent, "handleVoiceResult");
        } catch (Exception e) {
            call.resolve(new JSObject()
                    .put("ok", false)
                    .put("message", "Google voice recognition is not available on this phone."));
        }
    }

    @ActivityCallback
    private void handleVoiceResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty()) {
                call.resolve(new JSObject().put("ok", true).put("text", matches.get(0)));
                return;
            }
        }
        call.resolve(new JSObject().put("ok", false).put("message", "No speech captured. Tap mic and try again."));
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String ip = call.getString("ip", "").trim();
        int preferredPort = call.getInt("port", 8002);
        String name = call.getString("name", "SmartVoice");
        String token = call.getString("token", "");

        if (!isPrivateLanIp(ip)) {
            call.resolve(new JSObject().put("ok", false)
                    .put("message", "TV IP must be a private home Wi-Fi IP (e.g. 192.168.55.104)."));
            return;
        }

        String requestedKey = ip + ":" + preferredPort + ":" + token;
        synchronized (socketLock) {
            if (activeSocket != null && requestedKey.equals(connectedKey)) {
                call.resolve(new JSObject()
                        .put("ok", true)
                        .put("token", token)
                        .put("message", "Connected via " + connectedEndpoint));
                return;
            }
            if (activeSocket != null && ip.equals(activeIp) && !connectedEndpoint.isEmpty()) {
                // Keep live fallback connection if same TV IP is already paired
                call.resolve(new JSObject()
                        .put("ok", true)
                        .put("token", token)
                        .put("message", "Connected via " + connectedEndpoint));
                return;
            }
        }

        try {
            String encodedName = URLEncoder.encode(
                    Base64.encodeToString(name.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP),
                    "UTF-8"
            );
            String encodedToken = (token != null && !token.isEmpty())
                    ? URLEncoder.encode(token, "UTF-8")
                    : "";

            // Build ordered candidates: check fast TCP reachability so dead ports fail in <=2s
            int[] portsToTry = preferredPort == 8001
                    ? new int[]{8001, 8002}
                    : new int[]{preferredPort, 8001};

            ArrayList<String> errors = new ArrayList<>();
            for (int port : portsToTry) {
                boolean useTls = (port == 8002);
                if (!isTcpPortOpen(ip, port, 1800)) {
                    errors.add("Port " + port + " closed/timed out");
                    continue;
                }

                ConnectAttemptResult attempt = attemptWsConnect(ip, port, useTls, encodedName, encodedToken);
                if (attempt.ok) {
                    synchronized (socketLock) {
                        if (activeSocket != null) {
                            activeSocket.close(1000, "Reconnect");
                        }
                        activeSocket = attempt.socket;
                        activeIp = ip;
                        connectedEndpoint = attempt.endpoint;
                        connectedKey = ip + ":" + preferredPort + ":" + attempt.token;
                    }
                    call.resolve(new JSObject()
                            .put("ok", true)
                            .put("token", attempt.token)
                            .put("endpoint", attempt.endpoint)
                            .put("message", "Paired via " + attempt.endpoint));
                    return;
                }
                errors.add(attempt.error);
            }

            call.resolve(new JSObject()
                    .put("ok", false)
                    .put("message", String.join(" | ", errors)));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void sendKey(PluginCall call) {
        String key = call.getString("key", "");
        WebSocket socket;
        synchronized (socketLock) {
            socket = activeSocket;
        }
        if (socket == null) {
            call.resolve(new JSObject().put("ok", false).put("message", "Not connected to TV."));
            return;
        }
        try {
            JSONObject params = new JSONObject()
                    .put("Cmd", "Click")
                    .put("DataOfCmd", key)
                    .put("Option", "false")
                    .put("TypeOfRemote", "SendRemoteKey");
            JSONObject payload = new JSONObject()
                    .put("method", "ms.remote.control")
                    .put("params", params);
            boolean sent = socket.send(payload.toString());
            call.resolve(new JSObject().put("ok", sent).put("message", sent ? "Sent " + key : "Send failed"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void getImeState(PluginCall call) {
        call.resolve(new JSObject()
                .put("ok", true)
                .put("imeActive", imeActive)
                .put("lastEvent", lastTvEvent)
                .put("connected", activeSocket != null));
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "").trim();
        if (url.isEmpty() || (!url.startsWith("http://") && !url.startsWith("https://"))) {
            call.resolve(new JSObject().put("ok", false).put("message", "URL must start with http:// or https://"));
            return;
        }
        WebSocket socket;
        synchronized (socketLock) {
            socket = activeSocket;
        }
        if (socket == null) {
            call.resolve(new JSObject().put("ok", false).put("message", "Not connected to TV."));
            return;
        }
        try {
            JSONObject data = new JSONObject()
                    .put("appId", "org.tizen.browser")
                    .put("action_type", "NATIVE_LAUNCH")
                    .put("metaTag", url);
            JSONObject params = new JSONObject()
                    .put("event", "ed.apps.launch")
                    .put("to", "host")
                    .put("data", data);
            JSONObject payload = new JSONObject()
                    .put("method", "ms.channel.emit")
                    .put("params", params);
            boolean sent = socket.send(payload.toString());
            call.resolve(new JSObject()
                    .put("ok", sent)
                    .put("message", sent ? "Opened in TV Browser" : "Could not open URL on TV"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void sendText(PluginCall call) {
        String text = call.getString("text", "");
        boolean endInput = Boolean.TRUE.equals(call.getBoolean("end", true));

        WebSocket socket;
        synchronized (socketLock) {
            socket = activeSocket;
        }
        if (socket == null) {
            call.resolve(new JSObject().put("ok", false).put("message", "Not connected to TV."));
            return;
        }

        try {
            String encoded = Base64.encodeToString(
                    text.getBytes(StandardCharsets.UTF_8),
                    Base64.NO_WRAP
            );
            JSONObject inputParams = new JSONObject()
                    .put("Cmd", encoded)
                    .put("DataOfCmd", "base64")
                    .put("TypeOfRemote", "SendInputString");
            JSONObject inputPayload = new JSONObject()
                    .put("method", "ms.remote.control")
                    .put("params", inputParams);
            boolean sent = socket.send(inputPayload.toString());

            // Never blindly send KEY_ENTER here (on YouTube/Netflix grid keyboards it clicks letter "a"!).
            // Send SendInputEnd cleanly so native Samsung IME boxes commit the string immediately.
            if (sent && endInput) {
                try {
                    Thread.sleep(60);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
                JSONObject endPayload = new JSONObject()
                        .put("method", "ms.remote.control")
                        .put("params", new JSONObject().put("TypeOfRemote", "SendInputEnd"));
                socket.send(endPayload.toString());
            }

            String msg = imeActive
                    ? "Sent to TV input box"
                    : "Sent (TV native keyboard not active — use YT/Web Search below for YouTube/Netflix)";
            call.resolve(new JSObject()
                    .put("ok", sent)
                    .put("imeActive", imeActive)
                    .put("lastEvent", lastTvEvent)
                    .put("message", sent ? msg : "Text send failed"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    private ArrayList<String> resolveAppCandidates(String primaryId, JSArray extraIds, JSArray nameHints) {
        LinkedHashSet<String> candidates = new LinkedHashSet<>();

        // 1. Prefer live installed app ID returned by the TV itself via ed.installedApp.get
        if (nameHints != null && !installedAppIdsByName.isEmpty()) {
            for (int i = 0; i < nameHints.length(); i++) {
                String hint = nameHints.optString(i, "").trim().toLowerCase(Locale.ROOT);
                if (hint.isEmpty()) continue;
                for (Map.Entry<String, String> entry : installedAppIdsByName.entrySet()) {
                    if (entry.getKey().contains(hint) && !entry.getValue().isEmpty()) {
                        candidates.add(entry.getValue());
                    }
                }
            }
        }

        // 2. Explicit primary appId
        if (primaryId != null && !primaryId.trim().isEmpty()) {
            candidates.add(primaryId.trim());
        }

        // 3. Fallback appIds (e.g. 2020+ vs older Samsung Tizen firmware IDs)
        if (extraIds != null) {
            for (int i = 0; i < extraIds.length(); i++) {
                String id = extraIds.optString(i, "").trim();
                if (!id.isEmpty()) {
                    candidates.add(id);
                }
            }
        }

        return new ArrayList<>(candidates);
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String appId = call.getString("appId", "");
        JSArray appIds = call.getArray("appIds");
        JSArray nameHints = call.getArray("nameHints");
        WebSocket socket;
        String ip;
        synchronized (socketLock) {
            socket = activeSocket;
            ip = activeIp;
        }

        ArrayList<String> candidates = resolveAppCandidates(appId, appIds, nameHints);
        if (candidates.isEmpty()) {
            call.resolve(new JSObject()
                    .put("ok", false)
                    .put("message", "App ID not detected on this TV yet — use Search in TV Browser below."));
            return;
        }

        // Try Samsung Tizen REST API on port 8001 first (works reliably on 2020 FHD BASIC2)
        if (ip != null && !ip.isEmpty()) {
            OkHttpClient restClient = new OkHttpClient.Builder()
                    .connectTimeout(2500, TimeUnit.MILLISECONDS)
                    .readTimeout(2500, TimeUnit.MILLISECONDS)
                    .build();
            for (String candidate : candidates) {
                try {
                    Request req = new Request.Builder()
                            .url("http://" + ip + ":8001/api/v2/applications/" + candidate)
                            .post(RequestBody.create(new byte[0], MediaType.parse("application/json")))
                            .build();
                    try (Response resp = restClient.newCall(req).execute()) {
                        if (resp.isSuccessful()) {
                            call.resolve(new JSObject()
                                    .put("ok", true)
                                    .put("appId", candidate)
                                    .put("method", "rest")
                                    .put("message", "Launched app " + candidate));
                            return;
                        }
                    }
                } catch (Exception ignored) {
                    // Try next candidate or fall back to WebSocket
                }
            }
        }

        if (socket == null) {
            call.resolve(new JSObject().put("ok", false).put("message", "Not connected to TV."));
            return;
        }
        String fallbackId = candidates.get(0);
        try {
            JSONObject data = new JSONObject()
                    .put("action_type", "NATIVE_LAUNCH")
                    .put("appId", fallbackId);
            JSONObject params = new JSONObject()
                    .put("event", "ed.apps.launch")
                    .put("to", "host")
                    .put("data", data);
            JSONObject payload = new JSONObject()
                    .put("method", "ms.channel.emit")
                    .put("params", params);
            boolean sent = socket.send(payload.toString());
            call.resolve(new JSObject()
                    .put("ok", sent)
                    .put("appId", fallbackId)
                    .put("method", "ws")
                    .put("message", sent ? "Launching app " + fallbackId : "Launch failed"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    private boolean sendYouTubeDeepLink(WebSocket socket, String videoId) {
        if (socket == null) return false;
        try {
            JSONObject data = new JSONObject()
                    .put("appId", "111299001912")
                    .put("action_type", "DEEP_LINK")
                    .put("metaTag", "v=" + videoId);
            JSONObject params = new JSONObject()
                    .put("event", "ed.apps.launch")
                    .put("to", "host")
                    .put("data", data);
            JSONObject payload = new JSONObject()
                    .put("method", "ms.channel.emit")
                    .put("params", params);
            return socket.send(payload.toString());
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void playYouTube(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        String mode = call.getString("mode", "auto").trim().toLowerCase(Locale.ROOT);
        if (!videoId.matches("^[A-Za-z0-9_-]{11}$")) {
            call.resolve(new JSObject().put("ok", false).put("message", "Invalid YouTube video ID."));
            return;
        }

        WebSocket socket;
        String ip;
        synchronized (socketLock) {
            socket = activeSocket;
            ip = activeIp;
        }

        boolean tryDial = "auto".equals(mode) || "dial".equals(mode);
        boolean tryWs = "auto".equals(mode) || "ws_deeplink".equals(mode);

        // 1. Try DIAL POST http://<TV_IP>:8080/ws/apps/YouTube with body v=<VIDEO_ID>
        //    Opens the official Samsung YouTube TV app directly to the requested video.
        if (tryDial && ip != null && !ip.isEmpty()) {
            try {
                OkHttpClient dialClient = new OkHttpClient.Builder()
                        .connectTimeout(2500, TimeUnit.MILLISECONDS)
                        .readTimeout(3000, TimeUnit.MILLISECONDS)
                        .build();
                RequestBody body = RequestBody.create(
                        ("v=" + videoId).getBytes(StandardCharsets.UTF_8),
                        MediaType.parse("text/plain; charset=utf-8")
                );
                Request req = new Request.Builder()
                        .url("http://" + ip + ":8080/ws/apps/YouTube")
                        .post(body)
                        .build();
                try (Response resp = dialClient.newCall(req).execute()) {
                    if (resp.isSuccessful()) {
                        call.resolve(new JSObject()
                                .put("ok", true)
                                .put("method", "dial")
                                .put("videoId", videoId)
                                .put("mayNeedConfirm", true)
                                .put("message", "Sent video to YouTube app (tap OK if TV asks to play)"));
                        return;
                    }
                }
            } catch (Exception ignored) {
                // Fall through to WebSocket DEEP_LINK when DIAL port 8080 is closed/blocked
            }
        }

        // 2. Fallback: WebSocket ed.apps.launch with DEEP_LINK metaTag "v=<VIDEO_ID>"
        if (tryWs && socket != null) {
            boolean sent = sendYouTubeDeepLink(socket, videoId);
            if (sent) {
                call.resolve(new JSObject()
                        .put("ok", true)
                        .put("method", "ws_deeplink")
                        .put("videoId", videoId)
                        .put("mayNeedConfirm", true)
                        .put("message", "Launched video in YouTube app via deep link (tap OK if prompted)"));
                return;
            }
        }

        call.resolve(new JSObject()
                .put("ok", false)
                .put("method", mode)
                .put("message", socket == null
                        ? "Not connected to TV."
                        : "Could not launch YouTube video directly — try YT in Browser below."));
    }

    @PluginMethod
    public void wakeOnLan(PluginCall call) {
        String macStr = call.getString("mac", "");
        String broadcastIp = call.getString("broadcastIp", "255.255.255.255");
        try {
            String[] hex = macStr.split("[:\\-]");
            if (hex.length != 6) {
                call.resolve(new JSObject().put("ok", false)
                        .put("message", "Add TV MAC address in Settings for Wake-on-LAN."));
                return;
            }
            byte[] macBytes = new byte[6];
            for (int i = 0; i < 6; i++) {
                macBytes[i] = (byte) Integer.parseInt(hex[i], 16);
            }
            byte[] packet = new byte[102];
            for (int i = 0; i < 6; i++) packet[i] = (byte) 0xff;
            for (int i = 6; i < packet.length; i += 6) {
                System.arraycopy(macBytes, 0, packet, i, 6);
            }
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                socket.send(new DatagramPacket(packet, packet.length, InetAddress.getByName(broadcastIp), 9));
                if (!"255.255.255.255".equals(broadcastIp)) {
                    socket.send(new DatagramPacket(packet, packet.length, InetAddress.getByName("255.255.255.255"), 9));
                }
            }
            call.resolve(new JSObject().put("ok", true).put("message", "Wake-on-LAN packet sent"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }
}
