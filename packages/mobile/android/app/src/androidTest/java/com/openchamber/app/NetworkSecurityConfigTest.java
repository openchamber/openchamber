package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.security.NetworkSecurityPolicy;

import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NetworkSecurityConfigTest {
    @Test
    public void permitsCleartextForLoopbackAndUserConfiguredLanHosts() {
        NetworkSecurityPolicy policy = NetworkSecurityPolicy.getInstance();

        assertTrue(policy.isCleartextTrafficPermitted("127.0.0.1"));
        assertTrue(policy.isCleartextTrafficPermitted("localhost"));
        assertTrue(policy.isCleartextTrafficPermitted("10.0.0.10"));
        assertTrue(policy.isCleartextTrafficPermitted("172.16.0.10"));
        assertTrue(policy.isCleartextTrafficPermitted("192.168.0.10"));
    }
}
