package com.openchamber.app;

import android.content.Intent;
import android.os.RemoteException;
import android.speech.RecognitionService;
import android.speech.SpeechRecognizer;

/**
 * Android refuses an assistant whose voice-interaction metadata names no recognition service, so
 * {@link AssistantDictateService} needs one. OpenChamber transcribes on its server and offers no
 * on-device recognizer, so every request is refused at once.
 */
public class AssistantRecognitionService extends RecognitionService {

    @Override
    protected void onStartListening(Intent recognizerIntent, Callback listener) {
        try {
            listener.error(SpeechRecognizer.ERROR_CLIENT);
        } catch (RemoteException ignored) {
            // The caller is gone; there is nobody to tell.
        }
    }

    @Override
    protected void onStopListening(Callback listener) {}

    @Override
    protected void onCancel(Callback listener) {}
}
