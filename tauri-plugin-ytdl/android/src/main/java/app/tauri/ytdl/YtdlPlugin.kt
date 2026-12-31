package app.tauri.ytdl

import android.app.Activity
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import androidx.appcompat.app.AppCompatActivity
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File
import java.util.concurrent.ConcurrentHashMap

@InvokeArg
class DownloadMp4Args {
  lateinit var url: String
  lateinit var outputPath: String
  lateinit var processId: String
  lateinit var onProgress: Channel
}

@InvokeArg
class CancelDownloadArgs {
  lateinit var processId: String
}

@TauriPlugin
class YtdlPlugin(private val activity: Activity) : Plugin(activity) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val active = ConcurrentHashMap<String, Job>()
  private val initLock = Any()

  @Volatile
  private var initialized = false

  override fun load(webView: WebView) {
    scope.launch {
      try {
        ensureInitialized()
      } catch (_: Throwable) {
      }
    }
  }

  private fun ensureInitialized() {
    if (initialized) return
    synchronized(initLock) {
      if (initialized) return
      YoutubeDL.getInstance().init(activity.applicationContext)
      FFmpeg.getInstance().init(activity.applicationContext)
      initialized = true
    }
  }

  @Command
  fun downloadMp4(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(DownloadMp4Args::class.java)
    } catch (e: Exception) {
      invoke.reject(e.message ?: "Invalid arguments", e)
      return
    }
    val job = scope.launch {
      try {
        ensureInitialized()
        val output = File(args.outputPath)
        output.parentFile?.mkdirs()
        val request = YoutubeDLRequest(args.url)
          .addOption("-o", args.outputPath)
          .addOption("-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best")
          .addOption("--merge-output-format", "mp4")
          .addOption("--no-playlist")
          .addOption("--no-mtime")
        YoutubeDL.getInstance().execute(request, args.processId) { percent, _, _ ->
          val payload = JSObject()
          payload.put("percent", percent.toDouble())
          args.onProgress.send(payload)
        }
        val response = JSObject()
        response.put("path", args.outputPath)
        invoke.resolve(response)
      } catch (e: Throwable) {
        invoke.reject(e.message ?: "Download failed")
      } finally {
        active.remove(args.processId)
      }
    }
    active[args.processId] = job
  }

  @Command
  fun cancelDownload(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(CancelDownloadArgs::class.java)
    } catch (e: Exception) {
      invoke.reject(e.message ?: "Invalid arguments", e)
      return
    }
    try {
      YoutubeDL.getInstance().destroyProcessById(args.processId)
    } catch (_: Throwable) {
    }
    active.remove(args.processId)?.cancel()
    invoke.resolve()
  }

  override fun onDestroy(activity: AppCompatActivity) {
    scope.cancel()
    active.clear()
  }
}
