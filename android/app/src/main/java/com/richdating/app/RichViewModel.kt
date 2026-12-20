package com.richdating.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

data class UiState(
    val adult: Boolean = false,
    val signedIn: Boolean = false,
    val consent: Boolean = false,
    val profileComplete: Boolean = false,
    val tab: String = "Dating",
    val status: String = "",
    val candidates: List<Candidate> = emptyList(),
    val events: List<Mixer> = emptyList(),
    val matches: List<MatchItem> = emptyList(),
    val messages: List<ChatMessage> = emptyList(),
    val selectedMatch: String? = null,
    val ownId: String = "",
)

@HiltViewModel
class RichViewModel @Inject constructor(private val repository: RichRepository) : ViewModel() {
    private val _state = MutableStateFlow(UiState())
    val state = _state.asStateFlow()

    init {
        if (repository.signedIn()) {
            _state.update { it.copy(adult = true, signedIn = true) }
            refresh()
        }
        viewModelScope.launch {
            repository.messages.collect { message ->
                _state.update { current -> if (current.selectedMatch == message.matchId) current.copy(messages = (current.messages + message).distinctBy { it.id }) else current }
            }
        }
    }

    private fun work(action: suspend () -> Unit) = viewModelScope.launch {
        try { action() } catch (error: Exception) { _state.update { it.copy(status = error.message ?: "Something went wrong") } }
    }

    fun adult(value: Boolean) { _state.update { it.copy(adult = value, status = "") } }
    fun tab(value: String) { _state.update { it.copy(tab = value) }; if (value == "Inbox") refreshMatches() }
    fun status(value: String) { _state.update { it.copy(status = value) } }

    fun login(email: String) = work {
        repository.signIn(email, _state.value.adult)
        _state.update { it.copy(signedIn = true) }
        refresh()
    }

    fun google(idToken: String) = work {
        repository.googleSignIn(idToken, _state.value.adult)
        _state.update { it.copy(signedIn = true) }
        refresh()
    }

    fun consent(dating: Boolean, analytics: Boolean) = work {
        if (!dating) { status("Dating consent is required to continue."); return@work }
        repository.consent(dating, analytics)
        refresh()
    }

    fun profile(name: String, weekend: String, food: String, values: String) = work {
        repository.profile(name, weekend, food, values)
        refresh()
    }

    fun refresh() = work {
        val me = repository.me()
        repository.track("session_active")
        val profile = me.optJSONObject("profile")
        val consent = me.optBoolean("consent", false)
        val complete = profile != null && profile.optJSONObject("prompts")?.length() == 3
        _state.update { it.copy(consent = consent, profileComplete = complete, ownId = me.getString("id")) }
        repository.connect()
        if (complete && consent) {
            val drops = repository.drops()
            _state.update { it.copy(candidates = drops) }
        }
        val events = repository.events()
        _state.update { it.copy(events = events) }
        if (complete && consent) refreshMatches()
    }

    private fun refreshMatches() = work {
        val matches = repository.matches()
        _state.update { it.copy(matches = matches) }
    }

    fun like(id: String) = work {
        val matched = repository.like(id)
        _state.update { it.copy(status = if (matched) "It is a mutual match. Open Inbox." else "Interest saved; chat unlocks only after mutual opt-in.") }
        refreshMatches()
    }

    fun selectMatch(id: String) = work {
        val messages = repository.history(id)
        _state.update { it.copy(selectedMatch = id, messages = messages) }
        repository.connect()
    }

    fun send(text: String) = work {
        val match = _state.value.selectedMatch ?: return@work
        val sent = repository.send(match, text)
        _state.update { it.copy(status = if (sent) "Message sent" else "Message queued offline; retry when connected.") }
        if (sent) selectMatch(match)
    }

    fun retry() = work {
        val count = repository.flushOutbox()
        status("$count queued message(s) delivered")
    }

    fun rsvp(id: String, attending: Boolean) = work {
        repository.rsvp(id, attending)
        status(if (attending) "RSVP saved" else "RSVP removed")
    }

    fun block(id: String) = work { repository.block(id); status("User blocked"); refreshMatches() }
    fun report(id: String) = work { repository.report(id, "other"); status("Report submitted") }
    fun exit() = work { repository.exit("found_relationship"); status("Win-back notifications suppressed") }
    fun delete() = work {
        repository.delete()
        repository.disconnect()
        _state.value = UiState(status = "Account deleted")
    }
}
