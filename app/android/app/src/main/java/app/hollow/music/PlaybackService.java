package app.hollow.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

/**
 * Держит приложение живым, пока играет музыка, и показывает плеер в шторке и на экране блокировки.
 * Сам звук играет страница. Все методы вызываются в главном потоке.
 */
public class PlaybackService extends Service {

    interface Listener { void act(String action, double seconds); }

    static Listener listener;

    private static final String CHANNEL = "player";
    private static final int ID = 1;
    private static final long KEEP_PAUSED_MS = 10 * 60_000;

    private static PlaybackService running;
    private static boolean starting;
    private static String title = "", artist = "", album = "";
    private static Bitmap art;
    private static boolean playing;
    private static long position, duration, at;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private MediaSession session;
    private PowerManager.WakeLock cpu;
    private Bitmap ghost;

    /* ---------- Вызовы от плеера ---------- */

    static void track(Context c, String newTitle, String newArtist, String newAlbum) {
        title = newTitle;
        artist = newArtist;
        album = newAlbum;
        if (running != null) running.show();
    }

    static void art(Bitmap picture) {
        art = picture;
        if (running != null) running.show();
    }

    static void state(Context c, boolean nowPlaying, long ms, long total) {
        playing = nowPlaying;
        position = ms;
        duration = total;
        at = SystemClock.elapsedRealtime();
        if (running != null) running.show();
        else if (playing && !starting) {
            try {
                c.startForegroundService(new Intent(c, PlaybackService.class));
                starting = true;
            } catch (IllegalStateException e) {
                // Android не даёт начать службу из фона. Начнём, когда приложение откроют.
                Log.w("Hollow", "Служба не запустилась", e);
            }
        }
    }

    static void quit() {
        playing = false;
        if (running != null) running.stopSelf();
    }

    /* ---------- Служба ---------- */

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        starting = false;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Плеер", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        cpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hollow:player");
        cpu.setReferenceCounted(false);
        ghost = BitmapFactory.decodeResource(getResources(), R.drawable.ghost);
        session = new MediaSession(this, "Hollow");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { act("play"); }
            @Override public void onPause() { act("pause"); }
            @Override public void onStop() { act("pause"); }
            @Override public void onSkipToNext() { act("nexttrack"); }
            @Override public void onSkipToPrevious() { act("previoustrack"); }
            @Override public void onSeekTo(long ms) { if (listener != null) listener.act("seekto", ms / 1000.0); }
        });
        session.setActive(true);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        show();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) act(intent.getAction());
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent intent) { stopSelf(); }

    @Override
    public void onDestroy() {
        running = null;
        starting = false;
        clock.removeCallbacksAndMessages(null);
        unregisterReceiver(unplugged);
        session.release();
        cpu.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    // Выдернули наушники: музыка не должна заиграть вслух.
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { act("pause"); }
    };

    private static void act(String action) { if (listener != null) listener.act(action, -1); }

    private final Runnable rest = this::stopSelf;

    private void show() {
        Bitmap cover = art != null ? art : ghost;
        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration > 0 ? duration : -1)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position, playing ? 1f : 0f, at)
            .build());
        startForeground(ID, notification(cover), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        clock.removeCallbacks(rest);
        if (playing) cpu.acquire(30 * 60_000L);
        else {
            // Между треками процессор не должен уснуть, поэтому отпускаем его не сразу.
            cpu.acquire(60_000L);
            clock.postDelayed(rest, KEEP_PAUSED_MS);
        }
    }

    private Notification notification(Bitmap cover) {
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setLargeIcon(cover)
            .setContentTitle(title)
            .setContentText(artist)
            .setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(playing)
            .setShowWhen(false)
            .addAction(button(android.R.drawable.ic_media_previous, "Предыдущий", "previoustrack"))
            .addAction(playing ? button(android.R.drawable.ic_media_pause, "Пауза", "pause") : button(android.R.drawable.ic_media_play, "Играть", "play"))
            .addAction(button(android.R.drawable.ic_media_next, "Следующий", "nexttrack"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private Notification.Action button(int icon, String label, String action) {
        PendingIntent press = PendingIntent.getService(this, 0, new Intent(this, PlaybackService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, press).build();
    }
}
