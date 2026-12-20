package com.richdating.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        // Do not log the token. Registration is enabled only after a configured push endpoint is added.
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(NotificationChannel("messages", "Active matches", NotificationManager.IMPORTANCE_HIGH))
        val text = message.notification?.body ?: return
        manager.notify(message.messageId?.hashCode() ?: 1, NotificationCompat.Builder(this, "messages")
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setContentTitle("Rich Dating")
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build())
    }
}
