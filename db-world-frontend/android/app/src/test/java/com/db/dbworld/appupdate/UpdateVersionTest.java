package com.db.dbworld.appupdate;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

public class UpdateVersionTest {
    @Test public void acceptsLongBridgeValue() {
        assertEquals(Long.valueOf(2_147_483_648L), UpdateVersion.code(2_147_483_648L, null));
    }

    @Test public void convertsIntegerBridgeValueToLong() {
        assertEquals(Long.valueOf(29_951_614L), UpdateVersion.code(null, 29_951_614));
    }

    @Test public void rejectsMissingBridgeValue() {
        assertNull(UpdateVersion.code(null, null));
    }
}
