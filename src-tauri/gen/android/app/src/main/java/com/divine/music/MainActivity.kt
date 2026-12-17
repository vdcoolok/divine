package com.divine.music

import android.app.Dialog
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.updatePadding
import org.json.JSONObject
import java.net.URI

class MainActivity : TauriActivity() {
  private var immersive = false
  private var appWebView: WebView? = null
  private var authDialog: Dialog? = null
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    val root = findViewById<View>(android.R.id.content)
    root.setBackgroundColor(Color.parseColor("#0A0A0A"))
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      if (immersive) {
        view.updatePadding(0, 0, 0, 0)
      } else {
        val bars = insets.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        view.updatePadding(
          left = bars.left,
          top = bars.top,
          right = bars.right,
          bottom = bars.bottom,
        )
      }
      insets
    }
    ViewCompat.requestApplyInsets(root)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.addJavascriptInterface(
      object : Any() {
        @JavascriptInterface
        fun setImmersive(enabled: Boolean) {
          runOnUiThread {
            immersive = enabled
            applyImmersive(enabled)
          }
        }

        @JavascriptInterface
        fun loginGoogle() {
          runOnUiThread { startAuthFlow("google") }
        }

        @JavascriptInterface
        fun loginSpotify() {
          runOnUiThread { startAuthFlow("spotify") }
        }

        @JavascriptInterface
        fun logout() {
          runOnUiThread {
            try {
              val cm = CookieManager.getInstance()
              cm.removeAllCookies(null)
              cm.flush()
            } catch (_: Throwable) {
            }
          }
        }
      },
      "DivineNative",
    )
  }

  override fun onResume() {
    super.onResume()
    if (immersive) {
      applyImmersive(true)
    }
  }

  override fun onDestroy() {
    dismissAuthDialog()
    mainHandler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  private fun applyImmersive(enabled: Boolean) {
    val root = findViewById<View>(android.R.id.content) ?: return
    val controller = WindowCompat.getInsetsController(window, root)
    controller.systemBarsBehavior =
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (enabled) {
      controller.systemBarsBehavior =
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      controller.hide(WindowInsetsCompat.Type.systemBars())
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars())
    }
    ViewCompat.requestApplyInsets(root)
  }

  // --- Provider login WebView ---

  private fun dismissAuthDialog() {
    val dialog = authDialog
    authDialog = null
    if (dialog != null) {
      try {
        dialog.dismiss()
      } catch (_: Throwable) {
      }
    }
  }

  private fun startAuthFlow(provider: String) {
    dismissAuthDialog()
    try {
      val cm = CookieManager.getInstance()
      cm.setAcceptCookie(true)
      cm.removeAllCookies(null)
      cm.flush()
    } catch (_: Throwable) {
    }

    val dialog = Dialog(this)
    dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
    val web = createAuthWebView()
    val container = FrameLayout(this)
    container.setBackgroundColor(Color.parseColor("#0A0A0A"))
    container.addView(
      web,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      ),
    )
    dialog.setContentView(container)
    dialog.setCanceledOnTouchOutside(false)
    dialog.setOnKeyListener { _, keyCode, event ->
      if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
        if (web.canGoBack()) {
          web.goBack()
        } else {
          dismissAuthDialog()
        }
        true
      } else {
        false
      }
    }
    dialog.setOnDismissListener {
      mainHandler.removeCallbacksAndMessages(null)
      if (authDialog === dialog) authDialog = null
      try {
        web.destroy()
      } catch (_: Throwable) {
      }
    }
    dialog.show()
    dialog.window?.setLayout(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.MATCH_PARENT,
    )
    authDialog = dialog

    if (provider == "google") {
      setupGoogleLogin(web)
    } else {
      setupSpotifyLogin(web)
    }
  }

  private fun createAuthWebView(): WebView {
    val web = WebView(this)
    web.settings.javaScriptEnabled = true
    web.settings.domStorageEnabled = true
    web.settings.databaseEnabled = true
    web.settings.javaScriptCanOpenWindowsAutomatically = true
    web.settings.setSupportMultipleWindows(false)
    web.settings.mediaPlaybackRequiresUserGesture = false
    web.settings.useWideViewPort = true
    web.settings.loadWithOverviewMode = true
    try {
      CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
    } catch (_: Throwable) {
    }
    return web
  }

  private fun setupGoogleLogin(web: WebView) {
    var visitorData = ""
    var dataSyncId = ""
    var pollAttempts = 0
    var finished = false

    web.addJavascriptInterface(
      object : Any() {
        @JavascriptInterface
        fun onRetrieveVisitorData(value: String?) {
          if (!value.isNullOrBlank()) visitorData = value
        }

        @JavascriptInterface
        fun onRetrieveDataSyncId(value: String?) {
          if (!value.isNullOrBlank()) dataSyncId = value
        }
      },
      "Android",
    )

    fun finishWithCookies() {
      if (finished) return
      val cookies = mergeCookies(
        CookieManager.getInstance().getCookie("https://music.youtube.com"),
        CookieManager.getInstance().getCookie("https://www.youtube.com"),
        CookieManager.getInstance().getCookie("https://youtube.com"),
      )
      val hasLogin = hasCookie(cookies, "LOGIN_INFO")
      val hasSapisid = hasCookie(cookies, "SAPISID") ||
        hasCookie(cookies, "__Secure-3PAPISID") ||
        hasCookie(cookies, "__Secure-1PAPISID")
      if (!hasLogin || !hasSapisid) return
      if (visitorData.isEmpty() && pollAttempts < 4) return
      finished = true
      mainHandler.removeCallbacksAndMessages(null)
      val payload = JSONObject()
        .put("provider", "google")
        .put("cookies", cookies)
        .put("visitorData", visitorData)
        .put("dataSyncId", dataSyncId)
      dismissAuthDialog()
      sendAuthToApp(payload)
    }

    fun poll() {
      if (finished || authDialog == null) return
      pollAttempts += 1
      try {
        web.evaluateJavascript(GOOGLE_CONTEXT_SCRIPT, null)
      } catch (_: Throwable) {
      }
      finishWithCookies()
      if (!finished && pollAttempts < 20) {
        mainHandler.postDelayed({ poll() }, 1000)
      }
    }

    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        return false
      }

      @Deprecated("Deprecated in Java")
      override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
        return false
      }

      override fun onPageFinished(view: WebView, url: String?) {
        super.onPageFinished(view, url)
        val host = hostOf(url)
        if (host == "music.youtube.com" || host == "www.youtube.com" || host == "youtube.com" || host == "m.youtube.com") {
          pollAttempts = 0
          mainHandler.removeCallbacksAndMessages(null)
          mainHandler.postDelayed({ poll() }, 600)
        }
      }
    }

    web.loadUrl("https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com")
  }

  private fun setupSpotifyLogin(web: WebView) {
    var pollAttempts = 0
    var finished = false

    fun finishWithCookies(): Boolean {
      if (finished) return false
      val cm = CookieManager.getInstance()
      val cookies = mergeCookies(
        cm.getCookie("https://open.spotify.com"),
        cm.getCookie("https://accounts.spotify.com"),
      )
      val spDc = cookieValue(cookies, "sp_dc")
      if (spDc.isEmpty()) return false
      val spKey = cookieValue(cookies, "sp_key")
      finished = true
      mainHandler.removeCallbacksAndMessages(null)
      val payload = JSONObject()
        .put("provider", "spotify")
        .put("spDc", spDc)
        .put("spKey", spKey)
      dismissAuthDialog()
      sendAuthToApp(payload)
      return true
    }

    fun poll() {
      if (finished || authDialog == null) return
      pollAttempts += 1
      val url = try {
        web.url
      } catch (_: Throwable) {
        null
      }
      val host = hostOf(url)
      if (finishWithCookies()) return
      if (pollAttempts < 30) {
        mainHandler.postDelayed({ poll() }, 800)
      }
    }

    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        return false
      }

      @Deprecated("Deprecated in Java")
      override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
        return false
      }

      override fun onPageFinished(view: WebView, url: String?) {
        super.onPageFinished(view, url)
        val host = hostOf(url)
        if (host.endsWith("spotify.com")) {
          pollAttempts = 0
          mainHandler.removeCallbacksAndMessages(null)
          mainHandler.postDelayed({ poll() }, 700)
        }
      }
    }

    web.loadUrl("https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F")
  }

  private fun sendAuthToApp(payload: JSONObject) {
    val js = "window.__divineAuth && window.__divineAuth($payload);"
    runOnUiThread {
      try {
        appWebView?.evaluateJavascript(js, null)
      } catch (_: Throwable) {
      }
    }
  }

  private fun hostOf(url: String?): String {
    if (url.isNullOrBlank()) return ""
    return try {
      URI(url).host?.lowercase() ?: ""
    } catch (_: Throwable) {
      ""
    }
  }

  private fun mergeCookies(vararg raw: String?): String {
    val seen = LinkedHashMap<String, String>()
    for (chunk in raw) {
      if (chunk.isNullOrBlank()) continue
      for (part in chunk.split(';')) {
        val idx = part.indexOf('=')
        if (idx <= 0) continue
        val name = part.substring(0, idx).trim()
        val value = part.substring(idx + 1).trim()
        if (name.isEmpty() || value.isEmpty()) continue
        if (!seen.containsKey(name) || seen[name].isNullOrEmpty()) {
          seen[name] = value
        }
      }
    }
    return seen.entries.joinToString("; ") { "${it.key}=${it.value}" }
  }

  private fun cookieValue(cookies: String, name: String): String {
    for (part in cookies.split(';')) {
      val idx = part.indexOf('=')
      if (idx <= 0) continue
      if (part.substring(0, idx).trim() == name) {
        return part.substring(idx + 1).trim()
      }
    }
    return ""
  }

  private fun hasCookie(cookies: String, name: String): Boolean = cookieValue(cookies, name).isNotEmpty()

  companion object {
    private const val GOOGLE_CONTEXT_SCRIPT =
      "(function(){try{" +
        "var c=window.ytcfg;var y=window.yt&&window.yt.config_;" +
        "var v=c&&c.get&&c.get('VISITOR_DATA')||y&&y.VISITOR_DATA;" +
        "var d=c&&c.get&&c.get('DATASYNC_ID')||y&&y.DATASYNC_ID;" +
        "var s=document.querySelectorAll('script');" +
        "for(var i=0;i<s.length&&(!v||!d);i++){" +
        "var x=s[i].textContent;" +
        "if(!v){var vm=x.match(/[\"']VISITOR_DATA[\"']\\s*:\\s*[\"']([^\"']+)[\"']/);if(vm)v=vm[1]}" +
        "if(!d){var dm=x.match(/[\"'](?:DATASYNC_ID|dataSyncId)[\"']\\s*:\\s*[\"']([^\"']+)[\"']/);if(dm)d=dm[1]}" +
        "}" +
        "if(v)Android.onRetrieveVisitorData(v);if(d)Android.onRetrieveDataSyncId(d);" +
        "}catch(e){}})();"
  }
}
