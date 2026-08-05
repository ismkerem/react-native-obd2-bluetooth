package com.obd2

/** OBD2 service (mode) identifiers, per SAE J1979. */
enum class Types(val code: String) {
  LatestData("01"),
  FreezeFrame("02"),
  DTCError("03"),
  CleanError("04"),
  OxygenSensorTest("05"),
  SystemMonitoringTest("06"),
  // Mode 07, not 05 — mode 05 returns oxygen sensor test results.
  PendingError("07"),
  ControlOperation("08"),
  VehicleInfo("09"),
  PermanentError("0A"),
}
