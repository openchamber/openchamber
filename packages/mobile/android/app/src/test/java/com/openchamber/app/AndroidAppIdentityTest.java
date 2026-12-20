package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.Test;

public class AndroidAppIdentityTest {
    @Test
    public void parsesTheSupplementaryGroupsFieldFromProcStatus() {
        assertEquals(
            Arrays.asList(1015, 1028, 3003),
            AndroidAppIdentity.parseSupplementaryGroups(
                "Name:\tapp_process\nUid:\t10234\t10234\t10234\t10234\nGroups:\t1015 1028 3003\n"
            )
        );
    }

    @Test
    public void handlesAnAppWithNoSupplementaryGroups() {
        assertEquals(
            Collections.emptyList(),
            AndroidAppIdentity.parseSupplementaryGroups("Name:\tapp_process\nGroups:\n")
        );
    }

    @Test
    public void ignoresDuplicateGroupsAndKeepsOnlyValidNumericIds() {
        assertEquals(
            Arrays.asList(1015, 1028),
            AndroidAppIdentity.parseSupplementaryGroups("Groups:\t1015 1015 1028 -1 invalid 999999999999\n")
        );
    }

    @Test
    public void generatesSetprivArgumentsWithoutGrantingRootGroups() {
        assertEquals("--groups 1015,1028", AndroidAppIdentity.setprivGroupArguments(Arrays.asList(1015, 1028)));
        assertEquals("--clear-groups", AndroidAppIdentity.setprivGroupArguments(Collections.emptyList()));
        assertTrue(!AndroidAppIdentity.setprivGroupArguments(Arrays.asList(1015, 1028)).contains("--groups 0"));
    }
}
