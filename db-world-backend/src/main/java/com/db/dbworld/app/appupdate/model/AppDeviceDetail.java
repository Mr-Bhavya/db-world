package com.db.dbworld.app.appupdate.model;

import java.util.List;

public record AppDeviceDetail(AppDeviceRow device, List<AppDeviceEvent> history) {}
