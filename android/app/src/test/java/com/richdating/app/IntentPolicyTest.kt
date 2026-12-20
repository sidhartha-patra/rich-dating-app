package com.richdating.app

import org.junit.Assert.assertEquals
import org.junit.Test

class IntentPolicyTest {
    @Test fun adultConsentAndProfileMustPrecedeDating() {
        assertEquals(IntentScreen.AGE, IntentPolicy.screen(false, false, false, false))
        assertEquals(IntentScreen.SIGN_IN, IntentPolicy.screen(true, false, false, false))
        assertEquals(IntentScreen.CONSENT, IntentPolicy.screen(true, true, false, false))
        assertEquals(IntentScreen.PROFILE, IntentPolicy.screen(true, true, true, false))
        assertEquals(IntentScreen.DATING, IntentPolicy.screen(true, true, true, true))
    }
}
