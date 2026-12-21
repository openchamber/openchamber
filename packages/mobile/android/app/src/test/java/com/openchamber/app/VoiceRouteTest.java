package com.openchamber.app;

import static android.media.AudioDeviceInfo.TYPE_BLE_HEADSET;
import static android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO;
import static android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
import static android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
import static android.media.AudioDeviceInfo.TYPE_HEARING_AID;
import static android.media.AudioDeviceInfo.TYPE_USB_HEADSET;
import static android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES;
import static android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET;
import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class VoiceRouteTest {

    @Test
    public void speaksThroughTheLoudspeakerWithoutAHeadset() {
        assertEquals(TYPE_BUILTIN_SPEAKER, VoiceRoute.pick(TYPE_BUILTIN_EARPIECE, TYPE_BUILTIN_SPEAKER));
    }

    @Test
    public void leavesWiredUsbAndHearingDevicesToAndroid() {
        for (int type : new int[]{TYPE_WIRED_HEADSET, TYPE_WIRED_HEADPHONES, TYPE_USB_HEADSET, TYPE_HEARING_AID}) {
            assertEquals(VoiceRoute.SYSTEM, VoiceRoute.pick(TYPE_BUILTIN_EARPIECE, TYPE_BUILTIN_SPEAKER, type));
        }
    }

    @Test
    public void prefersABluetoothHeadset() {
        assertEquals(TYPE_BLUETOOTH_SCO, VoiceRoute.pick(TYPE_WIRED_HEADPHONES, TYPE_BUILTIN_SPEAKER, TYPE_BLUETOOTH_SCO));
        assertEquals(TYPE_BLE_HEADSET, VoiceRoute.pick(TYPE_BLE_HEADSET, TYPE_BUILTIN_SPEAKER));
    }
}
