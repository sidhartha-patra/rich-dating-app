package com.richdating.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.NoCredentialException
import androidx.core.net.toUri
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    private var model: RichViewModel? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val viewModel = hiltViewModel<RichViewModel>()
            model = viewModel
            RichApp(viewModel, ::googleSignIn, ::openDeletionPage)
        }
    }

    private fun googleSignIn() {
        if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isBlank()) {
            model?.status("Google Sign-In is not configured; set googleWebClientId.")
            return
        }
        lifecycleScope.launch {
            try {
                val option = GetGoogleIdOption.Builder().setFilterByAuthorizedAccounts(false).setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID).build()
                val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                val result = CredentialManager.create(this@MainActivity).getCredential(this@MainActivity, request)
                if (result.credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) throw IllegalStateException("Unexpected Google credential type")
                val credential = GoogleIdTokenCredential.createFrom(result.credential.data)
                model?.google(credential.idToken)
            } catch (_: NoCredentialException) { model?.status("No Google account is available on this device.") }
            catch (error: Exception) { model?.status(error.message ?: "Google Sign-In failed") }
        }
    }

    private fun openDeletionPage() {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        if (base.isBlank()) { model?.status("Deletion URL is not configured."); return }
        startActivity(Intent(Intent.ACTION_VIEW, "$base/delete-account".toUri()))
    }
}
