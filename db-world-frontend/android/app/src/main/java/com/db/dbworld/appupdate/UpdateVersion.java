package com.db.dbworld.appupdate;

final class UpdateVersion {
    private UpdateVersion() {}

    static Long code(Long longValue, Integer integerValue) {
        if (longValue != null) return longValue;
        return integerValue == null ? null : integerValue.longValue();
    }
}
