package com.openchamber.app;

import android.service.voice.VoiceInteractionService;
import android.service.voice.VoiceInteractionSession;

/**
 * Makes OpenChamber selectable as the digital assistant (Settings → Apps → Default apps →
 * Digital assistant app, which the press-and-hold power button gesture uses). The system starts a
 * session from {@link AssistantDictateSessionService} each time the gesture fires. Only the
 * system can bind it (BIND_VOICE_INTERACTION).
 */
public class AssistantDictateService extends VoiceInteractionService {

    @Override
    public void onReady() {
        super.onReady();
        // The session only opens the app. Without this, every press would have the system
        // capture the foreground app's text and a screenshot and hand them to this process.
        setDisabledShowContext(VoiceInteractionSession.SHOW_WITH_ASSIST | VoiceInteractionSession.SHOW_WITH_SCREENSHOT);
    }
}
