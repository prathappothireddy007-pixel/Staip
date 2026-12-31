package com.smartvoice.samsungremote;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Capacitor Android plugin for Samsung Tizen TVs (UA43T5450AKXXL).
 * 1. Direct local Wi-Fi WebSocket: wss://<TV_IP>:8002/api/v2/channels/samsung.remote.control
 *    (no IR blaster, no always-on PC, no paid SmartThings API).
 * 2. Wake-on-LAN UDP magic packets.
 * 3. Native Android voice recognition (en-IN & te-IN Telugu) via Google RecognizerIntent.
 */
@CapacitorPlugin(name = "SamsungTv")
public class SamsungTvPlugin extends Plugin {
    private WebSocket activeSocket;
    private String connectedKey = "";

    private static boolean isPrivateLanIp(String host) {
        return host.startsWith("192.168.")
                || host.startsWith("10.")
                || host.matches("^172\\.(1[6-9]|2\\d|3[0-1])\\..*");
    }

    private OkHttpClient buildLanClient(String expectedHost) throws Exception {
        // Samsung Tizen TVs serve a self-signed TLS cert on port 8002.
        // Restrict this trust manager strictly to private LAN TV IPs.
        TrustManager[] lanTrust = new TrustManager[]{
                new X509TrustManager() {
                    @Override public void checkClientTrusted(X509Certificate[] chain, String authType) {}
                    @Override public void checkServerTrusted(X509Certificate[] chain, String authType) {}
                    @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                }
        };
        SSLContext ssl = SSLContext.getInstance("TLS");
        ssl.init(null, lanTrust, new SecureRandom());

        return new OkHttpClient.Builder()
                .sslSocketFactory(ssl.getSocketFactory(), (X509TrustManager) lanTrust[0])
                .hostnameVerifier((hostname, session) -> hostname.equals(expectedHost) && isPrivateLanIp(hostname))
                .connectTimeout(6, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .build();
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
        String ip = call.getString("ip", "");
        int port = call.getInt("port", 8002);
        String name = call.getString("name", "SmartVoice");
        String token = call.getString("token", "");

        if (!isPrivateLanIp(ip)) {
            call.resolve(new JSObject().put("ok", false)
                    .put("message", "TV IP must be a private home Wi-Fi IP (e.g. 192.168.55.104)."));
            return;
        }

        String connectionSignature = ip + ":" + port + ":" + token;
        if (activeSocket != null && connectionSignature.equals(connectedKey)) {
            call.resolve(new JSObject().put("ok", true).put("token", token).put("message", "Already connected"));
            return;
        }

        try {
            if (activeSocket != null) {
                activeSocket.close(1000, "Reconnect");
                activeSocket = null;
            }

            String encodedName = Base64.encodeToString(name.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            String url = "wss://" + ip + ":" + port + "/api/v2/channels/samsung.remote.control?name="
                    + URLEncoder.encode(encodedName, "UTF-8")
                    + (token != null && !token.isEmpty() ? "&token=" + URLEncoder.encode(token, "UTF-8") : "");

            OkHttpClient client = buildLanClient(ip);
            CountDownLatch latch = new CountDownLatch(1);
            AtomicReference<String> receivedToken = new AtomicReference<>(token == null ? "" : token);
            AtomicReference<String> errorRef = new AtomicReference<>(null);

            Request request = new Request.Builder().url(url).build();
            activeSocket = client.newWebSocket(request, new WebSocketListener() {
                @Override
                public void onMessage(WebSocket ws, String text) {
                    try {
                        JSONObject json = new JSONObject(text);
                        String event = json.optString("event", "");
                        if ("ms.channel.connect".equals(event)) {
                            JSONObject data = json.optJSONObject("data");
                            if (data != null && data.has("token")) {
                                receivedToken.set(data.optString("token", ""));
                            }
                            connectedKey = ip + ":" + port + ":" + receivedToken.get();
                            latch.countDown();
                        } else if ("ms.channel.unauthorized".equals(event)) {
                            errorRef.set("TV denied pairing. Select Allow on the Samsung TV popup.");
                            latch.countDown();
                        }
                    } catch (Exception e) {
                        errorRef.set("Invalid TV response: " + e.getMessage());
                        latch.countDown();
                    }
                }

                @Override
                public void onClosed(WebSocket ws, int code, String reason) {
                    connectedKey = "";
                    activeSocket = null;
                }

                @Override
                public void onFailure(WebSocket ws, Throwable t, Response response) {
                    errorRef.set("Could not reach TV at " + ip + ":" + port + " (" + t.getMessage() + ")");
                    connectedKey = "";
                    activeSocket = null;
                    latch.countDown();
                }
            });

            boolean completed = latch.await(15, TimeUnit.SECONDS);
            if (!completed) {
                call.resolve(new JSObject().put("ok", false)
                        .put("message", "Timed out waiting for Allow popup on TV (" + ip + ")."));
                return;
            }
            if (errorRef.get() != null) {
                call.resolve(new JSObject().put("ok", false).put("message", errorRef.get()));
                return;
            }

            call.resolve(new JSObject()
                    .put("ok", true)
                    .put("token", receivedToken.get())
                    .put("message", "Paired with Samsung TV"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void sendKey(PluginCall call) {
        String key = call.getString("key", "");
        if (activeSocket == null) {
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
            boolean sent = activeSocket.send(payload.toString());
            call.resolve(new JSObject().put("ok", sent).put("message", sent ? "Sent " + key : "Send failed"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String appId = call.getString("appId", "");
        if (activeSocket == null) {
            call.resolve(new JSObject().put("ok", false).put("message", "Not connected to TV."));
            return;
        }
        try {
            JSONObject data = new JSONObject()
                    .put("action_type", "NATIVE_LAUNCH")
                    .put("appId", appId);
            JSONObject params = new JSONObject()
                    .put("event", "ed.apps.launch")
                    .put("to", "host")
                    .put("data", data);
            JSONObject payload = new JSONObject()
                    .put("method", "ms.channel.emit")
                    .put("params", params);
            boolean sent = activeSocket.send(payload.toString());
            call.resolve(new JSObject().put("ok", sent).put("message", sent ? "Launching app " + appId : "Launch failed"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }

    @PluginMethod
    public void wakeOnLan(PluginCall call) {
        String macStr = call.getString("mac", "");
        String broadcastIp = call.getString("broadcastIp", "255.255.255.255");
        try {
            String[] hex = macStr.split("[:\\-]");
            if (hex.length != 6) {
                call.resolve(new JSObject().put("ok", false)
                        .put("message", "Add TV MAC address in Settings to use Wake-on-LAN."));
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
