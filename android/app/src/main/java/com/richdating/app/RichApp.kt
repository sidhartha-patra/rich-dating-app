package com.richdating.app

import android.app.NotificationManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@Composable
fun RichApp(model: RichViewModel, onGoogle: () -> Unit, onDeletionPage: () -> Unit) {
    val state by model.state.collectAsState()
    MaterialTheme {
        Scaffold(bottomBar = {
            if (state.signedIn && state.consent && state.profileComplete) {
                NavigationBar {
                    listOf("Dating", "Community", "Inbox", "Settings").forEach { tab ->
                        NavigationBarItem(selected = state.tab == tab, onClick = { model.tab(tab) }, icon = {}, label = { Text(tab) })
                    }
                }
            }
        }) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Rich Dating", style = MaterialTheme.typography.headlineMedium)
                if (state.status.isNotBlank()) Text(state.status, color = MaterialTheme.colorScheme.primary)
                when (IntentPolicy.screen(state.adult, state.signedIn, state.consent, state.profileComplete)) {
                    IntentScreen.AGE -> AgeGate(model)
                    IntentScreen.SIGN_IN -> SignIn(model, onGoogle)
                    IntentScreen.CONSENT -> Consent(model)
                    IntentScreen.PROFILE -> Profile(model)
                    IntentScreen.DATING -> when (state.tab) {
                        "Community" -> Community(state, model)
                        "Inbox" -> Inbox(state, model)
                        "Settings" -> Settings(model, onDeletionPage)
                        else -> Dating(state, model)
                    }
                }
            }
        }
    }
}

@Composable private fun AgeGate(model: RichViewModel) {
    var checked by remember { mutableStateOf(false) }
    Column(Modifier.testTag("age_gate"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Adults 18+ only", style = MaterialTheme.typography.titleLarge)
        Text("This dating service is not for minors. An attestation is not identity verification.")
        Row { Checkbox(checked, { checked = it }); Text("I am 18 or older") }
        Button(onClick = { if (checked) model.adult(true) else model.status("You must be 18 or older to continue.") }) { Text("Continue") }
    }
}

@Composable private fun SignIn(model: RichViewModel, onGoogle: () -> Unit) {
    var email by remember { mutableStateOf("") }
    Text("Sign in to save your progress")
    if (BuildConfig.DEV_AUTH) {
        OutlinedTextField(email, { email = it }, label = { Text("Development email") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = { model.login(email) }) { Text("Development sign-in") }
        Text("Development mode only. Release builds use Google Sign-In.")
    } else Button(onClick = onGoogle) { Text("Continue with Google") }
}

@Composable private fun Consent(model: RichViewModel) {
    var dating by remember { mutableStateOf(false) }
    var analytics by remember { mutableStateOf(false) }
    Text("Itemized consent", style = MaterialTheme.typography.titleLarge)
    Row { Checkbox(dating, { dating = it }); Text("Use my profile to show dating introductions (required)") }
    Row { Checkbox(analytics, { analytics = it }); Text("Optional first-party usage analytics") }
    Button(onClick = { model.consent(dating, analytics) }) { Text("Continue") }
}

@Composable private fun Profile(model: RichViewModel) {
    var name by remember { mutableStateOf("") }
    var weekend by remember { mutableStateOf("") }
    var food by remember { mutableStateOf("") }
    var values by remember { mutableStateOf("") }
    Text("Three prompts, not a blank bio", style = MaterialTheme.typography.titleLarge)
    OutlinedTextField(name, { name = it }, label = { Text("Display name") }, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(weekend, { weekend = it }, label = { Text("A weekend I would love") }, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(food, { food = it }, label = { Text("My go-to food") }, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(values, { values = it }, label = { Text("What matters to me") }, modifier = Modifier.fillMaxWidth())
    Button(onClick = { model.profile(name, weekend, food, values) }) { Text("Save and view drops") }
}

@Composable private fun Dating(state: UiState, model: RichViewModel) {
    Column(Modifier.testTag("dating_drops"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Today's curated introductions", style = MaterialTheme.typography.titleLarge)
        Text("A stable daily cap of 8; no endless feed.")
        if (state.candidates.isEmpty()) Text("No introductions yet. Invite other adult testers to create a local cohort.")
        state.candidates.forEach { candidate ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(candidate.name, style = MaterialTheme.typography.titleMedium)
                    Text(candidate.reasons.joinToString(", "))
                    Button(onClick = { model.like(candidate.id) }) { Text("Like") }
                }
            }
        }
        OutlinedButton(onClick = { model.refresh() }) { Text("Refresh introductions") }
    }
}

@Composable private fun Community(state: UiState, model: RichViewModel) {
    Text("Community / Weekend Mixers", style = MaterialTheme.typography.titleLarge)
    Text("These are sample ideas, not confirmed events or partnerships. An RSVP never implies romantic intent.")
    state.events.forEach { event ->
        var attending by remember(event.id) { mutableStateOf(false) }
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp)) {
                Text(event.title)
                if (event.sample) Text("Sample event")
                Button(onClick = { attending = !attending; model.rsvp(event.id, attending) }) { Text(if (attending) "Cancel RSVP" else "RSVP") }
            }
        }
    }
}

@Composable private fun Inbox(state: UiState, model: RichViewModel) {
    var text by remember { mutableStateOf("") }
    Text("Mutual matches only", style = MaterialTheme.typography.titleLarge)
    if (state.matches.isEmpty()) Text("No mutual matches yet.")
    state.matches.forEach { match ->
        OutlinedButton(onClick = { model.selectMatch(match.id) }) { Text("Chat ${match.other.take(8)}") }
    }
    if (state.selectedMatch != null) {
        val other = state.matches.firstOrNull { it.id == state.selectedMatch }?.other
        state.messages.forEach { message -> Text(if (message.senderId == state.ownId) "You: ${message.text}" else "Them: ${message.text}") }
        OutlinedTextField(text, { text = it }, label = { Text("Message") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = { if (text.isNotBlank()) { model.send(text); text = "" } }) { Text("Send") }
        OutlinedButton(onClick = { model.retry() }) { Text("Retry offline queue") }
        if (other != null) {
            OutlinedButton(onClick = { model.report(other) }) { Text("Report") }
            OutlinedButton(onClick = { model.block(other) }) { Text("Block") }
        }
    }
}

@Composable private fun Settings(model: RichViewModel, onDeletionPage: () -> Unit) {
    val context = LocalContext.current
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    Text("Safety and account controls", style = MaterialTheme.typography.titleLarge)
    Text("Selfie verification is not enabled. No identity-verification claim is made.")
    Text("Paid convenience is not enabled; core introductions are free.")
    OutlinedButton(onClick = { model.status(if (manager.areNotificationsEnabled()) "Notifications enabled. Check OEM battery settings if delivery is unreliable." else "Notifications disabled in Android settings.") }) { Text("Check notification reliability") }
    OutlinedButton(onClick = { model.exit() }) { Text("I found a relationship") }
    OutlinedButton(onClick = onDeletionPage) { Text("Open public deletion page") }
    OutlinedButton(onClick = { model.delete() }) { Text("Delete account") }
}
