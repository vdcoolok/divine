package com.divine.music

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Ongoing status-bar notification for background downloads. Driven from the web layer
 * (GlobalDownloadToast.svelte) through DivineNative.updateDownloadNotification; stays
 * pinned (setOngoing) and updates in place until the app reports that no downloads
 * remain active or paused.
 */
object DownloadNotifications {
  private const val TAG = "DivineDownloads"
  private const val CHANNEL_ID = "divine_downloads"
  private const val NOTIFICATION_ID = 7301

  @Volatile private var showing = false
  @Volatile private var lastPercent = 0
  @Volatile private var lastIndeterminate = false
  @Volatile private var lastTitle = "Downloading music"
  @Volatile private var lastText = ""

  fun update(
    context: Context,
    active: Boolean,
    percent: Int,
    indeterminate: Boolean,
    title: String,
    text: String,
  ) {
    val app = context.applicationContext
    showing = active
    lastPercent = percent.coerceIn(0, 100)
    lastIndeterminate = indeterminate
    lastTitle = title.ifBlank { "Downloading music" }
    lastText = text
    if (!active) {
      clear(app)
      return
    }
    post(app)
  }

  /** Re-posts the last state, e.g. after the user grants POST_NOTIFICATIONS. */
  fun refresh(context: Context) {
    if (!showing) return
    post(context.applicationContext)
  }

  fun clear(context: Context) {
    try {
      NotificationManagerCompat.from(context.applicationContext).cancel(NOTIFICATION_ID)
    } catch (_: Throwable) {
    }
  }

  private fun post(app: Context) {
    val manager = app.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    ensureChannel(manager)
    val launchIntent =
      (app.packageManager.getLaunchIntentForPackage(app.packageName)
        ?: Intent().setClassName(app.packageName, MainActivity::class.java.name)).apply {
        addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
    val pendingFlags =
      PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
    val contentIntent = PendingIntent.getActivity(app, 0, launchIntent, pendingFlags)

    val builder =
      NotificationCompat.Builder(app, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_stat_divine)
        .setContentTitle(lastTitle)
        .setContentText(lastText)
        .setContentIntent(contentIntent)
        .setOngoing(true)
        .setAutoCancel(false)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setShowWhen(false)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    if (lastIndeterminate) {
      builder.setProgress(0, 0, true)
    } else {
      builder.setProgress(100, lastPercent, false)
    }
    try {
      NotificationManagerCompat.from(app).notify(NOTIFICATION_ID, builder.build())
    } catch (t: Throwable) {
      Log.w(TAG, "Could not post download notification: ${t.message}")
    }
  }

  private fun ensureChannel(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel =
      NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Progress for downloads running in the background"
        setShowBadge(false)
        enableVibration(false)
        setSound(null, null)
      }
    manager.createNotificationChannel(channel)
  }
}
