package app.hollow.music;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Связь страницы плеера с телефоном: что играет, кнопки снаружи, сохранение файлов. */
@CapacitorPlugin(name = "HollowPlayer")
public class PlayerPlugin extends Plugin {

    private static final int MAX_ART = 8 * 1024 * 1024;
    private final ExecutorService pictures = Executors.newSingleThreadExecutor();
    private volatile int trackNo = 0;

    @Override
    public void load() {
        PlaybackService.listener = (action, seconds) -> {
            JSObject o = new JSObject();
            o.put("action", action);
            if (seconds >= 0) o.put("seekTime", seconds);
            notifyListeners("action", o);
        };
    }

    @Override
    protected void handleOnDestroy() {
        // Страницы больше нет, играть нечему.
        PlaybackService.listener = null;
        PlaybackService.quit();
        pictures.shutdownNow();
    }

    @PluginMethod
    public void track(PluginCall call) {
        String art = call.getString("art", "");
        int mine = ++trackNo;
        getBridge().executeOnMainThread(() -> {
            PlaybackService.track(getContext(), call.getString("title", ""), call.getString("artist", ""), call.getString("album", ""));
            call.resolve();
        });
        pictures.execute(() -> {
            Bitmap picture = art.isEmpty() ? null : picture(art);
            getBridge().executeOnMainThread(() -> { if (mine == trackNo) PlaybackService.art(picture); });
        });
    }

    @PluginMethod
    public void state(PluginCall call) {
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        long position = (long) (call.getDouble("position", 0.0) * 1000), duration = (long) (call.getDouble("duration", 0.0) * 1000);
        getBridge().executeOnMainThread(() -> {
            PlaybackService.state(getContext(), playing, position, duration);
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> { PlaybackService.quit(); call.resolve(); });
    }

    @PluginMethod
    public void awake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getBridge().executeOnMainThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void paint(PluginCall call) {
        int color = Color.parseColor(call.getString("color", "#120820"));
        getBridge().executeOnMainThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(color);
            getBridge().getWebView().setBackgroundColor(color);
            call.resolve();
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
        getBridge().executeOnMainThread(() -> {
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        });
    }

    private static Bitmap picture(String src) {
        try {
            byte[] data;
            if (src.startsWith("data:")) data = Base64.decode(src.substring(src.indexOf(',') + 1), Base64.DEFAULT);
            else if (src.startsWith("https://")) {
                HttpURLConnection c = (HttpURLConnection) new URL(src).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] part = new byte[16384];
                    for (int n; (n = in.read(part)) > 0; ) {
                        out.write(part, 0, n);
                        if (out.size() > MAX_ART) return null;
                    }
                    data = out.toByteArray();
                } finally { c.disconnect(); }
            } else return null;
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, size);
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = 1;
            while (Math.max(size.outWidth, size.outHeight) / o.inSampleSize > 1000) o.inSampleSize *= 2;
            return BitmapFactory.decodeByteArray(data, 0, data.length, o);
        } catch (Exception e) {
            return null; // без обложки покажем дьяволёнка
        }
    }

    /* ---------- «Сохранить копию в файлы»: папка «Загрузки» ---------- */

    @PluginMethod
    public void saveStart(PluginCall call) {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, call.getString("name", "track"));
        v.put(MediaStore.MediaColumns.MIME_TYPE, call.getString("type", "audio/mpeg"));
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) { call.reject("Не удалось создать файл"); return; }
        JSObject o = new JSObject();
        o.put("id", uri.toString());
        call.resolve(o);
    }

    @PluginMethod
    public void savePart(PluginCall call) {
        try (OutputStream out = getContext().getContentResolver().openOutputStream(Uri.parse(call.getString("id")), "wa")) {
            out.write(Base64.decode(call.getString("data"), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) { call.reject("Не удалось записать файл", e); }
    }

    @PluginMethod
    public void saveEnd(PluginCall call) {
        ContentResolver files = getContext().getContentResolver();
        Uri uri = Uri.parse(call.getString("id"));
        if (Boolean.TRUE.equals(call.getBoolean("ok", false))) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            files.update(uri, v, null, null);
        } else files.delete(uri, null, null);
        call.resolve();
    }
}
