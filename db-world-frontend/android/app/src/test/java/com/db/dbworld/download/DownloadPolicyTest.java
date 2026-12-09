package com.db.dbworld.download;

import org.junit.Test;
import static org.junit.Assert.*;

public class DownloadPolicyTest {
    @Test public void rejectsTraversalAndControlCharactersButPreservesDisplayNames() {
        assertTrue(DownloadPolicy.safeFileName("Movie (2026).mkv"));
        assertFalse(DownloadPolicy.safeFileName("../movie.mkv"));
        assertFalse(DownloadPolicy.safeFileName("..\\movie.mkv"));
        assertFalse(DownloadPolicy.safeFileName(".."));
        assertFalse(DownloadPolicy.safeFileName("file\nname"));
        assertFalse(DownloadPolicy.safeFileName("file\0name"));
        assertFalse(DownloadPolicy.safeFileName(" "));
    }

    @Test public void reservesSpaceForStagingAndPublicCopyAndDoesNotOverflow() {
        long reserve = DownloadPolicy.requiredSpace(0, true);
        assertEquals(reserve + 200, DownloadPolicy.requiredSpace(100, true));
        assertEquals(reserve + 100, DownloadPolicy.requiredSpace(100, false));
        assertEquals(reserve, DownloadPolicy.requiredSpace(-1, false));
        assertEquals(Long.MAX_VALUE, DownloadPolicy.requiredSpace(Long.MAX_VALUE, true));
        assertEquals(Long.MAX_VALUE, DownloadPolicy.requiredSpace(Long.MAX_VALUE, false));
    }

    @Test public void checksumIsOptionalButOnlyKnownSha256FormatIsAccepted() {
        assertTrue(DownloadPolicy.validChecksum(""));
        assertTrue(DownloadPolicy.validChecksum("sha-256=" + "aB09".repeat(16)));
        assertFalse(DownloadPolicy.validChecksum("sha-256=123"));
        assertFalse(DownloadPolicy.validChecksum("md5=" + "ab".repeat(16)));
        assertFalse(DownloadPolicy.validChecksum("sha-256=" + "zz".repeat(32)));
    }

    @Test public void recoveryNeverResumesManuallyPausedOrTerminalItems() {
        for (String status : new String[]{"pending", "running", "paused"}) {
            assertTrue(DownloadPolicy.recoverable(status, false));
            assertFalse(DownloadPolicy.recoverable(status, true));
        }
        for (String status : new String[]{"success", "failed", "cancelled"}) {
            assertFalse(DownloadPolicy.recoverable(status, false));
        }
    }

    @Test public void resumedPartialStillReservesTheEntirePublishedCopy() {
        long reserve = DownloadPolicy.requiredSpace(0, false);
        assertEquals(reserve + 1500, DownloadPolicy.requiredTransferSpace(1000, 500));
        assertEquals(reserve + 1000, DownloadPolicy.requiredTransferSpace(1000, 1000));
        assertEquals(Long.MAX_VALUE, DownloadPolicy.requiredTransferSpace(Long.MAX_VALUE, 0));
    }

    @Test public void transportCompletionCannotMaskPublishingFailureOrProducePrematureSuccess() {
        assertEquals("running", DownloadPolicy.visibleStatus("running", "success"));
        assertEquals("failed", DownloadPolicy.visibleStatus("failed", "success"));
        assertEquals("cancelled", DownloadPolicy.visibleStatus("cancelled", "running"));
        assertEquals("success", DownloadPolicy.visibleStatus("success", "pending"));
        assertEquals("running", DownloadPolicy.visibleStatus("pending", "running"));
    }
}
