package com.db.dbworld.appupdate;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LiveUpdateRecoveryTest {
    @Test
    public void firstStartAndFailedRestartHaveDifferentActions() {
        assertEquals(LiveUpdateRecovery.StartupAction.START, LiveUpdateRecovery.startupAction(10, 10, false, "bundle", "/updates/bundle"));
        assertEquals(LiveUpdateRecovery.StartupAction.ROLLBACK, LiveUpdateRecovery.startupAction(10, 10, true, "bundle", "/updates/bundle"));
    }

    @Test
    public void apkUpdateClearsAnObsoletePendingBundle() {
        assertEquals(LiveUpdateRecovery.StartupAction.CLEAR, LiveUpdateRecovery.startupAction(10, 11, true, "bundle", "/updates/bundle"));
    }

    @Test
    public void interruptedStagingDoesNotBlockAnUnactivatedBundle() {
        assertEquals(LiveUpdateRecovery.StartupAction.CLEAR, LiveUpdateRecovery.startupAction(10, 10, false, "bundle", "/updates/old"));
        assertEquals(LiveUpdateRecovery.StartupAction.CLEAR, LiveUpdateRecovery.startupAction(10, 10, true, "bundle", ""));
    }

    @Test
    public void onlyBootedPendingBundleCanClearRecoveryState() {
        assertTrue(LiveUpdateRecovery.isPendingBundleReady("bundle", true, "/updates/bundle"));
        assertFalse(LiveUpdateRecovery.isPendingBundleReady("bundle", false, "/updates/bundle"));
        assertFalse(LiveUpdateRecovery.isPendingBundleReady("bundle", true, "/updates/old"));
        assertFalse(LiveUpdateRecovery.isPendingBundleReady("bundle", true, null));
    }
}
