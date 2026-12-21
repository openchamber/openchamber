package com.openchamber.app;

import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.res.XmlResourceParser;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.HashSet;
import java.util.Set;

@RunWith(AndroidJUnit4.class)
public class RuntimeBackupRulesTest {
    private static final Set<String> RUNTIME_DATA = new HashSet<String>() {{
        add("file:local-linux/");
        add("file:runtime-diagnostics/");
        add("file:runtime-artifacts/");
        add("file:openchamber-workspace/");
        add("sharedpref:openchamber_local_linux_runtime.xml");
        add("sharedpref:openchamber_local_linux_service.xml");
    }};

    @Test
    public void legacyBackupRulesExcludeRuntimeAndWorkspaceData() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(readExclusions(context.getResources().getXml(R.xml.backup_rules)).containsAll(RUNTIME_DATA));
    }

    @Test
    public void modernCloudBackupAndDeviceTransferRulesExcludeRuntimeAndWorkspaceData() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(readExclusions(context.getResources().getXml(R.xml.data_extraction_rules)).containsAll(RUNTIME_DATA));
    }

    private static Set<String> readExclusions(XmlResourceParser parser) throws Exception {
        Set<String> exclusions = new HashSet<>();
        try {
            int event;
            while ((event = parser.next()) != XmlResourceParser.END_DOCUMENT) {
                if (event != XmlResourceParser.START_TAG || !"exclude".equals(parser.getName())) continue;
                exclusions.add(
                    parser.getAttributeValue(null, "domain") + ":" +
                    parser.getAttributeValue(null, "path")
                );
            }
        } finally {
            parser.close();
        }
        return exclusions;
    }
}
