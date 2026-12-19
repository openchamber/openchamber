package com.openchamber.app;

import android.media.AudioDeviceInfo;

/** Where a conversation speaks. Communication mode alone picks the earpiece. */
final class VoiceRoute {
    /** Android already sends speech to a wired, USB or hearing device. */
    static final int SYSTEM = AudioDeviceInfo.TYPE_UNKNOWN;

    private VoiceRoute() {}

    static int pick(int... connected) {
        int route = AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
        for (int type : connected) {
            switch (type) {
                case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
                case AudioDeviceInfo.TYPE_BLE_HEADSET:
                    return type;
                case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
                case AudioDeviceInfo.TYPE_USB_HEADSET:
                case AudioDeviceInfo.TYPE_USB_DEVICE:
                case AudioDeviceInfo.TYPE_HEARING_AID:
                    route = SYSTEM;
            }
        }
        return route;
    }
}
