package com.divine.music

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import org.json.JSONArray
import org.json.JSONObject

object PlaybackBridge {
  private const val TAG = "DivinePlayback"

  @Volatile private var webView: WebView? = null
  @Volatile private var service: PlaybackService? = null
  @Volatile private var snapshot: String = "{}"

  fun attach(view: WebView) {
    webView = view
  }

  fun detach(view: WebView) {
    if (webView === view) webView = null
  }

  fun setService(next: PlaybackService?) {
    service = next
  }

  fun setSnapshot(json: String) {
    snapshot = json
  }

  fun getSnapshot(): String = snapshot

  fun dispatch(context: Context, action: String, payload: String? = null) {
    val active = service
    if (active != null) {
      active.postCommand(action, payload)
      return
    }
    val app = context.applicationContext
    val intent =
      Intent(app, PlaybackService::class.java).apply {
        this.action = action
        if (payload != null) putExtra(PlaybackService.EXTRA_PAYLOAD, payload)
      }
    try {
      app.startService(intent)
    } catch (t: Throwable) {
      try {
        ContextCompat.startForegroundService(app, intent)
      } catch (t2: Throwable) {
        Log.e(TAG, "startService failed: ${t2.message}", t2)
      }
    }
  }

  fun sendEvent(event: String, state: JSONObject? = null) {
    val target = webView ?: return
    val body =
      state
        ?: try {
          JSONObject(snapshot)
        } catch (_: Throwable) {
          JSONObject()
        }
    val detail = JSONObject().put("event", event).put("state", body)
    val js =
      "window.dispatchEvent(new CustomEvent('divine-native-player',{detail:${detail.toString()}}));"
    target.post {
      try {
        target.evaluateJavascript(js, null)
      } catch (_: Throwable) {
      }
    }
  }

  fun sendSnapshotIfAttached() {
    val target = webView ?: return
    if (target === null) return
    val body =
      try {
        JSONObject(snapshot)
      } catch (_: Throwable) {
        JSONObject()
      }
    if (body.optString("mediaId", "").isBlank()) return
    sendEvent("state", body)
  }
}

class PlaybackJsBridge(context: Context) {
  private val appContext = context.applicationContext

  @JavascriptInterface
  fun isAvailable(): Boolean = true

  @JavascriptInterface
  fun setPlaylist(payload: String) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_SET_PLAYLIST, payload)
  }

  @JavascriptInterface
  fun appendTracks(payload: String) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_APPEND_TRACKS, payload)
  }

  @JavascriptInterface
  fun play() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_PLAY)
  }

  @JavascriptInterface
  fun pause() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_PAUSE)
  }

  @JavascriptInterface
  fun toggle() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_TOGGLE)
  }

  @JavascriptInterface
  fun stop() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_STOP)
  }

  @JavascriptInterface
  fun next() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_NEXT)
  }

  @JavascriptInterface
  fun previous() {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_PREVIOUS)
  }

  @JavascriptInterface
  fun seekTo(ms: Double) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_SEEK, ms.toLong().coerceAtLeast(0L).toString())
  }

  @JavascriptInterface
  fun setSpeed(rate: Double) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_SPEED, rate.toString())
  }

  @JavascriptInterface
  fun setVolume(volume: Double) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_VOLUME, volume.toString())
  }

  @JavascriptInterface
  fun setRepeat(mode: String) {
    PlaybackBridge.dispatch(appContext, PlaybackService.ACTION_REPEAT, mode)
  }

  @JavascriptInterface
  fun getState(): String = PlaybackBridge.getSnapshot()

  @JavascriptInterface
  fun getDspCapabilities(): String =
    JSONObject()
      .put("native", true)
      .put("eq", false)
      .put("spatial", false)
      .put("fx8d", false)
      .put("karaoke", false)
      .put("normalize", false)
      .put("detail", "Android native playback handles speed, volume, and repeat only.")
      .toString()
}

class PlaybackService : MediaSessionService() {
  companion object {
    private const val TAG = "DivinePlayback"
    const val EXTRA_PAYLOAD = "payload"

    const val ACTION_SET_PLAYLIST = "com.divine.music.action.SET_PLAYLIST"
    const val ACTION_APPEND_TRACKS = "com.divine.music.action.APPEND_TRACKS"
    const val ACTION_PLAY = "com.divine.music.action.PLAY"
    const val ACTION_PAUSE = "com.divine.music.action.PAUSE"
    const val ACTION_TOGGLE = "com.divine.music.action.TOGGLE"
    const val ACTION_STOP = "com.divine.music.action.STOP"
    const val ACTION_NEXT = "com.divine.music.action.NEXT"
    const val ACTION_PREVIOUS = "com.divine.music.action.PREVIOUS"
    const val ACTION_SEEK = "com.divine.music.action.SEEK"
    const val ACTION_SPEED = "com.divine.music.action.SPEED"
    const val ACTION_VOLUME = "com.divine.music.action.VOLUME"
    const val ACTION_REPEAT = "com.divine.music.action.REPEAT"

    private const val CHANNEL_ID = "divine_playback"
    private const val NOTIFICATION_ID = 4217
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var session: MediaSession? = null
  private var speedRate: Float = 1f
  private var commandsHandled = 0
  private var contentIntent: PendingIntent? = null

  private fun applySpeed(p: ExoPlayer?) {
    val rate = if (speedRate > 0f && speedRate.isFinite()) speedRate else 1f
    p?.setPlaybackParameters(PlaybackParameters(rate, rate))
  }

  private val ticker =
    object : Runnable {
      override fun run() {
        val p = player
        if (p != null && p.playWhenReady) {
          PlaybackBridge.setSnapshot(buildSnapshot().toString())
        }
        mainHandler.postDelayed(this, 400L)
      }
    }

  private val playerListener =
    object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        applySpeed(player)
        publishState("track")
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        publishState("state")
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        publishState(if (playbackState == Player.STATE_ENDED) "ended" else "state")
      }

      override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        publishState("state")
      }

      override fun onRepeatModeChanged(repeatMode: Int) {
        publishState("state")
      }

      override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) {
        publishState("state")
      }

      override fun onVolumeChanged(volume: Float) {
        publishState("state")
      }

      override fun onPositionDiscontinuity(
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int,
      ) {
        publishState(if (reason == Player.DISCONTINUITY_REASON_SEEK) "seek" else "state")
      }

      override fun onPlayerError(error: PlaybackException) {
        Log.e(TAG, "player error: ${error.errorCodeName} ${error.message}", error)
        val snap = buildSnapshot()
        try {
          snap.put("error", error.message ?: error.errorCodeName)
        } catch (_: Throwable) {
        }
        PlaybackBridge.setSnapshot(snap.toString())
        PlaybackBridge.sendEvent("error", snap)
      }
    }

  override fun onCreate() {
    super.onCreate()
    PlaybackBridge.setService(this)

    val provider =
      DefaultMediaNotificationProvider.Builder(this)
        .setNotificationId(NOTIFICATION_ID)
        .setChannelId(CHANNEL_ID)
        .setChannelName(R.string.app_name)
        .build()
    provider.setSmallIcon(R.drawable.ic_stat_divine)
    setMediaNotificationProvider(provider)
    setShowNotificationForIdlePlayer(SHOW_NOTIFICATION_FOR_IDLE_PLAYER_NEVER)

    val attrs =
      AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build()
    val exo =
      ExoPlayer.Builder(this)
        .setAudioAttributes(attrs, true)
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .setLooper(Looper.getMainLooper())
        .build()
        .also { it.addListener(playerListener) }
    player = exo
    applySpeed(exo)

    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch != null) {
      launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    contentIntent =
      launch?.let {
        PendingIntent.getActivity(
          this,
          0,
          it,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
    val builder = MediaSession.Builder(this, exo)
    contentIntent?.let { builder.setSessionActivity(it) }
    session = builder.build()
    session?.let { addSession(it) }

    mainHandler.postDelayed(ticker, 400L)
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action
    val freshInstance = commandsHandled == 0
    commandsHandled += 1
    if (action != null || freshInstance) ensureForeground()
    val result = super.onStartCommand(intent, flags, startId)
    when (action) {
      ACTION_SET_PLAYLIST,
      ACTION_APPEND_TRACKS,
      ACTION_PLAY,
      ACTION_PAUSE,
      ACTION_TOGGLE,
      ACTION_STOP,
      ACTION_NEXT,
      ACTION_PREVIOUS,
      ACTION_SEEK,
      ACTION_SPEED,
      ACTION_VOLUME,
      ACTION_REPEAT -> {
        handleAction(action, intent?.getStringExtra(EXTRA_PAYLOAD))
        return START_NOT_STICKY
      }
    }
    if (action == null) {
      val p = player
      if (p == null || p.mediaItemCount == 0) {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        return START_NOT_STICKY
      }
    }
    return result
  }

  private fun ensureForeground() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
        val channel =
          NotificationChannel(
            CHANNEL_ID,
            getString(R.string.app_name),
            NotificationManager.IMPORTANCE_LOW,
          )
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
      }
    }
    val notification =
      NotificationCompat.Builder(this, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_stat_divine)
        .setContentTitle(getString(R.string.app_name))
        .setContentText("Playback")
        .setContentIntent(contentIntent)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  fun postCommand(action: String, payload: String? = null) {
    mainHandler.post { handleAction(action, payload) }
  }

  private fun handleAction(action: String, payload: String?) {
    when (action) {
      ACTION_SET_PLAYLIST -> if (payload != null) handleSetPlaylist(payload)
      ACTION_APPEND_TRACKS -> if (payload != null) handleAppendTracks(payload)
      ACTION_PLAY -> handlePlay()
      ACTION_PAUSE -> handlePause()
      ACTION_TOGGLE -> handleToggle()
      ACTION_STOP -> handleStop()
      ACTION_NEXT -> handleNext()
      ACTION_PREVIOUS -> handlePrevious()
      ACTION_SEEK -> payload?.toLongOrNull()?.let { handleSeek(it) }
      ACTION_SPEED -> payload?.toFloatOrNull()?.let { handleSpeed(it) }
      ACTION_VOLUME -> payload?.toFloatOrNull()?.let { handleVolume(it) }
      ACTION_REPEAT -> if (payload != null) handleRepeat(payload)
    }
  }

  private fun handleSetPlaylist(raw: String) {
    val p = player ?: return
    try {
      val root = JSONObject(raw)
      val arr = root.optJSONArray("tracks") ?: JSONArray()
      val items = ArrayList<MediaItem>()
      for (i in 0 until arr.length()) {
        val t = arr.optJSONObject(i) ?: continue
        val url = t.optString("url", "")
        if (url.isBlank()) continue
        items.add(buildMediaItem(t, t.optInt("queueIndex", i)))
      }
      if (items.isEmpty()) {
        p.stop()
        publishState("stop")
        return
      }
      val startIndex = root.optInt("startIndex", 0).coerceIn(0, items.size - 1)
      val startPos = root.optLong("positionMs", 0L).coerceAtLeast(0L)
      p.setMediaItems(items, startIndex, startPos)
      p.repeatMode = repeatModeFor(root.optString("repeat", "off"))
      val speed = root.optDouble("speed", 1.0).toFloat()
      speedRate = if (speed > 0f && speed.isFinite()) speed else 1f
      applySpeed(p)
      p.volume = root.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1f)
      p.prepare()
      if (root.optBoolean("autoplay", true)) p.play() else p.pause()
      publishState("playlist")
    } catch (t: Throwable) {
      Log.e(TAG, "setPlaylist failed: ${t.message}", t)
    }
  }

  private fun handleAppendTracks(raw: String) {
    val p = player ?: return
    try {
      val root = JSONObject(raw)
      val arr = root.optJSONArray("tracks") ?: return
      val items = ArrayList<MediaItem>()
      for (i in 0 until arr.length()) {
        val t = arr.optJSONObject(i) ?: continue
        val url = t.optString("url", "")
        if (url.isBlank()) continue
        items.add(buildMediaItem(t, t.optInt("queueIndex", i)))
      }
      if (items.isEmpty()) return
      p.addMediaItems(items)
      publishState("playlist")
    } catch (t: Throwable) {
      Log.e(TAG, "appendTracks failed: ${t.message}", t)
    }
  }

  private fun buildMediaItem(t: JSONObject, queueIndex: Int): MediaItem {
    val id = t.optString("id", "")
    val title = t.optString("title", "")
    val artist = t.optString("artist", "")
    val album = t.optString("album", "")
    val durationMs = t.optLong("durationMs", 0L)
    val thumbnail = t.optString("thumbnail", "")
    val source = t.optString("source", "youtube_music")
    val extras =
      Bundle().apply {
        putInt("queueIndex", queueIndex)
        putString("thumbnail", thumbnail)
        putString("source", source)
      }
    val meta = MediaMetadata.Builder()
    meta.setTitle(title)
    meta.setArtist(artist)
    meta.setAlbumTitle(album)
    meta.setExtras(extras)
    if (durationMs > 0L) meta.setDurationMs(durationMs)
    if (thumbnail.startsWith("http://") || thumbnail.startsWith("https://")) {
      meta.setArtworkUri(Uri.parse(thumbnail))
    }
    return MediaItem.Builder()
      .setMediaId(id)
      .setUri(t.optString("url", ""))
      .setMediaMetadata(meta.build())
      .build()
  }

  private fun repeatModeFor(mode: String): Int =
    when (mode) {
      "one" -> Player.REPEAT_MODE_ONE
      else -> Player.REPEAT_MODE_OFF
    }

  private fun repeatLabel(mode: Int): String =
    when (mode) {
      Player.REPEAT_MODE_ONE -> "one"
      Player.REPEAT_MODE_ALL -> "all"
      else -> "off"
    }

  private fun handlePlay() {
    val p = player ?: return
    if (p.mediaItemCount == 0) return
    if (p.playbackState == Player.STATE_ENDED) p.seekTo(0, 0L)
    if (p.playbackState == Player.STATE_IDLE) p.prepare()
    p.play()
    publishState("state")
  }

  private fun handlePause() {
    val p = player ?: return
    p.pause()
    publishState("state")
  }

  private fun handleToggle() {
    val p = player ?: return
    if (p.isPlaying || p.playWhenReady) {
      p.pause()
    } else {
      if (p.mediaItemCount == 0) return
      if (p.playbackState == Player.STATE_ENDED) p.seekTo(0, 0L)
      if (p.playbackState == Player.STATE_IDLE) p.prepare()
      p.play()
    }
    publishState("state")
  }

  private fun handleStop() {
    val p = player
    try {
      p?.stop()
    } catch (_: Throwable) {
    }
    PlaybackBridge.setSnapshot("{}")
    try {
      stopForeground(Service.STOP_FOREGROUND_REMOVE)
    } catch (_: Throwable) {
    }
    stopSelf()
  }

  private fun handleNext() {
    val p = player ?: return
    if (p.mediaItemCount == 0) return
    if (p.currentMediaItemIndex < p.mediaItemCount - 1) {
      p.seekToNextMediaItem()
      publishState("state")
    } else {
      publishState("ended")
    }
  }

  private fun handlePrevious() {
    val p = player ?: return
    if (p.mediaItemCount == 0) return
    if (p.currentPosition > 3000L) {
      p.seekTo(0L)
    } else if (p.currentMediaItemIndex > 0) {
      p.seekToPreviousMediaItem()
    } else {
      p.seekTo(0L)
    }
    publishState("state")
  }

  private fun handleSeek(ms: Long) {
    val p = player ?: return
    if (p.mediaItemCount == 0) return
    p.seekTo(ms.coerceAtLeast(0L))
    publishState("seek")
  }

  private fun handleSpeed(rate: Float) {
    speedRate = if (rate > 0f && rate.isFinite()) rate else 1f
    applySpeed(player)
    publishState("state")
  }

  private fun handleVolume(volume: Float) {
    val p = player ?: return
    p.volume = volume.coerceIn(0f, 1f)
    publishState("state")
  }

  private fun handleRepeat(mode: String) {
    val p = player ?: return
    p.repeatMode = repeatModeFor(mode)
    publishState("state")
  }

  private fun buildSnapshot(): JSONObject {
    val p = player ?: return JSONObject()
    val count = p.mediaItemCount
    val idx = if (count > 0) p.currentMediaItemIndex else -1
    val item = if (idx >= 0) p.currentMediaItem else null
    val meta = item?.mediaMetadata
    val extras = meta?.extras
    val lastExtras =
      if (count > 0) p.getMediaItemAt(count - 1).mediaMetadata.extras else null
    val duration = p.duration
    val durationMs =
      if (duration != C.TIME_UNSET && duration > 0L) duration else (meta?.durationMs ?: 0L)
    val thumb = extras?.getString("thumbnail") ?: ""
    val source = extras?.getString("source") ?: "youtube_music"
    val snap = JSONObject()
    try {
      snap.put("currentIndex", idx)
      snap.put("count", count)
      snap.put("currentQueueIndex", extras?.getInt("queueIndex", -1) ?: -1)
      snap.put("lastQueueIndex", lastExtras?.getInt("queueIndex", -1) ?: -1)
      snap.put("mediaId", item?.mediaId ?: "")
      snap.put("id", item?.mediaId ?: "")
      snap.put("title", meta?.title?.toString() ?: "")
      snap.put("artist", meta?.artist?.toString() ?: "")
      snap.put("album", meta?.albumTitle?.toString() ?: "")
      snap.put("durationMs", durationMs)
      snap.put("thumbnail", thumb)
      snap.put("source", source)
      snap.put("positionMs", p.currentPosition.coerceAtLeast(0L))
      snap.put("isPlaying", p.isPlaying)
      snap.put("playWhenReady", p.playWhenReady)
      snap.put("playbackState", p.playbackState)
      snap.put("speed", p.playbackParameters.speed.toDouble())
      snap.put("volume", p.volume.toDouble())
      snap.put("repeat", repeatLabel(p.repeatMode))
    } catch (_: Throwable) {
    }
    return snap
  }

  private fun publishState(event: String) {
    val snap = buildSnapshot()
    PlaybackBridge.setSnapshot(snap.toString())
    PlaybackBridge.sendEvent(event, snap)
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    PlaybackBridge.setService(null)
    mainHandler.removeCallbacksAndMessages(null)
    ticker.let { mainHandler.removeCallbacks(it) }
    try {
      session?.release()
    } catch (_: Throwable) {
    }
    session = null
    try {
      player?.release()
    } catch (_: Throwable) {
    }
    player = null
    PlaybackBridge.setSnapshot("{}")
    super.onDestroy()
  }
}
