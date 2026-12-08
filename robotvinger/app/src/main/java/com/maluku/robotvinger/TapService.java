package com.maluku.robotvinger;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.graphics.Path;
import android.view.accessibility.AccessibilityEvent;

import java.util.Random;

/** De "vinger": tikt op een plek op het scherm. */
public class TapService extends AccessibilityService {

    private static volatile TapService instance;
    private final Random rnd = new Random();

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) { }

    @Override
    public void onInterrupt() { }

    static boolean isOn() {
        return instance != null;
    }

    static void tap(float x, float y) {
        TapService s = instance;
        if (s == null) return;
        Path path = new Path();
        path.moveTo(Math.max(0, x), Math.max(0, y));
        long duration = 35 + s.rnd.nextInt(60); // als een echte vinger: nooit precies even lang
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, duration))
                .build();
        s.dispatchGesture(gesture, null, null);
    }

    /** Vegen: vinger van (x1,y1) naar (x2,y2), met een klein bochtje zoals een echte duim. */
    static void swipe(float x1, float y1, float x2, float y2) {
        TapService s = instance;
        if (s == null) return;
        Path path = new Path();
        path.moveTo(Math.max(0, x1), Math.max(0, y1));
        float midX = (x1 + x2) / 2f + s.rnd.nextInt(41) - 20;
        float midY = (y1 + y2) / 2f + s.rnd.nextInt(41) - 20;
        path.quadTo(Math.max(0, midX), Math.max(0, midY), Math.max(0, x2), Math.max(0, y2));
        long duration = 250 + s.rnd.nextInt(250);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, duration))
                .build();
        s.dispatchGesture(gesture, null, null);
    }
}
