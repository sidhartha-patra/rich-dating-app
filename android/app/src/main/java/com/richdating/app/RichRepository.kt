package com.richdating.app

import android.content.Context
import android.util.Log
import androidx.core.content.edit
import androidx.room.Room
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.IOException
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class Candidate(val id: String, val name: String, val reasons: List<String>)
data class MatchItem(val id: String, val other: String)
data class ChatMessage(val id: String, val matchId: String, val senderId: String, val text: String)
data class Mixer(val id: String, val title: String, val sample: Boolean)

@Singleton
class RichRepository @Inject constructor(@ApplicationContext private val context: Context) {
    private val client = OkHttpClient()
    private val database = Room.databaseBuilder(context, RichDatabase::class.java, "rich-dating.db").build()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val preferences by lazy {
        val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(context, "rich-session", key, EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV, EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
    }
    private val _messages = MutableSharedFlow<ChatMessage>(extraBufferCapacity = 20)
    val messages = _messages.asSharedFlow()
    private var socket: WebSocket? = null
    private var reconnect = false

    private fun token(): String? = preferences.getString("token", null)
    fun signedIn(): Boolean = token() != null

    private suspend fun call(method: String, path: String, body: JSONObject? = null, authenticated: Boolean = true, retry: Boolean = true): JSONObject {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        check(base.isNotBlank()) { "Backend URL is not configured. Set apiBaseUrl for the release build." }
        val builder = Request.Builder().url("$base$path")
        if (authenticated) token()?.let { builder.header("Authorization", "Bearer $it") }
        val payload = body?.toString()?.toRequestBody("application/json".toMediaType())
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post(payload ?: "{}".toRequestBody("application/json".toMediaType()))
            "PUT" -> builder.put(payload ?: "{}".toRequestBody("application/json".toMediaType()))
            "DELETE" -> builder.delete(payload)
        }
        val response = await(client.newCall(builder.build()))
        response.use {
            val text = it.body?.string().orEmpty()
            if (it.code == 401 && authenticated && retry && refresh()) return call(method, path, body, authenticated, false)
            if (!it.isSuccessful) throw IOException(JSONObject(text.ifBlank { "{}" }).optString("error", "request_failed"))
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        }
    }

    private suspend fun await(call: Call): Response = suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (continuation.isActive) continuation.resumeWithException(e)
            }
            override fun onResponse(call: Call, response: Response) { continuation.resume(response) }
        })
    }

    private fun saveSession(data: JSONObject) {
        preferences.edit { putString("token", data.getString("token")); putString("refresh", data.getString("refreshToken")) }
    }

    suspend fun signIn(email: String, adult: Boolean) {
        check(BuildConfig.DEV_AUTH) { "Development sign-in is disabled in release builds." }
        saveSession(call("POST", "/auth/dev", JSONObject().put("email", email).put("adult", adult), false))
    }

    suspend fun googleSignIn(idToken: String, adult: Boolean) {
        saveSession(call("POST", "/auth/google", JSONObject().put("idToken", idToken).put("adult", adult), false))
    }

    private suspend fun refresh(): Boolean {
        val previous = preferences.getString("refresh", null) ?: return false
        return try {
            saveSession(call("POST", "/auth/refresh", JSONObject().put("refreshToken", previous), false, false))
            true
        } catch (_: Exception) { false }
    }

    suspend fun me(): JSONObject = call("GET", "/me")

    suspend fun consent(dating: Boolean, analytics: Boolean) {
        call("POST", "/consent", JSONObject().put("noticeVersion", "2026-12").put("purposes", JSONObject().put("dating", dating).put("analytics", analytics)))
        preferences.edit { putBoolean("analytics", analytics) }
    }

    suspend fun profile(name: String, weekend: String, food: String, values: String) {
        call("PUT", "/profile", JSONObject().put("displayName", name).put("intent", "relationship").put("prompts", JSONObject().put("weekend", weekend).put("food", food).put("values", values)))
        track("onboarding_step", "step" to "completed")
        track("prompt_completed")
    }

    suspend fun drops(): List<Candidate> {
        val result = call("GET", "/drops").getJSONArray("candidates")
        if (result.length() > 0 && !preferences.getBoolean("first_drop", false)) {
            track("first_drop_unlocked")
            preferences.edit { putBoolean("first_drop", true) }
        }
        return (0 until result.length()).map { index ->
            val row = result.getJSONObject(index)
            val reasons = row.optJSONArray("reasonCodes") ?: JSONArray()
            Candidate(row.getString("userId"), row.getString("displayName"), (0 until reasons.length()).map { reasons.getString(it) })
        }
    }

    suspend fun like(id: String): Boolean = call("POST", "/matches", JSONObject().put("targetId", id)).getBoolean("matched")

    suspend fun matches(): List<MatchItem> {
        val own = me().getString("id")
        val rows = call("GET", "/matches").getJSONArray("matches")
        return (0 until rows.length()).map { index ->
            val row = rows.getJSONObject(index)
            val users = row.getJSONArray("users")
            val other = (0 until users.length()).map { users.getString(it) }.first { it != own }
            MatchItem(row.getString("id"), other)
        }
    }

    suspend fun history(matchId: String): List<ChatMessage> {
        val rows = call("GET", "/matches/$matchId/messages").getJSONArray("messages")
        val messages = (0 until rows.length()).map { index -> parseMessage(rows.getJSONObject(index)) }
        if (messages.size >= 3 && messages.map { it.senderId }.distinct().size >= 2 && !preferences.getBoolean("mutual:$matchId", false)) {
            track("chat_mutual_3msg")
            preferences.edit { putBoolean("mutual:$matchId", true) }
        }
        return messages
    }

    private fun parseMessage(row: JSONObject) = ChatMessage(row.getString("id"), row.getString("matchId"), row.getString("senderId"), row.getString("text"))

    suspend fun send(matchId: String, text: String): Boolean {
        val message = OutboxMessage(UUID.randomUUID().toString(), matchId, text)
        database.outbox().enqueue(message)
        return try {
            val sent = deliver(message)
            if (sent && !preferences.getBoolean("opener:$matchId", false)) {
                track("opener_sent")
                preferences.edit { putBoolean("opener:$matchId", true) }
            }
            sent
        } catch (_: Exception) { false }
    }

    private suspend fun deliver(message: OutboxMessage): Boolean {
        call("POST", "/matches/${message.matchId}/messages", JSONObject().put("clientMessageId", message.id).put("text", message.text))
        database.outbox().delivered(message.id)
        return true
    }

    suspend fun flushOutbox(): Int {
        var delivered = 0
        for (message in database.outbox().pending()) {
            try { if (deliver(message)) delivered++ } catch (_: Exception) { break }
        }
        return delivered
    }

    suspend fun events(): List<Mixer> {
        val rows = call("GET", "/events", authenticated = false).getJSONArray("events")
        return (0 until rows.length()).map { index ->
            val row = rows.getJSONObject(index)
            Mixer(row.getString("id"), row.getString("title"), row.optBoolean("sample", false))
        }
    }

    suspend fun rsvp(id: String, attending: Boolean) {
        call("POST", "/events/$id/rsvp", JSONObject().put("attending", attending))
        if (attending) track("offline_mixer_rsvp")
    }

    suspend fun block(id: String) { call("POST", "/blocks", JSONObject().put("targetId", id)) }
    suspend fun report(id: String, reason: String) { call("POST", "/reports", JSONObject().put("targetId", id).put("reason", reason)) }
    suspend fun exit(reason: String) { call("POST", "/account/exit", JSONObject().put("reason", reason)); track("exit_reason") }
    suspend fun delete() { call("DELETE", "/account"); preferences.edit { clear() } }

    suspend fun track(name: String, vararg fields: Pair<String, String>) {
        if (!preferences.getBoolean("analytics", false)) return
        val data = JSONObject()
        fields.forEach { (key, value) -> data.put(key, value) }
        try { call("POST", "/analytics", JSONObject().put("name", name).put("fields", data)) }
        catch (error: Exception) { Log.w("RichDating", "Optional analytics failed: ${error.message}") }
    }

    fun connect() {
        if (reconnect) return
        reconnect = true
        scope.launch { connectLoop() }
    }

    fun disconnect() { reconnect = false; socket?.close(1000, "closed"); socket = null }

    private suspend fun connectLoop() {
        var wait = 1000L
        while (reconnect) {
            val base = BuildConfig.API_BASE_URL
            val value = token()
            if (base.isBlank() || value == null) return
            val url = base.replaceFirst("http://", "ws://").replaceFirst("https://", "wss://").trimEnd('/') + "/ws"
            val closed = kotlinx.coroutines.CompletableDeferred<Unit>()
            val request = Request.Builder().url(url).header("Authorization", "Bearer $value").build()
            socket = client.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    wait = 1000L
                    scope.launch { flushOutbox() }
                }
                override fun onMessage(webSocket: WebSocket, text: String) {
                    try {
                        val data = JSONObject(text)
                        if (data.optString("type") == "message") _messages.tryEmit(parseMessage(data.getJSONObject("message")))
                    } catch (_: Exception) { /* Ignore malformed push frames; HTTP history remains authoritative. */ }
                }
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (!closed.isCompleted) closed.complete(Unit)
                }
                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (!closed.isCompleted) closed.complete(Unit)
                }
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(code, reason)
                }
            })
            closed.await()
            delay(wait)
            if (reconnect) wait = (wait * 2).coerceAtMost(30_000)
        }
    }
}
