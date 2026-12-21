package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;

import org.junit.Test;

public class AndroidAppIdentityTest {
    @Test
    public void parsesTheEffectiveGroupIdFromProcStatus() {
        assertEquals(
            11023,
            AndroidAppIdentity.parseEffectiveGidLine("Gid:\t10234\t11023\t11023\t11023")
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsAProcStatusGidFieldWithoutAnEffectiveId() {
        AndroidAppIdentity.parseEffectiveGidLine("Gid:\t10234");
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsAnOutOfRangeEffectiveGid() {
        AndroidAppIdentity.parseEffectiveGidLine("Gid:\t10234\t999999999999");
    }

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
    public void excludesTheRootGroupFromSupplementaryGroups() {
        assertEquals(
            Arrays.asList(1015, 1028),
            AndroidAppIdentity.parseSupplementaryGroups("Groups:\t0 1015 1028\n")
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
            AndroidAppIdentity.parseSupplementaryGroups("Groups:\t0 1015 1015 1028 -1 invalid 999999999999\n")
        );
    }

    @Test
    public void generatesSetprivArgumentsWithoutGrantingRootGroups() {
        assertEquals("--groups 1015,1028", AndroidAppIdentity.setprivGroupArguments(Arrays.asList(1015, 1028)));
        assertEquals("--clear-groups", AndroidAppIdentity.setprivGroupArguments(Collections.emptyList()));
        assertTrue(!AndroidAppIdentity.setprivGroupArguments(Arrays.asList(1015, 1028)).contains("--groups 0"));
    }
}
