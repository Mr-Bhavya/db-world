package com.db.dbworld.download;

final class DownloadPolicy {
    private static final long FREE_SPACE_RESERVE = 64L * 1024 * 1024;
    private DownloadPolicy() { }

    static boolean safeFileName(String name) {
        return name != null && !name.trim().isEmpty() && !name.equals(".") && !name.equals("..")
                && !name.contains("/") && !name.contains("\\") && !name.contains("\0")
                && !name.contains("\n") && !name.contains("\r");
    }

    static boolean validChecksum(String checksum) {
        return checksum != null && (checksum.isEmpty() || checksum.matches("sha-256=[a-fA-F0-9]{64}"));
    }

    static long requiredSpace(long bytes, boolean stagingAndPublish) {
        long multiplier = stagingAndPublish ? 2 : 1;
        long safeBytes = Math.max(0, bytes);
        return safeBytes > (Long.MAX_VALUE - FREE_SPACE_RESERVE) / multiplier
                ? Long.MAX_VALUE : safeBytes * multiplier + FREE_SPACE_RESERVE;
    }

    static long requiredTransferSpace(long total, long downloaded) {
        long publish = requiredSpace(total, false);
        long remaining = Math.max(0, Math.max(0, total) - Math.max(0, downloaded));
        return publish > Long.MAX_VALUE - remaining ? Long.MAX_VALUE : publish + remaining;
    }

    static boolean recoverable(String status, boolean manuallyPaused) {
        return !manuallyPaused && ("pending".equals(status) || "running".equals(status) || "paused".equals(status));
    }

    static String visibleStatus(String stored, String transfer) {
        if ("success".equals(stored) || "failed".equals(stored) || "cancelled".equals(stored)) return stored;
        // Transport completion is not public-file completion. Only a committed publish succeeds.
        return "success".equals(transfer) ? stored : transfer;
    }
}
