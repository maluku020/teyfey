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
}
