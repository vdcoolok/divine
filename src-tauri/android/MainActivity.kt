package com.divine.music

import android.Manifest
import android.app.Activity
import android.app.Dialog
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.Context
import android.app.UiModeManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.Settings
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
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebViewDatabase
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.updatePadding
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : TauriActivity() {
  // Hardware/gesture back walks WebView history (SPA pushState) instead of finishing the activity.
  override val handleBackNavigation: Boolean = true
  private val isTvDevice: Boolean by lazy { detectTvDevice() }
  private var immersive = false
  private var appWebView: WebView? = null
  private var authDialog: Dialog? = null
  private var authPoll: Runnable? = null
  private var authWebView: WebView? = null
  private var googleClient: YouTubeLoginWebViewClient? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var pendingInstallPermission = false
  private var pendingExportFiles: List<Pair<String, String>>? = null
  private val exportFolderRequestCode = 4781
  private val notificationPermissionRequestCode = 4782
  private var askedNotificationPermission = false
  @Volatile private var apkSha256Cache: String? = null
  private val apkDigestLock = Any()

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    val root = findViewById<View>(android.R.id.content)
    root.setBackgroundColor(Color.parseColor("#0A0A0A"))
    WebView.setWebContentsDebuggingEnabled(true)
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
    if (isTvDevice) {
      immersive = true
      applyImmersive(true)
    }
  }

  private fun detectTvDevice(): Boolean {
    val pm = packageManager
    if (
      pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ||
        pm.hasSystemFeature(PackageManager.FEATURE_TELEVISION)
    ) {
      return true
    }
    val uiModeManager = getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
    if (uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION) return true
    val characteristics =
      try {
        val props = Class.forName("android.os.SystemProperties")
        props.getMethod("get", String::class.java).invoke(null, "ro.build.characteristics") as? String ?: ""
      } catch (_: Throwable) {
        ""
      }
    return characteristics.split(",").any { it.trim().equals("tv", ignoreCase = true) }
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (isTvDevice && appWebView != null && authDialog == null) {
      val code = event.keyCode
      if (TV_REMOTE_KEYS.contains(code)) {
        if (event.action == KeyEvent.ACTION_DOWN || event.action == KeyEvent.ACTION_UP) {
          val action = if (event.action == KeyEvent.ACTION_DOWN) "down" else "up"
          val script =
            "window.__divineTvKey&&window.__divineTvKey($code,'$action',${event.repeatCount});"
          appWebView?.evaluateJavascript(script, null)
          return true
        }
      }
    }
    return super.dispatchKeyEvent(event)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    if (isTvDevice) {
      val defaultUa = webView.settings.userAgentString ?: ""
      if (!defaultUa.contains("DivineTV", ignoreCase = true)) {
        webView.settings.userAgentString = "$defaultUa DivineTV/1.0"
      }
    }
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.addJavascriptInterface(
      object : Any() {
        @JavascriptInterface
        fun isTv(): Boolean = isTvDevice

        @JavascriptInterface
        fun exitApp() {
          runOnUiThread {
            try {
              finishAndRemoveTask()
            } catch (_: Throwable) {
              finish()
            }
          }
        }

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean) {
          runOnUiThread {
            if (enabled) {
              window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
              window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
          }
        }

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
        fun loginAppleMusic() {
          runOnUiThread { startAuthFlow("apple_music") }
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

        @JavascriptInterface
        fun canInstallUnknownApps(): Boolean = canInstallPackages()

        @JavascriptInterface
        fun openInstallPermissionSettings() {
          runOnUiThread {
            this@MainActivity.openInstallPermissionSettings()
          }
        }

        @JavascriptInterface
        fun getApkSha256(): String = apkSha256()

        @JavascriptInterface
        fun installApk(path: String): Boolean {
          if (!canInstallPackages()) {
            runOnUiThread {
              this@MainActivity.openInstallPermissionSettings()
            }
            return false
          }
          val file = File(path)
          if (!file.isFile) return false
          val done = CountDownLatch(1)
          val launched = AtomicBoolean(false)
          runOnUiThread {
            try {
              val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", file)
              val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                clipData = ClipData.newRawUri("divine-update", uri)
              }
              startActivity(intent)
              launched.set(true)
            } catch (t: Throwable) {
              Log.e("DivineUpdate", "install failed: ${t.message}", t)
              Toast.makeText(
                this@MainActivity,
                "Could not open installer: ${t.message ?: "unknown error"}",
                Toast.LENGTH_LONG,
              ).show()
            } finally {
              done.countDown()
            }
          }
          done.await(8, TimeUnit.SECONDS)
          return launched.get()
        }

        @JavascriptInterface
        fun pickExportFolder(filesJson: String): Boolean {
          return try {
            val arr = JSONArray(filesJson)
            val files = ArrayList<Pair<String, String>>()
            for (i in 0 until arr.length()) {
              val item = arr.getJSONObject(i)
              val path = item.optString("path").trim()
              val name = item.optString("name").trim()
              if (path.isNotEmpty()) {
                files.add(path to name.ifEmpty { File(path).name })
              }
            }
            if (files.isEmpty()) return false
            pendingExportFiles = files
            runOnUiThread {
              try {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                  addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                      Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                      Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
                  )
                }
                startActivityForResult(intent, exportFolderRequestCode)
              } catch (t: Throwable) {
                pendingExportFiles = null
                dispatchExportResult(
                  JSONObject().put("cancelled", true).put("error", t.message ?: "Could not open folder picker"),
                )
              }
            }
            true
          } catch (t: Throwable) {
            Log.e("DivineExport", "pickExportFolder failed: ${t.message}", t)
            false
          }
        }

        @JavascriptInterface
        fun openFolder(path: String): Boolean {
          val done = CountDownLatch(1)
          val launched = AtomicBoolean(false)
          runOnUiThread {
            try {
              val target = path.trim()
              var treeUri: Uri? = null
              val viewIntent: Intent
              if (target.startsWith("content://")) {
                treeUri = Uri.parse(target)
                val docUri =
                  try {
                    val docId = DocumentsContract.getTreeDocumentId(treeUri)
                    DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
                  } catch (_: Throwable) {
                    treeUri
                  }
                viewIntent =
                  Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(docUri, DocumentsContract.Document.MIME_TYPE_DIR)
                    addFlags(
                      Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_ACTIVITY_NEW_TASK,
                    )
                  }
              } else {
                val file = File(target)
                if (!file.exists()) return@runOnUiThread
                val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", file)
                viewIntent =
                  Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "resource/folder")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    clipData = ClipData.newRawUri("divine-export", uri)
                  }
              }
              val opened =
                try {
                  startActivity(viewIntent)
                  true
                } catch (_: Throwable) {
                  false
                }
              if (opened) {
                launched.set(true)
              } else if (treeUri != null) {
                val fallback =
                  Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                    putExtra(DocumentsContract.EXTRA_INITIAL_URI, treeUri)
                    addFlags(
                      Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
                    )
                  }
                startActivity(fallback)
                launched.set(true)
              }
            } catch (t: Throwable) {
              Log.e("DivineExport", "openFolder failed: ${t.message}", t)
            } finally {
              done.countDown()
            }
          }
          done.await(8, TimeUnit.SECONDS)
          return launched.get()
        }

        @JavascriptInterface
        fun restartApp() {
          runOnUiThread { relaunchSelf() }
        }

        @JavascriptInterface
        fun updateDownloadNotification(
          active: Boolean,
          percent: Int,
          indeterminate: Boolean,
          title: String,
          text: String,
        ) {
          runOnUiThread {
            if (
              active &&
                Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                  PackageManager.PERMISSION_GRANTED &&
                !askedNotificationPermission
            ) {
              askedNotificationPermission = true
              requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                notificationPermissionRequestCode,
              )
            }
            DownloadNotifications.update(
              this@MainActivity,
              active,
              percent,
              indeterminate,
              title,
              text,
            )
          }
        }
      },
      "DivineNative",
    )
    webView.addJavascriptInterface(PlaybackJsBridge(applicationContext), "DivinePlayback")
    PlaybackBridge.attach(webView)
  }

  override fun onResume() {
    super.onResume()
    if (immersive) {
      applyImmersive(true)
    }
    appWebView?.let { PlaybackBridge.attach(it) }
    PlaybackBridge.sendSnapshotIfAttached()
    if (pendingInstallPermission) {
      pendingInstallPermission = false
      val granted = canInstallPackages()
      val script =
        "window.dispatchEvent(new CustomEvent('divine-install-permission-result',{detail:{granted:$granted}}));"
      try {
        appWebView?.evaluateJavascript(script, null)
      } catch (_: Throwable) {
      }
    }
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == notificationPermissionRequestCode) {
      runOnUiThread { DownloadNotifications.refresh(this) }
    }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode != exportFolderRequestCode) return
    val files = pendingExportFiles
    pendingExportFiles = null
    if (files == null || files.isEmpty()) return
    val treeUri = data?.data
    if (resultCode != Activity.RESULT_OK || treeUri == null) {
      dispatchExportResult(JSONObject().put("cancelled", true))
      return
    }
    Thread {
      val result = JSONObject()
      val failed = JSONArray()
      var exported = 0
      val resolver = contentResolver
      try {
        resolver.takePersistableUriPermission(
          treeUri,
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
      } catch (_: Throwable) {
      }
      val existing = HashSet<String>()
      val parentUri =
        try {
          val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
          DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId)
        } catch (_: Throwable) {
          treeUri
        }
      try {
        val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId)
        resolver.query(
          childrenUri,
          arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
          null,
          null,
          null,
        )?.use { cursor ->
          while (cursor.moveToNext()) {
            cursor.getString(0)?.let { existing.add(it.lowercase()) }
          }
        }
      } catch (_: Throwable) {
      }
      for ((sourcePath, rawName) in files) {
        try {
          val source = File(sourcePath)
          if (!source.isFile) {
            failed.put("$rawName: source file missing")
            continue
          }
          var displayName = rawName
          var counter = 2
          while (existing.contains(displayName.lowercase())) {
            val dot = rawName.lastIndexOf('.')
            displayName =
              if (dot > 0) {
                "${rawName.substring(0, dot)} ($counter)${rawName.substring(dot)}"
              } else {
                "$rawName ($counter)"
              }
            counter += 1
          }
          val extension = displayName.substringAfterLast('.', "").lowercase()
          val mime =
            when (extension) {
              "flac" -> "audio/flac"
              "mp3" -> "audio/mpeg"
              "m4a", "m4b" -> "audio/mp4"
              "ogg", "oga" -> "audio/ogg"
              "opus" -> "audio/opus"
              "wav" -> "audio/wav"
              "aac" -> "audio/aac"
              "webm" -> "audio/webm"
              else -> "application/octet-stream"
            }
          val docUri = DocumentsContract.createDocument(resolver, parentUri, mime, displayName)
          if (docUri == null) {
            failed.put("$rawName: could not create file")
            continue
          }
          val output = resolver.openOutputStream(docUri)
          if (output == null) {
            failed.put("$rawName: could not open destination")
            continue
          }
          output.use { out ->
            source.inputStream().use { input -> input.copyTo(out) }
          }
          existing.add(displayName.lowercase())
          exported += 1
        } catch (t: Throwable) {
          failed.put("$rawName: ${t.message ?: "copy failed"}")
        }
      }
      try {
        result.put("destination", treeUri.toString())
        result.put("exported", exported)
        result.put("failed", failed)
      } catch (_: Throwable) {
      }
      dispatchExportResult(result)
    }.start()
  }

  private fun dispatchExportResult(payload: JSONObject) {
    val script =
      "window.dispatchEvent(new CustomEvent('divine-export-result',{detail:$payload}));"
    runOnUiThread {
      try {
        appWebView?.evaluateJavascript(script, null)
      } catch (_: Throwable) {
      }
    }
  }

  private fun canInstallPackages(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      try {
        packageManager.canRequestPackageInstalls()
      } catch (_: Throwable) {
        false
      }
    } else {
      true
    }

  private fun openInstallPermissionSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      pendingInstallPermission = true
      val intent =
        Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:$packageName"),
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      startActivity(intent)
      Toast.makeText(
        this,
        "Allow installs from Divine, then return to finish updating.",
        Toast.LENGTH_LONG,
      ).show()
    } catch (t: Throwable) {
      pendingInstallPermission = false
      Log.e("DivineUpdate", "install permission settings failed: ${t.message}", t)
      try {
        startActivity(
          Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      } catch (_: Throwable) {
      }
    }
  }

  private fun apkSha256(): String {
    apkSha256Cache?.let { return it }
    synchronized(apkDigestLock) {
      apkSha256Cache?.let { return it }
      val digest =
        try {
          val md = MessageDigest.getInstance("SHA-256")
          File(applicationInfo.sourceDir).inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val read = input.read(buffer)
              if (read <= 0) break
              md.update(buffer, 0, read)
            }
          }
          md.digest().joinToString("") { (it.toInt() and 0xFF).toString(16).padStart(2, '0') }
        } catch (t: Throwable) {
          Log.e("DivineUpdate", "apk digest failed: ${t.message}", t)
          ""
        }
      apkSha256Cache = digest
      return digest
    }
  }

  private fun relaunchSelf() {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    try {
      startActivity(launch)
    } catch (_: Throwable) {
    }
  }

  override fun onDestroy() {
    dismissAuthDialog()
    if (isFinishing) DownloadNotifications.clear(applicationContext)
    appWebView?.let { PlaybackBridge.detach(it) }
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
    googleClient?.release(authWebView)
    googleClient = null
    authWebView?.let { web ->
      try {
        web.removeJavascriptInterface("Android")
      } catch (_: Throwable) {
      }
    }
    authWebView = null
    val dialog = authDialog
    authDialog = null
    if (dialog != null) {
      try {
        dialog.dismiss()
      } catch (_: Throwable) {
      }
    }
  }

  private fun startAuthFlow(provider: String, authUrl: String? = null) {
    dismissAuthDialog()
    try {
      CookieManager.getInstance().setAcceptCookie(true)
    } catch (_: Throwable) {
    }

    val dialog = Dialog(this)
    dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
    val web = createAuthWebView(provider)
    authWebView = web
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
      googleClient?.release(web)
      if (authWebView === web) {
        googleClient = null
        authWebView = null
        try {
          web.removeJavascriptInterface("Android")
        } catch (_: Throwable) {
        }
      }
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
      setupGoogleLogin(web, authUrl)
    } else if (provider == "apple_music") {
      setupAppleMusicLogin(web)
    } else {
      setupSpotifyLogin(web)
    }
  }

  private fun createAuthWebView(provider: String): WebView {
    val web = WebView(this)
    if (provider == "google") {
      web.settings.javaScriptEnabled = true
      web.settings.setSupportZoom(true)
      web.settings.builtInZoomControls = true
      web.settings.displayZoomControls = false
    } else {
      web.settings.javaScriptEnabled = true
      web.settings.domStorageEnabled = true
      web.settings.databaseEnabled = true
      web.settings.javaScriptCanOpenWindowsAutomatically = true
      web.settings.setSupportMultipleWindows(false)
      web.settings.mediaPlaybackRequiresUserGesture = false
      web.settings.useWideViewPort = true
      web.settings.loadWithOverviewMode = true
      val defaultUa = web.settings.userAgentString ?: ""
      if (defaultUa.isNotEmpty()) {
        web.settings.userAgentString = defaultUa
          .replace("; wv", "")
          .replace("Version/4.0 ", "")
      }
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

  private fun setupGoogleLogin(web: WebView, startUrl: String?) {
    var latestVisitorData: String? = null
    var latestDataSyncId: String? = null
    var activeCookie: String? = null
    var lastSentCookie: String? = null
    var lastSentDataSyncId: String? = null

    fun sendLogin(cookie: String, replaceActive: Boolean) {
      if (authDialog == null) return
      if (!replaceActive && lastSentCookie == cookie && lastSentDataSyncId == latestDataSyncId) return
      activeCookie = cookie
      lastSentCookie = cookie
      lastSentDataSyncId = latestDataSyncId
      val payload = JSONObject()
        .put("provider", "google")
        .put("cookie", cookie)
        .put("visitorData", latestVisitorData ?: JSONObject.NULL)
        .put("dataSyncId", latestDataSyncId ?: JSONObject.NULL)
      Log.d(
        "DivineAuth",
        "google cookie captured (visitor=${!latestVisitorData.isNullOrBlank()}, dataSync=${!latestDataSyncId.isNullOrBlank()})",
      )
      Toast.makeText(this, "Signing in…", Toast.LENGTH_SHORT).show()
      sendAuthToApp(payload)
    }

    fun onVisitorDataExtracted(value: String?) {
      val normalized = normalizeAuthValue(value) ?: return
      latestVisitorData = normalized
    }

    fun onDataSyncIdExtracted(value: String?) {
      val normalized = normalizeDataSyncId(value) ?: return
      if (latestDataSyncId == normalized) return
      latestDataSyncId = normalized
      activeCookie?.let { cookie -> sendLogin(cookie, replaceActive = true) }
    }

    fun onCookiesCaptured(cookie: String?) {
      val normalizedCookie = normalizeAuthValue(cookie) ?: return
      sendLogin(normalizedCookie, replaceActive = false)
    }

    web.addJavascriptInterface(
      object : Any() {
        @JavascriptInterface
        fun onRetrieveVisitorData(value: String?) {
          web.post { onVisitorDataExtracted(value) }
        }

        @JavascriptInterface
        fun onRetrieveDataSyncId(value: String?) {
          web.post { onDataSyncIdExtracted(value) }
        }
      },
      "Android",
    )

    val client =
      YouTubeLoginWebViewClient(
        cookieManager = CookieManager.getInstance(),
        onVisitorData = { onVisitorDataExtracted(it) },
        onDataSyncId = { onDataSyncIdExtracted(it) },
        onCookiesCaptured = { onCookiesCaptured(it) },
      )
    googleClient = client
    web.webViewClient = client

    resetAuthWebViewSession(web, clearCookies = false) {
      if (authDialog != null && authWebView === web) {
        web.loadUrl(startUrl?.takeIf { it.isNotBlank() } ?: DEFAULT_LOGIN_URL)
      }
    }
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

  private fun setupAppleMusicLogin(web: WebView) {
    var finishing = false

    fun collectCookies(): String {
      val cm = CookieManager.getInstance()
      return mergeCookies(
        cm.getCookie("https://music.apple.com"),
        cm.getCookie("https://amp-api.music.apple.com"),
        cm.getCookie("https://apple.com"),
      )
    }

    fun submitSession() {
      if (finishing || authDialog == null) return
      val cookies = collectCookies()
      var userToken = cookieValue(cookies, "media-user-token")
      if (userToken.isEmpty()) {
        // Cookie names are case-insensitive in some WebView builds.
        userToken = cookieValue(cookies.lowercase(), "media-user-token")
      }
      if (userToken.length < 20) return
      finishing = true
      authPoll?.let { mainHandler.removeCallbacks(it) }
      authPoll = null
      try {
        CookieManager.getInstance().flush()
      } catch (_: Throwable) {
      }
      Toast.makeText(this, "Signing in…", Toast.LENGTH_SHORT).show()
      val payload = JSONObject()
        .put("provider", "apple_music")
        .put("userToken", userToken)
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
        Log.d("DivineAuth", "apple music page finished: ${hostOf(url)}")
        if (!finishing) {
          mainHandler.removeCallbacks(poll)
          mainHandler.postDelayed(poll, 600)
        }
      }
    }

    web.loadUrl("https://music.apple.com/library/all-playlists")
  }

  private fun resetAuthWebViewSession(
    web: WebView,
    clearCookies: Boolean = true,
    onReady: () -> Unit,
  ) {
    web.stopLoading()
    web.clearHistory()
    web.clearFormData()
    web.clearCache(true)
    clearWebAuthStorage()

    val cookieManager = CookieManager.getInstance()
    cookieManager.setAcceptCookie(true)
    cookieManager.setAcceptThirdPartyCookies(web, true)
    if (!clearCookies) {
      onReady()
      return
    }

    cookieManager.removeSessionCookies {
      cookieManager.removeAllCookies {
        cookieManager.flush()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(web, true)
        onReady()
      }
    }
  }

  private fun clearWebAuthStorage() {
    WebStorage.getInstance().deleteAllData()
    WebViewDatabase.getInstance(applicationContext).apply {
      clearFormData()
      clearHttpAuthUsernamePassword()
      clearUsernamePassword()
    }
  }

  private inner class YouTubeLoginWebViewClient(
    private val cookieManager: CookieManager,
    private val onVisitorData: (String?) -> Unit,
    private val onDataSyncId: (String?) -> Unit,
    private val onCookiesCaptured: (String) -> Unit,
  ) : WebViewClient() {
    private var extractionRunnable: Runnable? = null
    private var lastCapturedCookie: String? = null

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      val targetUrl = request.url.toString()
      if (!request.isForMainFrame && !targetUrl.isWebViewLoadableUrl()) return true
      return handleUrlLoading(view, targetUrl)
    }

    @Deprecated("Deprecated in Java")
    override fun shouldOverrideUrlLoading(view: WebView, url: String?): Boolean {
      return handleUrlLoading(view, url)
    }

    override fun onPageFinished(view: WebView, url: String?) {
      super.onPageFinished(view, url)
      Log.d("DivineAuth", "google page finished: ${hostOf(url)}")
      scheduleLoginContextExtraction(view, url)
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
      super.doUpdateVisitedHistory(view, url, isReload)
      scheduleLoginContextExtraction(view, url)
    }

    fun release(view: WebView?) {
      if (view != null) {
        extractionRunnable?.let(view::removeCallbacks)
      }
      extractionRunnable = null
    }

    private fun scheduleLoginContextExtraction(view: WebView, url: String?) {
      extractionRunnable?.let(view::removeCallbacks)
      extractionRunnable = null

      if (!url.isYouTubeUrl()) return

      var remainingAttempts = LOGIN_CONTEXT_EXTRACTION_ATTEMPTS
      val runnable =
        object : Runnable {
          override fun run() {
            if (!view.url.isYouTubeUrl()) return

            view.evaluateJavascript(LOGIN_CONTEXT_SCRIPT, null)
            captureCookies(view.url)

            remainingAttempts -= 1
            if (remainingAttempts > 0) {
              view.postDelayed(this, LOGIN_CONTEXT_RETRY_DELAY_MS)
            }
          }
        }
      extractionRunnable = runnable
      view.post(runnable)
    }

    private fun captureCookies(currentUrl: String?) {
      val mergedCookie = mergeYouTubeCookies(cookieManager, currentUrl) ?: return
      if (!hasCompleteYouTubeLoginCookies(mergedCookie) || mergedCookie == lastCapturedCookie) return

      lastCapturedCookie = mergedCookie
      onCookiesCaptured(mergedCookie)
    }

    private fun handleUrlLoading(view: WebView, url: String?): Boolean {
      val targetUrl = url?.takeIf { it.isNotBlank() } ?: return false
      if (targetUrl.isYouTubeMusicStoreListingUrl()) return true
      if (targetUrl.isWebViewLoadableUrl()) return false

      targetUrl.intentWebViewUrl()?.let(view::loadUrl)
      return true
    }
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
      Uri.parse(url).host?.lowercase() ?: ""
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

  companion object {
    private const val DEFAULT_LOGIN_URL =
      "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fmusic.youtube.com"
    private const val YOUTUBE_MUSIC_PACKAGE_NAME = "com.google.android.apps.youtube.music"
    private const val LOGIN_CONTEXT_RETRY_DELAY_MS = 1_000L
    private const val LOGIN_CONTEXT_EXTRACTION_ATTEMPTS = 10

    private const val LOGIN_CONTEXT_SCRIPT =
      "(function(){try{var c=window.ytcfg;var y=window.yt&&window.yt.config_;var s=document.querySelectorAll('script');var v=c&&c.get&&c.get('VISITOR_DATA')||y&&y.VISITOR_DATA;var d=c&&c.get&&c.get('DATASYNC_ID')||y&&y.DATASYNC_ID;for(var i=0;i<s.length&&(!v||!d);i++){var x=s[i].textContent;if(!v){var vm=x.match(/[\"']VISITOR_DATA[\"']\\s*:\\s*[\"']([^\"']+)[\"']/);if(vm)v=vm[1]}if(!d){var dm=x.match(/[\"'](?:DATASYNC_ID|dataSyncId)[\"']\\s*:\\s*[\"']([^\"']+)[\"']/);if(dm)d=dm[1]}}if(v)Android.onRetrieveVisitorData(v);if(d)Android.onRetrieveDataSyncId(d)}catch(e){}})();"

    private val TV_REMOTE_KEYS =
      setOf(
        KeyEvent.KEYCODE_DPAD_UP,
        KeyEvent.KEYCODE_DPAD_DOWN,
        KeyEvent.KEYCODE_DPAD_LEFT,
        KeyEvent.KEYCODE_DPAD_RIGHT,
        KeyEvent.KEYCODE_DPAD_CENTER,
        KeyEvent.KEYCODE_ENTER,
        KeyEvent.KEYCODE_NUMPAD_ENTER,
        KeyEvent.KEYCODE_BACK,
        KeyEvent.KEYCODE_ESCAPE,
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        KeyEvent.KEYCODE_MEDIA_NEXT,
        KeyEvent.KEYCODE_MEDIA_PREVIOUS,
        KeyEvent.KEYCODE_MEDIA_STOP,
        KeyEvent.KEYCODE_MEDIA_PLAY,
        KeyEvent.KEYCODE_MEDIA_PAUSE,
        KeyEvent.KEYCODE_MEDIA_REWIND,
        KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
        KeyEvent.KEYCODE_SEARCH,
      )

    private val YOUTUBE_COOKIE_URLS =
      listOf(
        "https://music.youtube.com",
        "https://www.youtube.com",
        "https://youtube.com",
      )

    private val YOUTUBE_LOGIN_COOKIE_NAMES =
      listOf(
        "SAPISID",
        "__Secure-3PAPISID",
        "__Secure-1PAPISID",
      )

    private fun String.isWebViewLoadableUrl(): Boolean {
      val scheme = runCatching { Uri.parse(this).scheme?.lowercase() }.getOrNull()
      return scheme == "http" ||
        scheme == "https" ||
        scheme == "javascript" ||
        scheme == "data" ||
        scheme == "blob"
    }

    private fun String.intentWebViewUrl(): String? {
      val parsedIntent =
        runCatching { Intent.parseUri(this, Intent.URI_INTENT_SCHEME) }.getOrNull()
      return sequenceOf(
        parsedIntent?.dataString,
        intentUriAsHttpsUrl(),
        parsedIntent
          ?.getStringExtra("browser_fallback_url")
          ?.takeUnless { it.isYouTubeMusicStoreListingUrl() },
      ).firstOrNull { it?.isHttpUrl() == true }
    }

    private fun String.intentUriAsHttpsUrl(): String? {
      val intentUri = runCatching { Uri.parse(this) }.getOrNull() ?: return null
      if (!intentUri.scheme.equals("intent", ignoreCase = true)) return null

      val authority = intentUri.encodedAuthority ?: return null
      val path = intentUri.encodedPath.orEmpty()
      val query = intentUri.encodedQuery?.let { "?$it" }.orEmpty()
      return "https://$authority$path$query"
    }

    private fun String.isHttpUrl(): Boolean {
      val scheme = runCatching { Uri.parse(this).scheme?.lowercase() }.getOrNull()
      return scheme == "http" || scheme == "https"
    }

    private fun String.isYouTubeMusicStoreListingUrl(): Boolean {
      val uri = runCatching { Uri.parse(this) }.getOrNull() ?: return false
      return uri.host.equals("play.google.com", ignoreCase = true) &&
        uri.path.equals("/store/apps/details", ignoreCase = true) &&
        uri.getQueryParameter("id") == YOUTUBE_MUSIC_PACKAGE_NAME
    }

    private fun String?.isYouTubeUrl(): Boolean {
      val host = this?.let { runCatching { Uri.parse(it).host }.getOrNull() }?.lowercase() ?: return false
      return host == "youtube.com" || host.endsWith(".youtube.com")
    }

    private fun mergeYouTubeCookies(cookieManager: CookieManager, currentUrl: String? = null): String? {
      val cookieParts = linkedMapOf<String, String>()
      val candidateUrls = linkedSetOf<String>()

      currentUrl.toYouTubeCookieOrigin()?.let(candidateUrls::add)
      candidateUrls.addAll(YOUTUBE_COOKIE_URLS)

      cookieManager.flush()

      candidateUrls.forEach { url ->
        cookieManager
          .getCookie(url)
          ?.split(";")
          ?.map(String::trim)
          ?.filter(String::isNotBlank)
          ?.forEach { part ->
            val separatorIndex = part.indexOf('=')
            if (separatorIndex <= 0) return@forEach

            val key = part.substring(0, separatorIndex).trim()
            val value = part.substring(separatorIndex + 1).trim()
            if (key.isNotEmpty() && value.isNotEmpty() && !cookieParts.containsKey(key)) {
              cookieParts[key] = value
            }
          }
      }

      return cookieParts
        .takeIf { it.isNotEmpty() }
        ?.entries
        ?.joinToString(separator = "; ") { (key, value) -> "$key=$value" }
    }

    private fun String?.toYouTubeCookieOrigin(): String? {
      val parsed = this?.let { runCatching { Uri.parse(it) }.getOrNull() } ?: return null
      val host = parsed.host?.lowercase() ?: return null
      if (host != "youtube.com" && !host.endsWith(".youtube.com")) return null

      val scheme =
        parsed.scheme
          ?.takeIf { it.equals("https", ignoreCase = true) || it.equals("http", ignoreCase = true) }
          ?: "https"

      return "$scheme://$host"
    }

    private fun parseCookieString(cookie: String?): Map<String, String> {
      if (cookie.isNullOrBlank()) return emptyMap()
      val out = LinkedHashMap<String, String>()
      for (part in cookie.split(';')) {
        val splitIndex = part.indexOf('=')
        if (splitIndex == -1) continue
        val key = part.substring(0, splitIndex).trim()
        if (key.isEmpty()) continue
        out[key] = part.substring(splitIndex + 1).trim()
      }
      return out
    }

    private fun hasCompleteYouTubeLoginCookies(cookie: String?): Boolean {
      val cookieMap = parseCookieString(cookie)
      val loginInfo = cookieMap["LOGIN_INFO"]
      if (loginInfo.isNullOrBlank()) return false
      return YOUTUBE_LOGIN_COOKIE_NAMES.any { name -> !cookieMap[name].isNullOrBlank() }
    }

    private fun normalizeAuthValue(value: String?): String? {
      val trimmed = value?.trim() ?: return null
      return trimmed.takeIf { it.isNotEmpty() && !it.equals("null", ignoreCase = true) }
    }

    private fun decodePercentEscapes(input: String): String {
      if (!input.contains('%')) return input
      val builder = StringBuilder(input.length)
      var index = 0
      while (index < input.length) {
        val char = input[index]
        if (char == '%' && index + 2 < input.length) {
          val high = Character.digit(input[index + 1], 16)
          val low = Character.digit(input[index + 2], 16)
          if (high >= 0 && low >= 0) {
            builder.append(((high shl 4) + low).toChar())
            index += 3
            continue
          }
        }
        builder.append(char)
        index += 1
      }
      return builder.toString()
    }

    private fun normalizeDataSyncId(value: String?): String? {
      val normalized = decodePercentEscapes(normalizeAuthValue(value) ?: return null)
      val separatorIndex = normalized.indexOf("||")
      if (separatorIndex < 0) return normalized

      val delegatedSessionId = normalized.substring(0, separatorIndex).trim()
      val userSessionId = normalized.substring(separatorIndex + 2).trim()
      return when {
        delegatedSessionId.isBlank() -> userSessionId.takeIf { it.isNotBlank() }
        userSessionId.isBlank() -> delegatedSessionId.takeIf { it.isNotBlank() }
        else -> "$delegatedSessionId||$userSessionId"
      }
    }
  }
}
