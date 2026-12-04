package com.golden.center;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.concurrent.Executor;

/** جسر أندرويد الأصلي لتطبيق Golden: حفظ الملفات في التنزيلات، الصلاحيات، البصمة، والإشعارات المحلية. */
@CapacitorPlugin(
    name = "GoldenNative",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }),
        @Permission(alias = "media", strings = { "android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO" })
    }
)
public class GoldenNativePlugin extends Plugin {
    private static final String CHANNEL_ID = "golden_default";

    /* ───── حفظ ملف في مجلد التنزيلات/Golden (MediaStore: بدون صلاحية تخزين على أندرويد 10+) ───── */
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String name = call.getString("name", "file");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (data == null || data.isEmpty()) { call.reject("no data"); return; }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            Uri uri;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Golden");
                uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("insert failed");
                OutputStream os = getContext().getContentResolver().openOutputStream(uri);
                if (os == null) throw new Exception("open failed");
                try { os.write(bytes); } finally { os.close(); }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Golden");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("mkdir failed");
                File f = new File(dir, name);
                FileOutputStream os = new FileOutputStream(f);
                try { os.write(bytes); } finally { os.close(); }
                uri = Uri.fromFile(f);
            }
            JSObject r = new JSObject();
            r.put("uri", uri.toString());
            r.put("path", "Download/Golden/" + name);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "save failed" : e.getMessage());
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri", ""));
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, call.getString("mime", "*/*"));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("no app");
        }
    }

    /* ───── الصلاحيات ───── */
    private boolean has(String p) {
        return ContextCompat.checkSelfPermission(getContext(), p) == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject state() {
        JSObject o = new JSObject();
        o.put("camera", has(Manifest.permission.CAMERA));
        o.put("mic", has(Manifest.permission.RECORD_AUDIO));
        o.put("location", has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION));
        o.put("notifications", Build.VERSION.SDK_INT < 33 || has("android.permission.POST_NOTIFICATIONS"));
        o.put("media", Build.VERSION.SDK_INT < 33 || has("android.permission.READ_MEDIA_IMAGES"));
        return o;
    }

    @PluginMethod
    public void permissionState(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void requestAll(PluginCall call) {
        java.util.ArrayList<String> need = new java.util.ArrayList<String>();
        if (!has(Manifest.permission.CAMERA)) need.add("camera");
        if (!has(Manifest.permission.RECORD_AUDIO)) need.add("mic");
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION) && !has(Manifest.permission.ACCESS_COARSE_LOCATION)) need.add("location");
        if (Build.VERSION.SDK_INT >= 33) {
            if (!has("android.permission.POST_NOTIFICATIONS")) need.add("notifications");
            if (!has("android.permission.READ_MEDIA_IMAGES")) need.add("media");
        }
        if (need.isEmpty()) { call.resolve(state()); return; }
        requestPermissionForAliases(need.toArray(new String[0]), call, "allPermsDone");
    }

    @PermissionCallback
    private void allPermsDone(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("settings failed");
        }
    }

    /* ───── إشعار محلي (يظهر في شريط إشعارات الهاتف) ───── */
    @PluginMethod
    public void notify(PluginCall call) {
        try {
            Context c = getContext();
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "إشعارات Golden", NotificationManager.IMPORTANCE_HIGH);
                nm.createNotificationChannel(ch);
            }
            Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
            int flags = Build.VERSION.SDK_INT >= 23 ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE) : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(c, 0, launch, flags);
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL_ID)
                .setSmallIcon(c.getApplicationInfo().icon)
                .setContentTitle(call.getString("title", "Golden"))
                .setContentText(call.getString("body", ""))
                .setStyle(new NotificationCompat.BigTextStyle().bigText(call.getString("body", "")))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi);
            nm.notify(call.getInt("id", (int) (System.currentTimeMillis() % 100000)), b.build());
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "notify failed" : e.getMessage());
        }
    }

    /* ───── البصمة (androidx.biometric مباشرة) ───── */
    @PluginMethod
    public void biometricStatus(PluginCall call) {
        JSObject o = new JSObject();
        try {
            int r = BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK);
            String s = "unknown";
            if (r == BiometricManager.BIOMETRIC_SUCCESS) s = "ok";
            else if (r == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) s = "none_enrolled";
            else if (r == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE) s = "no_hardware";
            else if (r == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE) s = "hw_unavailable";
            else if (r == BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED) s = "update_required";
            o.put("status", s);
            o.put("ok", r == BiometricManager.BIOMETRIC_SUCCESS);
        } catch (Exception e) {
            o.put("status", "error");
            o.put("ok", false);
        }
        call.resolve(o);
    }

    @PluginMethod
    public void biometricAuth(final PluginCall call) {
        final String title = call.getString("title", "Golden");
        final String sub = call.getString("subtitle", "");
        final String cancel = call.getString("cancel", "إلغاء");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    int auth = BiometricManager.Authenticators.BIOMETRIC_WEAK;
                    if (BiometricManager.from(getContext()).canAuthenticate(auth) != BiometricManager.BIOMETRIC_SUCCESS) {
                        call.reject("unavailable");
                        return;
                    }
                    Executor ex = ContextCompat.getMainExecutor(getContext());
                    BiometricPrompt prompt = new BiometricPrompt((FragmentActivity) getActivity(), ex, new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            JSObject o = new JSObject();
                            o.put("ok", true);
                            call.resolve(o);
                        }

                        @Override
                        public void onAuthenticationError(int code, CharSequence msg) {
                            call.reject(String.valueOf(msg), String.valueOf(code));
                        }
                    });
                    BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(title)
                        .setSubtitle(sub)
                        .setNegativeButtonText(cancel)
                        .setAllowedAuthenticators(auth)
                        .build();
                    prompt.authenticate(info);
                } catch (Exception e) {
                    call.reject(e.getMessage() == null ? "biometric failed" : e.getMessage());
                }
            }
        });
    }
}
