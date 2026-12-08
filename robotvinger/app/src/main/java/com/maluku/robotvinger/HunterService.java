package com.maluku.robotvinger;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Random;

/**
 * De "ogen" + het zwevende paneel.
 * Kijkt naar het scherm, zoekt de gekozen kleur en laat TapService daar tikken.
 */
public class HunterService extends Service {

    static volatile boolean running = false;

    private static final String CHANNEL = "robotvinger";
    private static final int[] TOL = {25, 45, 70};
    private static final String[] TOL_TEXT = {"🔍1", "🔍2", "🔍3"};
    private static final String[] TOL_NAME = {"Streng: alleen precies die kleur",
            "Normaal", "Ruim: lijkt erop is ook goed"};
    private static final int[][] DELAY = {{900, 1600}, {350, 800}, {120, 300}};
    private static final String[] SPEED_TEXT = {"🐢", "🚶", "🐇"};
    private static final String[] SPEED_NAME = {"Langzaam", "Normaal", "Snel"};
    // Ritme met vegen aan: wachttijd na elke veeg (milliseconden)
    private static final int[][] PAUSE = {{10000, 40000}, {5000, 25000}, {2000, 10000}};
    private static final String[] PAUSE_NAME = {"10 tot 40 sec", "5 tot 25 sec", "2 tot 10 sec"};
    private static final String[] SCROLL_TEXT = {"🚫", "⬆️", "⬇️", "⬅️", "➡️", "🔀"};
    private static final String[] SCROLL_NAME = {
            "Vegen uit: alleen tikken",
            "Vegen: vinger gaat omhoog",
            "Vegen: vinger gaat omlaag",
            "Vegen: vinger gaat naar links",
            "Vegen: vinger gaat naar rechts",
            "Vegen: elke keer een andere kant"};

    private final Random rnd = new Random();
    private final Handler main = new Handler(Looper.getMainLooper());
    private HandlerThread thread;
    private Handler bg;

    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private Image latest;          // alleen op de bg-thread gebruiken
    private int capW, capH;

    private WindowManager wm;
    private LinearLayout panel;
    private WindowManager.LayoutParams panelParams;
    private View picker;
    private TextView swatch, playBtn, speedBtn, tolBtn, scrollBtn;
    private volatile int scrollMode = 0;
    private int phase = 0;          // hoeveel tikjes al gedaan in deze ronde
    private int tapsThisRound = 2;  // 1 of 2 tikjes, dan vegen
    private TextView boxBtn;
    private volatile boolean hasBox = false;
    private volatile int boxL, boxT, boxR, boxB;

    private volatile boolean hunting = false;
    private volatile boolean hasTarget = false;
    private volatile int targetR, targetG, targetB;
    private volatile int speed = 1;
    private volatile int tolLevel = 1;
    private volatile int panelL = -1, panelT = -1, panelR = -1, panelB = -1;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || projection != null) return START_NOT_STICKY;
        startAsForeground();

        int code = intent.getIntExtra("code", 0);
        Intent data = intent.getParcelableExtra("data");
        MediaProjectionManager mpm =
                (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        projection = (data == null) ? null : mpm.getMediaProjection(code, data);
        if (projection == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        thread = new HandlerThread("robotvinger");
        thread.start();
        bg = new Handler(thread.getLooper());

        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                main.post(() -> HunterService.this.stopSelf());
            }
        }, main);

        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        int[] s = screenSize();
        capW = s[0];
        capH = s[1];
        reader = newReader(capW, capH);
        display = projection.createVirtualDisplay("robotvinger", capW, capH, s[2],
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, bg);

        showPanel();
        running = true;
        return START_NOT_STICKY;
    }

    // ---------- melding (verplicht van Android) ----------

    private void startAsForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Robotvinger",
                NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle("Robotvinger is aan")
                .setContentText("Gebruik het zwevende paneeltje")
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(1, n);
        }
    }

    // ---------- de ogen ----------

    @SuppressWarnings("deprecation")
    private int[] screenSize() {
        DisplayMetrics dm = new DisplayMetrics();
        wm.getDefaultDisplay().getRealMetrics(dm);
        return new int[]{dm.widthPixels, dm.heightPixels, dm.densityDpi};
    }

    private ImageReader newReader(int w, int h) {
        ImageReader r = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3);
        r.setOnImageAvailableListener(rr -> {
            Image img;
            try {
                img = rr.acquireLatestImage();
            } catch (IllegalStateException e) {
                return;
            }
            if (img == null) return;
            if (latest != null) latest.close();
            latest = img;
        }, bg);
        return r;
    }

    /** Als je telefoon draait (staand/liggend), passen de ogen zich aan. */
    private void ensureSize() {
        int[] s = screenSize();
        if (s[0] == capW && s[1] == capH) return;
        capW = s[0];
        capH = s[1];
        if (latest != null) {
            latest.close();
            latest = null;
        }
        ImageReader old = reader;
        reader = newReader(capW, capH);
        display.resize(capW, capH, s[2]);
        display.setSurface(reader.getSurface());
        old.close();
    }

    private final Runnable step = new Runnable() {
        @Override
        public void run() {
            if (!hunting) return;
            long next;
            try {
                next = scrollMode != 0 ? rhythmStep() : simpleStep();
            } catch (Exception e) {
                next = 1000;
            }
            if (hunting) bg.postDelayed(this, next);
        }
    };

    private boolean fingerReady() {
        if (TapService.isOn()) return true;
        main.post(() -> {
            toast("Robotvinger staat uit bij Toegankelijkheid");
            setHunting(false);
        });
        return false;
    }

    private float[] nextSpot() {
        return hasTarget ? findTarget(latest) : (hasBox ? randomInBox() : null);
    }

    /** Zonder vegen: gewoon tikken, tikken, tikken. Geeft terug hoe lang te wachten. */
    private long simpleStep() {
        ensureSize();
        if (!fingerReady()) return 1000;
        float[] pos = nextSpot();
        if (pos != null) TapService.tap(pos[0], pos[1]);
        int[] d = DELAY[speed];
        return d[0] + rnd.nextInt(d[1] - d[0] + 1);
    }

    /** Met vegen aan: tik-tik (snel) -> veeg -> lang wachten (elke keer anders). */
    private long rhythmStep() {
        ensureSize();
        if (!fingerReady()) return 1000;
        if (phase < tapsThisRound) {
            float[] pos = nextSpot();
            if (pos != null) TapService.tap(pos[0], pos[1]);
            phase++;
            if (phase < tapsThisRound) return 120 + rnd.nextInt(230); // snel het 2e tikje
            return 350 + rnd.nextInt(450);                            // heel kort, dan vegen
        }
        doScroll();
        phase = 0;
        tapsThisRound = rnd.nextInt(100) < 75 ? 2 : 1; // meestal 2, soms 1
        int[] p = PAUSE[speed];
        return p[0] + rnd.nextInt(p[1] - p[0] + 1);
    }

    private void doScroll() {
        int w = capW, h = capH;
        int dir = scrollMode == 5 ? 1 + rnd.nextInt(4) : scrollMode;
        float cx = w / 2f + rnd.nextInt(Math.max(1, w / 3)) - w / 6f;
        float cy = h / 2f + rnd.nextInt(Math.max(1, h / 4)) - h / 8f;
        float distV = h * (0.25f + rnd.nextFloat() * 0.2f);
        float distH = w * (0.30f + rnd.nextFloat() * 0.2f);
        float x1 = cx, y1 = cy, x2 = cx, y2 = cy;
        switch (dir) {
            case 1: y1 = cy + distV / 2; y2 = cy - distV / 2; break; // omhoog
            case 2: y1 = cy - distV / 2; y2 = cy + distV / 2; break; // omlaag
            case 3: x1 = cx + distH / 2; x2 = cx - distH / 2; break; // links
            case 4: x1 = cx - distH / 2; x2 = cx + distH / 2; break; // rechts
        }
        x2 += rnd.nextInt(31) - 15;
        y2 += rnd.nextInt(31) - 15;
        TapService.swipe(x1, y1, x2, y2);
    }

    /** Een willekeurige plek binnen het vakje, nooit steeds dezelfde. */
    private float[] randomInBox() {
        int w = boxR - boxL, h = boxB - boxT;
        float mx = w * 0.06f, my = h * 0.06f;
        float x = boxL + mx + rnd.nextFloat() * Math.max(1, w - 2 * mx);
        float y = boxT + my + rnd.nextFloat() * Math.max(1, h - 2 * my);
        return new float[]{x, y};
    }

    /** Zoekt de gekozen kleur. Geeft de plek terug, of null als hij niks ziet. */
    private float[] findTarget(Image img) {
        if (img == null) return null;
        Image.Plane p = img.getPlanes()[0];
        ByteBuffer buf = p.getBuffer();
        int ps = p.getPixelStride();
        int rs = p.getRowStride();
        int w = img.getWidth();
        int h = img.getHeight();
        int limit = buf.limit();
        int tol = TOL[tolLevel];
        int tr = targetR, tg = targetG, tb = targetB;
        int pl = panelL, pt = panelT, pr = panelR, pb = panelB;

        // 1. Zoek overal op het scherm naar de kleur (elke 6 pixels kijken)
        // Is er een vakje? Dan alleen binnen het vakje zoeken.
        int x0 = 0, x1 = w, y0 = 0, y1 = h;
        if (hasBox) {
            x0 = Math.max(0, boxL);
            x1 = Math.min(w, boxR);
            y0 = Math.max(0, boxT);
            y1 = Math.min(h, boxB);
        }
        ArrayList<int[]> hits = new ArrayList<>();
        for (int y = y0; y < y1; y += 6) {
            int row = y * rs;
            for (int x = x0; x < x1; x += 6) {
                if (x >= pl && x <= pr && y >= pt && y <= pb) continue; // niet op het paneel
                int i = row + x * ps;
                if (i + 2 >= limit) continue;
                int r = buf.get(i) & 0xFF;
                int g = buf.get(i + 1) & 0xFF;
                int b = buf.get(i + 2) & 0xFF;
                if (Math.abs(r - tr) <= tol && Math.abs(g - tg) <= tol && Math.abs(b - tb) <= tol) {
                    hits.add(new int[]{x, y});
                }
            }
        }
        if (hits.isEmpty()) return null;

        // 2. Kies er willekeurig eentje en tik in het midden van dat ding
        int[] seed = hits.get(rnd.nextInt(hits.size()));
        long sx = 0, sy = 0;
        int n = 0;
        int rad = 70;
        for (int[] q : hits) {
            if (Math.abs(q[0] - seed[0]) <= rad && Math.abs(q[1] - seed[1]) <= rad) {
                sx += q[0];
                sy += q[1];
                n++;
            }
        }
        float tx = sx / (float) n + rnd.nextInt(7) - 3;
        float ty = sy / (float) n + rnd.nextInt(7) - 3;
        return new float[]{tx, ty};
    }

    private void pickColorAt(int x, int y) {
        ensureSize();
        Image img = latest;
        if (img == null) {
            main.post(() -> toast("Nog geen beeld. Probeer opnieuw."));
            return;
        }
        int w = img.getWidth(), h = img.getHeight();
        Image.Plane p = img.getPlanes()[0];
        ByteBuffer buf = p.getBuffer();
        int rs = p.getRowStride(), ps = p.getPixelStride();
        long r = 0, g = 0, b = 0;
        int n = 0;
        for (int dy = -2; dy <= 2; dy++) {
            for (int dx = -2; dx <= 2; dx++) {
                int xx = Math.min(w - 1, Math.max(0, x + dx));
                int yy = Math.min(h - 1, Math.max(0, y + dy));
                int i = yy * rs + xx * ps;
                if (i + 2 >= buf.limit()) continue;
                r += buf.get(i) & 0xFF;
                g += buf.get(i + 1) & 0xFF;
                b += buf.get(i + 2) & 0xFF;
                n++;
            }
        }
        if (n == 0) return;
        targetR = (int) (r / n);
        targetG = (int) (g / n);
        targetB = (int) (b / n);
        hasTarget = true;
        final int color = Color.rgb(targetR, targetG, targetB);
        main.post(() -> {
            setSwatch(color);
            toast("Kleur onthouden! Druk op ▶");
        });
    }

    // ---------- het zwevende paneel ----------

    private void showPanel() {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bgd = new GradientDrawable();
        bgd.setColor(0xDD222222);
        bgd.setCornerRadius(dp(14));
        panel.setBackground(bgd);
        panel.setPadding(dp(6), dp(6), dp(6), dp(6));

        TextView handle = button("✥");
        swatch = button("🎯");
        playBtn = button("▶");
        speedBtn = button(SPEED_TEXT[speed]);
        tolBtn = button(TOL_TEXT[tolLevel]);
        tolBtn.setTextSize(16);
        boxBtn = button("▭");
        scrollBtn = button(SCROLL_TEXT[scrollMode]);
        TextView closeBtn = button("✖");

        boxBtn.setOnClickListener(v -> startBox());
        boxBtn.setOnLongClickListener(v -> {
            hasBox = false;
            boxBtn.setText("▭");
            toast("Vakje weg");
            return true;
        });
        swatch.setOnLongClickListener(v -> {
            hasTarget = false;
            swatch.setBackground(null);
            swatch.setText("🎯");
            toast("Kleur weg");
            return true;
        });

        scrollBtn.setOnClickListener(v -> {
            scrollMode = (scrollMode + 1) % SCROLL_TEXT.length;
            scrollBtn.setText(SCROLL_TEXT[scrollMode]);
            toast(SCROLL_NAME[scrollMode]);
        });

        swatch.setOnClickListener(v -> startPick());
        playBtn.setOnClickListener(v -> setHunting(!hunting));
        speedBtn.setOnClickListener(v -> {
            speed = (speed + 1) % 3;
            speedBtn.setText(SPEED_TEXT[speed]);
            toast("Snelheid: " + SPEED_NAME[speed]
                    + (scrollMode != 0 ? " (wachten na vegen: " + PAUSE_NAME[speed] + ")" : ""));
        });
        tolBtn.setOnClickListener(v -> {
            tolLevel = (tolLevel + 1) % 3;
            tolBtn.setText(TOL_TEXT[tolLevel]);
            toast(TOL_NAME[tolLevel]);
        });
        closeBtn.setOnClickListener(v -> stopSelf());

        handle.setOnTouchListener(new View.OnTouchListener() {
            float startX, startY;
            int origX, origY;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = e.getRawX();
                        startY = e.getRawY();
                        origX = panelParams.x;
                        origY = panelParams.y;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        panelParams.x = origX + (int) (e.getRawX() - startX);
                        panelParams.y = origY + (int) (e.getRawY() - startY);
                        wm.updateViewLayout(panel, panelParams);
                        return true;
                    case MotionEvent.ACTION_UP:
                        updatePanelBounds();
                        return true;
                }
                return false;
            }
        });

        panelParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        panelParams.gravity = Gravity.TOP | Gravity.START;
        panelParams.x = dp(8);
        panelParams.y = dp(120);
        wm.addView(panel, panelParams);
        updatePanelBounds();
    }

    private TextView button(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(20);
        t.setTextColor(Color.WHITE);
        t.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(48), dp(48));
        lp.setMargins(0, dp(2), 0, dp(2));
        t.setLayoutParams(lp);
        panel.addView(t);
        return t;
    }

    private void updatePanelBounds() {
        panel.post(() -> {
            if (panel == null) return;
            int[] loc = new int[2];
            panel.getLocationOnScreen(loc);
            int m = dp(10);
            panelL = loc[0] - m;
            panelT = loc[1] - m;
            panelR = loc[0] + panel.getWidth() + m;
            panelB = loc[1] + panel.getHeight() + m;
        });
    }

    private void setSwatch(int color) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(color);
        d.setStroke(dp(2), Color.WHITE);
        swatch.setBackground(d);
        swatch.setText("");
    }

    private void setHunting(boolean on) {
        if (on && !hasTarget && !hasBox && scrollMode == 0) {
            toast("Kies eerst een kleur 🎯, een vakje ▭ of vegen");
            return;
        }
        if (on && !TapService.isOn()) {
            toast("Zet eerst Robotvinger aan bij Toegankelijkheid");
            return;
        }
        hunting = on;
        phase = 0;
        tapsThisRound = 2;
        playBtn.setText(on ? "⏸" : "▶");
        bg.removeCallbacks(step);
        if (on) bg.postDelayed(step, 600);
    }

    private void startPick() {
        if (picker != null) return;
        setHunting(false);
        toast("Tik nu op het ding dat de robot moet zoeken");
        picker = new View(this);
        picker.setBackgroundColor(Color.TRANSPARENT);
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        picker.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_UP) {
                final int x = (int) e.getRawX();
                final int y = (int) e.getRawY();
                removePicker();
                bg.post(() -> pickColorAt(x, y));
            }
            return true;
        });
        wm.addView(picker, lp);
    }

    private void startBox() {
        if (picker != null) return;
        setHunting(false);
        toast("Trek met je vinger een vakje");
        picker = new BoxPicker();
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        wm.addView(picker, lp);
    }

    /** Scherm waarop je met je vinger een vakje trekt. */
    private class BoxPicker extends View {
        private float sx, sy, ex, ey;
        private boolean drawing = false;
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fill = new Paint();

        BoxPicker() {
            super(HunterService.this);
            setBackgroundColor(0x33000000);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(dp(3));
            stroke.setColor(0xFF00E5FF);
            fill.setColor(0x4400E5FF);
        }

        @Override
        protected void onDraw(Canvas c) {
            super.onDraw(c);
            if (!drawing) return;
            float l = Math.min(sx, ex), t = Math.min(sy, ey);
            float r = Math.max(sx, ex), b = Math.max(sy, ey);
            c.drawRect(l, t, r, b, fill);
            c.drawRect(l, t, r, b, stroke);
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    sx = ex = e.getX();
                    sy = ey = e.getY();
                    drawing = true;
                    invalidate();
                    return true;
                case MotionEvent.ACTION_MOVE:
                    ex = e.getX();
                    ey = e.getY();
                    invalidate();
                    return true;
                case MotionEvent.ACTION_UP:
                    ex = e.getX();
                    ey = e.getY();
                    // van "plek in dit scherm" naar "plek op de telefoon"
                    float offX = e.getRawX() - e.getX();
                    float offY = e.getRawY() - e.getY();
                    int l = (int) (Math.min(sx, ex) + offX);
                    int t = (int) (Math.min(sy, ey) + offY);
                    int r = (int) (Math.max(sx, ex) + offX);
                    int b = (int) (Math.max(sy, ey) + offY);
                    removePicker();
                    if (r - l < dp(20) || b - t < dp(20)) {
                        toast("Vakje te klein. Druk op ▭ en probeer opnieuw");
                    } else {
                        boxL = l;
                        boxT = t;
                        boxR = r;
                        boxB = b;
                        hasBox = true;
                        boxBtn.setText("▣");
                        toast("Vakje onthouden! Druk op ▶");
                    }
                    return true;
            }
            return super.onTouchEvent(e);
        }
    }

    private void removePicker() {
        if (picker == null) return;
        try {
            wm.removeView(picker);
        } catch (Exception ignored) {
        }
        picker = null;
    }

    // ---------- opruimen ----------

    @Override
    public void onDestroy() {
        running = false;
        hunting = false;
        if (bg != null) bg.removeCallbacksAndMessages(null);
        removePicker();
        if (panel != null) {
            try {
                wm.removeView(panel);
            } catch (Exception ignored) {
            }
            panel = null;
        }
        if (display != null) {
            display.release();
            display = null;
        }
        MediaProjection p = projection;
        projection = null;
        if (p != null) {
            try {
                p.stop();
            } catch (Exception ignored) {
            }
        }
        if (thread != null) {
            final ImageReader r = reader;
            bg.post(() -> {
                if (latest != null) {
                    latest.close();
                    latest = null;
                }
                if (r != null) r.close();
            });
            thread.quitSafely();
        }
        super.onDestroy();
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
