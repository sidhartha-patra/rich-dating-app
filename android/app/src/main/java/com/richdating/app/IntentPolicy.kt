package com.richdating.app

enum class IntentScreen { AGE, SIGN_IN, CONSENT, PROFILE, DATING }

object IntentPolicy {
    fun screen(adult: Boolean, signedIn: Boolean, consent: Boolean, profileComplete: Boolean): IntentScreen = when {
        !adult -> IntentScreen.AGE
        !signedIn -> IntentScreen.SIGN_IN
        !consent -> IntentScreen.CONSENT
        !profileComplete -> IntentScreen.PROFILE
        else -> IntentScreen.DATING
    }
}
