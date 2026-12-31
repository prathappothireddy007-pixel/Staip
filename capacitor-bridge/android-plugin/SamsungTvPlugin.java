package com.smartvoice.samsungremote;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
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
import org.json.JSONObject;

/**
 * Capacitor Android plugin for Samsung Tizen TVs (e.g., UA43T5450AKXXL).
 * Connects directly over home Wi-Fi to wss://<TV_IP>:8002/api/v2/channels/samsung.remote.control
 * so no always-on PC and no paid SmartThings API plan are required.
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
        // We restrict this trust override strictly to private LAN TV IPs.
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
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .build();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String ip = call.getString("ip", "");
        int port = call.getInt("port", 8002);
        String name = call.getString("name", "SmartVoice");
        String token = call.getString("token", "");

        if (!isPrivateLanIp(ip)) {
            call.resolve(new JSObject().put("ok", false).put("message", "TV IP must be a private home LAN IP (e.g. 192.168.1.50)."));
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
                public void onFailure(WebSocket ws, Throwable t, Response response) {
                    errorRef.set("WebSocket failed: " + t.getMessage());
                    connectedKey = "";
                    activeSocket = null;
                    latch.countDown();
                }
            });

            boolean completed = latch.await(12, TimeUnit.SECONDS);
            if (!completed) {
                call.resolve(new JSObject().put("ok", false).put("message", "Timed out waiting for TV Allow popup."));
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
                call.resolve(new JSObject().put("ok", false).put("message", "Invalid MAC address format."));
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
            InetAddress addr = InetAddress.getByName(broadcastIp);
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                socket.send(new DatagramPacket(packet, packet.length, addr, 9));
            }
            call.resolve(new JSObject().put("ok", true).put("message", "Wake-on-LAN packet sent"));
        } catch (Exception e) {
            call.resolve(new JSObject().put("ok", false).put("message", e.getMessage()));
        }
    }
}
