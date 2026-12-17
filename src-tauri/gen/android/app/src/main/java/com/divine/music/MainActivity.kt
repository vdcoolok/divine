package com.divine.music

import android.app.Dialog
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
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
  private var authPoll: Runnable? = null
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
        fun finishLogin() {
          runOnUiThread { dismissAuthDialog() }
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
    authPoll?.let { mainHandler.removeCallbacks(it) }
    authPoll = null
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
      CookieManager.getInstance().setAcceptCookie(true)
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
      authPoll?.let { mainHandler.removeCallbacks(it) }
      authPoll = null
      if (authDialog === dialog) authDialog = null
      try {
        web.stopLoading()
        web.destroy()
      } catch (_: Throwable) {
      }
    }
    dialog.show()
    dialog.window?.let { w ->
      w.setBackgroundDrawable(ColorDrawable(Color.parseColor("#0A0A0A")))
      w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
      w.addFlags(
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
          WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
      )
      WindowCompat.setDecorFitsSystemWindows(w, false)
      val controller = WindowCompat.getInsetsController(w, w.decorView)
      controller.systemBarsBehavior =
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      controller.hide(WindowInsetsCompat.Type.systemBars())
    }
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
    // Google blocks embedded WebView sign-in when the UA carries the "; wv" marker.
    val defaultUa = web.settings.userAgentString ?: ""
    if (defaultUa.isNotEmpty()) {
      web.settings.userAgentString = defaultUa
        .replace("; wv", "")
        .replace("Version/4.0 ", "")
    }
    try {
      CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
    } catch (_: Throwable) {
    }
    web.webChromeClient = object : WebChromeClient() {
      override fun onConsoleMessage(message: ConsoleMessage?): Boolean {
        if (message != null) {
          Log.d("DivineAuth", "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
        }
        return false
      }
    }
    return web
  }

  private fun setupGoogleLogin(web: WebView) {
    var visitorData = ""
    var dataSyncId = ""
    var finishing = false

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
      "DivineAuthBridge",
    )

    fun collectCookies(): String {
      val cm = CookieManager.getInstance()
      return mergeCookies(
        cm.getCookie("https://music.youtube.com"),
        cm.getCookie("https://www.youtube.com"),
        cm.getCookie("https://youtube.com"),
        cm.getCookie("https://m.youtube.com"),
        cm.getCookie("https://accounts.google.com"),
      )
    }

    fun hasGoogleSession(cookies: String): Boolean {
      val hasLogin = hasCookie(cookies, "LOGIN_INFO")
      val hasSapisid = hasCookie(cookies, "SAPISID") ||
        hasCookie(cookies, "__Secure-3PAPISID") ||
        hasCookie(cookies, "__Secure-1PAPISID")
      return hasLogin && hasSapisid
    }

    fun submitSession() {
      if (finishing || authDialog == null) return
      val detected = collectCookies()
      if (!hasGoogleSession(detected)) return
      finishing = true
      authPoll?.let { mainHandler.removeCallbacks(it) }
      authPoll = null
      try {
        web.evaluateJavascript(GOOGLE_CONTEXT_SCRIPT, null)
      } catch (_: Throwable) {
      }
      try {
        CookieManager.getInstance().flush()
      } catch (_: Throwable) {
      }
      Log.d("DivineAuth", "YouTube session cookies ready: ${cookieNamesSummary(detected)}")
      Toast.makeText(this, "Signing in…", Toast.LENGTH_SHORT).show()
      val dialogAtSubmit = authDialog
      mainHandler.postDelayed({
        if (authDialog !== dialogAtSubmit) return@postDelayed
        val latest = collectCookies()
        val cookies = if (hasGoogleSession(latest)) latest else detected
        val payload = JSONObject()
          .put("provider", "google")
          .put("cookies", cookies)
          .put("visitorData", visitorData)
          .put("dataSyncId", dataSyncId)
        sendAuthToApp(payload)
      }, 450)
    }

    val poll = object : Runnable {
      override fun run() {
        if (finishing || authDialog == null) return
        try {
          web.evaluateJavascript(GOOGLE_CONTEXT_SCRIPT, null)
        } catch (_: Throwable) {
        }
        submitSession()
        if (!finishing) mainHandler.postDelayed(this, 1000)
      }
    }
    authPoll = poll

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
        Log.d("DivineAuth", "google page finished: ${hostOf(url)}")
        if (!finishing) {
          mainHandler.removeCallbacks(poll)
          mainHandler.postDelayed(poll, 350)
        }
      }
    }

    web.loadUrl(GOOGLE_LOGIN_URL)
  }

  private fun setupSpotifyLogin(web: WebView) {
    var finishing = false

    fun collectCookies(): String {
      val cm = CookieManager.getInstance()
      return mergeCookies(
        cm.getCookie("https://open.spotify.com"),
        cm.getCookie("https://accounts.spotify.com"),
      )
    }

    fun submitSession() {
      if (finishing || authDialog == null) return
      val cookies = collectCookies()
      val spDc = cookieValue(cookies, "sp_dc")
      if (spDc.isEmpty()) return
      val spKey = cookieValue(cookies, "sp_key")
      finishing = true
      authPoll?.let { mainHandler.removeCallbacks(it) }
      authPoll = null
      try {
        CookieManager.getInstance().flush()
      } catch (_: Throwable) {
      }
      Toast.makeText(this, "Signing in…", Toast.LENGTH_SHORT).show()
      val payload = JSONObject()
        .put("provider", "spotify")
        .put("spDc", spDc)
        .put("spKey", spKey)
      sendAuthToApp(payload)
    }

    val poll = object : Runnable {
      override fun run() {
        if (finishing || authDialog == null) return
        submitSession()
        if (!finishing) mainHandler.postDelayed(this, 800)
      }
    }
    authPoll = poll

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
        Log.d("DivineAuth", "spotify page finished: ${hostOf(url)}")
        if (!finishing) {
          mainHandler.removeCallbacks(poll)
          mainHandler.postDelayed(poll, 500)
        }
      }
    }

    web.loadUrl("https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F")
  }

  private fun sendAuthToApp(payload: JSONObject) {
    Log.d("DivineAuth", "sending ${payload.optString("provider")} login payload to app")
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

  private fun cookieNamesSummary(cookies: String): String =
    cookies.split(';')
      .mapNotNull { part ->
        val idx = part.indexOf('=')
        if (idx <= 0) null else part.substring(0, idx).trim()
      }
      .joinToString(",")

  companion object {
    private const val GOOGLE_LOGIN_URL =
      "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true" +
        "&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue" +
        "%26app%3Ddesktop%26hl%3Den%26next%3Dhttps%253A%252F%252Fmusic.youtube.com%252F" +
        "&hl=en&ec=65620"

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
        "if(v)DivineAuthBridge.onRetrieveVisitorData(v);if(d)DivineAuthBridge.onRetrieveDataSyncId(d);" +
        "}catch(e){}})();"
  }
}
