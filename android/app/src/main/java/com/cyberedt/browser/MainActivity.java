package com.cyberedt.browser;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

import java.util.Collections;
import java.util.concurrent.Executors;

/** A mobile-native counterpart to the desktop CyberEDT shell. */
public final class MainActivity extends AppCompatActivity {
    private static final String HOME = "https://duckduckgo.com/";
    private WebView webView;
    private EditText addressBar;
    private TextView ghostButton;
    private boolean ghostEnabled = false;

    @Override public void onCreate(@Nullable Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(9, 11, 18));
        setContentView(createContent());
        configureWebView();
        webView.loadUrl(HOME);
    }

    private View createContent() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(9, 11, 18));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(12), dp(10), dp(12), dp(10));
        header.setBackgroundColor(Color.rgb(15, 18, 30));

        TextView brand = label("CYBER EDT", 14, Color.rgb(55, 232, 176));
        brand.setTypeface(null, 1);
        header.addView(brand, new LinearLayout.LayoutParams(dp(94), -2));

        addressBar = new EditText(this);
        addressBar.setSingleLine(true);
        addressBar.setTextColor(Color.WHITE);
        addressBar.setTextSize(15);
        addressBar.setHintTextColor(Color.rgb(130, 140, 162));
        addressBar.setHint("Search or enter address");
        addressBar.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressBar.setBackgroundColor(Color.rgb(29, 34, 48));
        addressBar.setPadding(dp(14), 0, dp(14), 0);
        addressBar.setOnEditorActionListener((v, action, event) -> { navigate(addressBar.getText().toString()); return true; });
        header.addView(addressBar, new LinearLayout.LayoutParams(0, dp(46), 1));

        ghostButton = label("GHOST", 12, Color.rgb(9, 11, 18));
        ghostButton.setGravity(Gravity.CENTER);
        ghostButton.setTypeface(null, 1);
        ghostButton.setBackgroundColor(Color.rgb(55, 232, 176));
        ghostButton.setPadding(dp(12), 0, dp(12), 0);
        ghostButton.setOnClickListener(v -> toggleGhost());
        LinearLayout.LayoutParams ghostParams = new LinearLayout.LayoutParams(dp(82), dp(40));
        ghostParams.setMarginStart(dp(8));
        header.addView(ghostButton, ghostParams);
        root.addView(header, new LinearLayout.LayoutParams(-1, -2));

        webView = new WebView(this);
        root.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1));
        return root;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString() + " CyberEDT/1.0");
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                view.loadUrl(request.getUrl().toString());
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) { addressBar.setText(url); }
        });
    }

    private void navigate(String raw) {
        String value = raw.trim();
        if (value.isEmpty()) return;
        if (!value.contains("://") && value.contains(".")) value = "https://" + value;
        if (!value.contains("://")) value = "https://duckduckgo.com/?q=" + Uri.encode(value);
        webView.loadUrl(value);
    }

    private void toggleGhost() {
        ghostEnabled = !ghostEnabled;
        if (ghostEnabled) {
            startBundledTor();
            applyTorProxy();
            ghostButton.setText("GHOST ON");
            ghostButton.setBackgroundColor(Color.rgb(181, 104, 255));
            webView.clearCache(true);
            Toast.makeText(this, "Ghost mode is establishing a Tor circuit", Toast.LENGTH_SHORT).show();
        } else {
            clearTorProxy();
            ghostButton.setText("GHOST");
            ghostButton.setBackgroundColor(Color.rgb(55, 232, 176));
        }
    }

    private void startBundledTor() {
        // tor-android ships its own architecture-specific native Tor runtime.
        // The actual service class has changed across releases, so this keeps the
        // app compatible while requiring no external Orbot installation.
        for (String service : new String[]{
                "org.torproject.jni.TorService",
                "org.torproject.android.service.TorService",
                "info.guardianproject.tor.TorService"}) {
            try {
                startService(new Intent(this, Class.forName(service)));
                return;
            } catch (ClassNotFoundException ignored) { }
        }
    }

    private void applyTorProxy() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return;
        ProxyConfig config = new ProxyConfig.Builder()
                .addProxyRule("socks5://127.0.0.1:9050")
                .build();
        ProxyController.getInstance().setProxyOverride(config, Executors.newSingleThreadExecutor(), () -> { });
    }

    private void clearTorProxy() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            ProxyController.getInstance().clearProxyOverride(Executors.newSingleThreadExecutor(), () -> { });
        }
    }

    private TextView label(String value, int size, int color) {
        TextView text = new TextView(this); text.setText(value); text.setTextSize(size); text.setTextColor(color); return text;
    }
    private int dp(int value) { return (int) (value * getResources().getDisplayMetrics().density); }
}
