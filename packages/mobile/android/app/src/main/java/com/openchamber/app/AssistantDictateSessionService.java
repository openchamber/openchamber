package com.openchamber.app;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;
import android.service.voice.VoiceInteractionSessionService;

/**
 * The assistant gesture's session. It shows no UI of its own: it opens the app through the
 * unexported Dictate alias, the same path as the app-icon Dictate shortcut, and finishes.
 */
public class AssistantDictateSessionService extends VoiceInteractionSessionService {

    @Override
    public VoiceInteractionSession onNewSession(Bundle args) {
        return new Session(this);
    }

    private static final class Session extends VoiceInteractionSession {

        Session(Context context) {
            super(context);
        }

        @Override
        public void onShow(Bundle args, int showFlags) {
            super.onShow(args, showFlags);
            Context context = getContext();
            // Behind the keyguard the activity would open unseen and record to nobody.
            KeyguardManager keyguard = context.getSystemService(KeyguardManager.class);
            if (keyguard == null || !keyguard.isKeyguardLocked()) {
                Intent intent = new Intent().setClassName(context, DictateShortcut.ALIAS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            }
            finish();
        }
    }
}
