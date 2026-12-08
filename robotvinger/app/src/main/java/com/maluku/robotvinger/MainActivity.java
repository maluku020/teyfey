package com.maluku.robotvinger;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Het beginscherm met de 3 stappen. */
public class MainActivity extends Activity {

    private static final int REQ_CAPTURE = 7;
    private TextView status;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);

        ScrollView scroll = new ScrollView(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        scroll.addView(box);

        TextView title = new TextView(this);
        title.setText("🤖 Robotvinger");
        title.setTextSize(28);
        box.addView(title);

        status = new TextView(this);
        status.setTextSize(17);
        status.setPadding(0, pad / 2, 0, pad / 2);
        box.addView(status);

        addButton(box, "Stap 1: Mag over andere apps", () ->
                startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName()))));
        addButton(box, "Stap 2: Robotvinger aanzetten", () ->
                startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
        addButton(box, "Stap 3: Start! ▶", this::start);

        TextView help = new TextView(this);
        help.setTextSize(15);
        help.setPadding(0, pad, 0, 0);
        help.setText(
                "Zo werkt het:\n\n"
                + "1. Druk op Stap 3. Kies 'Hele scherm' en dan 'Start'.\n\n"
                + "2. Open je spelletje. Je ziet nu een zwevend paneeltje.\n\n"
                + "3. Druk op 🎯 en tik op het ding dat de robot moet pakken. "
                + "Hij onthoudt de kleur.\n\n"
                + "4. Druk op ▶. De robot gaat jagen! ⏸ = pauze.\n\n"
                + "🐢 🚶 🐇 = hoe snel hij tikt.\n"
                + "🔍1 🔍2 🔍3 = hoe kieskeurig hij is. 1 = alleen precies die kleur. "
                + "3 = lijkt erop is ook goed.\n"
                + "▭ = trek met je vinger een vakje. Hij tikt dan steeds op een andere plek in dat vakje. "
                + "Met een kleur gekozen zoekt hij die kleur alleen in het vakje. Lang drukken op ▭ = vakje weg. "
                + "Lang drukken op 🎯 = kleur weg.\n"
                + "🚫 ⬆️ ⬇️ ⬅️ ➡️ 🔀 = vegen (scrollen). De pijl is de kant waar de vinger heen gaat. "
                + "🔀 = elke keer een andere kant. 🚫 = niet vegen. "
                + "Met vegen aan doet hij: tik-tik (snel) -> veeg -> wachten -> opnieuw. "
                + "Het wachten is elke keer anders: 🐢 10-40 sec, 🚶 5-25 sec, 🐇 2-10 sec.\n"
                + "✥ = vasthouden en slepen om het paneel te verplaatsen.\n"
                + "✖ = alles uit.\n\n"
                + "⚠️ Alleen voor spelletjes. Niet gebruiken in bank- of aandelen-apps.");
        box.addView(help);

        setContentView(scroll);

        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        updateStatus();
    }

    private void addButton(LinearLayout box, String text, Runnable action) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setOnClickListener(v -> action.run());
        box.addView(b);
    }

    private void updateStatus() {
        boolean overlay = Settings.canDrawOverlays(this);
        boolean acc = TapService.isOn();
        status.setText(
                (overlay ? "✅" : "❌") + " Mag over andere apps\n"
                + (acc ? "✅" : "❌") + " Robotvinger aan\n"
                + (HunterService.running ? "✅ Paneel draait" : "⏸ Paneel staat uit"));
    }

    private void start() {
        if (!Settings.canDrawOverlays(this)) { toast("Doe eerst stap 1"); return; }
        if (!TapService.isOn()) { toast("Doe eerst stap 2"); return; }
        if (HunterService.running) { toast("Het paneel draait al"); return; }
        MediaProjectionManager mpm =
                (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        startActivityForResult(mpm.createScreenCaptureIntent(), REQ_CAPTURE);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_CAPTURE) return;
        if (resultCode != RESULT_OK || data == null) {
            toast("Druk op 'Start' zodat de robot mag kijken");
            return;
        }
        Intent i = new Intent(this, HunterService.class)
                .putExtra("code", resultCode)
                .putExtra("data", data);
        startForegroundService(i);
        toast("Ga nu naar je spelletje!");
        moveTaskToBack(true);
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }
}
