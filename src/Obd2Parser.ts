import { Obd2Pid } from "./types/pids";

export class Obd2Parser {

  /** Reinterprets a 16-bit unsigned value as a two's-complement signed value. */
  private static toSigned16(value: number): number {
    return value >= 0x8000 ? value - 0x10000 : value;
  }

  public static parseHexStringToBytes(raw: string, pid?: string): number[] {
    let clean = raw.replace(/[\r\n\s>]/g, '').toUpperCase();

    if (pid) {
      const expectedHeader = `41${pid.toUpperCase()}`;
      const startIndex = clean.indexOf(expectedHeader);
      if (startIndex !== -1) {
        clean = clean.substring(startIndex);
      }
    }

    const bytes: number[] = [];
    for (let i = 0; i < clean.length; i += 2) {
      const hexPair = clean.substring(i, i + 2);
      if (hexPair.length === 2 && /^[0-9A-F]{2}$/.test(hexPair)) {
        bytes.push(parseInt(hexPair, 16));
      } else {
        break;
      }
    }
    return bytes;
  }

  public static calculateValue(pid: Obd2Pid | string, bytes: number[]): number | null {

    if (bytes.length < 3 || bytes[0] !== 0x41) {
      return null;
    }

    const A = bytes.length > 2 ? (bytes[2] ?? 0) : 0;
    const B = bytes.length > 3 ? (bytes[3] ?? 0) : 0;
    const C = bytes.length > 4 ? (bytes[4] ?? 0) : 0;
    const D = bytes.length > 5 ? (bytes[5] ?? 0) : 0;
    const E = bytes.length > 6 ? (bytes[6] ?? 0) : 0;

    switch (pid) {

      // --- PID 0C: RPM — ((A*256)+B) / 4 → unit: rpm ---
      case Obd2Pid.RPM:
        return ((A * 256) + B) / 4;

      // --- PID 0D: Speed — A → unit: km/h ---
      case Obd2Pid.SPEED:
        return A;

      // --- PID 03: Fuel System Status — bit-encoded, return A as raw ---
      case Obd2Pid.FUEL_SYSTEM_STATUS:
        return A;

      // --- PID 04: Engine Load — A/2.55 → unit: % ---
      case Obd2Pid.ENGINE_LOAD:
        return A / 2.55;

      // --- PID 05: Coolant Temp / 0F: Intake Temp / 46: Ambient Temp / 5C: Oil Temp — A-40 → unit: °C ---
      case Obd2Pid.COOLANT_TEMPERATURE:
      case Obd2Pid.INTAKE_TEMPERATURE:
      case Obd2Pid.AMBIENT_AIR_TEMPERATURE:
      case Obd2Pid.ENGINE_OIL_TEMPERATURE:
      case Obd2Pid.MANIFOLD_SURFACE_TEMPERATURE:
        return A - 40;

      // --- PIDs 06-09: Short/Long Term Fuel Trim — ((A-128)*100)/128 → unit: % ---
      case Obd2Pid.SHORT_TERM_FUEL_TRIM_BANK_1:
      case Obd2Pid.LONG_TERM_FUEL_TRIM_BANK_1:
      case Obd2Pid.SHORT_TERM_FUEL_TRIM_BANK_2:
      case Obd2Pid.LONG_TERM_FUEL_TRIM_BANK_2:
      // --- PID 2D: EGR Error — same formula ---
      case Obd2Pid.EGR_ERROR:
      // --- PIDs 55-58: Secondary O2 Sensor Trims — same formula ---
      case Obd2Pid.SHORT_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_1:
      case Obd2Pid.LONG_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_1:
      case Obd2Pid.SHORT_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_2:
      case Obd2Pid.LONG_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_2:
        return ((A - 128) * 100) / 128;

      // --- PID 0A: Fuel Pressure — A*3 → unit: kPa ---
      case Obd2Pid.FUEL_PRESSURE:
        return A * 3;

      // --- PID 0B: Intake Manifold Absolute Pressure — A → unit: kPa ---
      case Obd2Pid.MANIFOLD_PRESSURE:
      // --- PID 33: Absolute Barometric Pressure — A → unit: kPa ---
      case Obd2Pid.ABSOLUTE_BAROMETRIC_PRESSURE:
      // --- PID 30: Warmups since codes cleared — A ---
      case Obd2Pid.WARMUPS_SINCE_CODES_CLEARED:
      // --- PID 12: Commanded secondary air status — A (bit-encoded) ---
      case Obd2Pid.COMMANDED_SECONDARY_AIR_STATUS:
      // --- PID 13: O2 Sensors present (2 banks) — A (bit-encoded) ---
      case Obd2Pid.OXYGEN_SENSORS_PRESENT_2_BANKS:
      // --- PID 1C: OBD standards — A (enum value) ---
      case Obd2Pid.OBD_STANDARDS:
      // --- PID 1D: O2 sensors present (4 banks) — A (bit-encoded) ---
      case Obd2Pid.OXYGEN_SENSORS_PRESENT_4_BANKS:
      // --- PID 1E: Auxiliary input status — A (bit 0 = PTO active) ---
      case Obd2Pid.AUXILIARY_INPUT_STATUS:
      // --- PID 51: Fuel type — A (enum) ---
      case Obd2Pid.FUEL_TYPE:
      // --- PID C8: NOx warning lamp — A (bit-encoded) ---
      case Obd2Pid.NOX_CONTROL_DIAGNOSTIC_WARNING_LAMP:
        return A;

      // --- PID 0E: Timing Advance — (A/2)-64 → unit: ° before TDC ---
      case Obd2Pid.TIMING_ADVANCE:
        return (A / 2) - 64;

      // --- PID 10: MAF Air Flow Rate — ((A*256)+B)/100 → unit: g/s ---
      case Obd2Pid.MAF:
        return ((A * 256) + B) / 100;

      // --- PID 66: MAF sensor — A is a support bitmask, sensor A is in B/C:
      //     ((B*256)+C)/32 → unit: g/s ---
      case Obd2Pid.MASS_AIR_FLOW_SENSOR:
        return ((B * 256) + C) / 32;

      // --- PID 87: Intake manifold absolute pressure — A is a support bitmask,
      //     sensor A is in B/C: ((B*256)+C)/32 → unit: kPa ---
      case Obd2Pid.INTAKE_MANIFOLD_ABSOLUTE_PRESSURE:
        return ((B * 256) + C) / 32;

      // --- PID A4: Transmission actual gear — A is a support bitmask,
      //     the ratio is in C/D: ((C*256)+D)/1000 → unit: ratio ---
      case Obd2Pid.TRANSMISSION_ACTUAL_GEAR:
        return ((C * 256) + D) / 1000;

      // --- PID 11: Throttle Position / 45: Relative Throttle / 47-4C: Absolute/Pedal pos ---
      // Formula: 100*A/255 → unit: %
      case Obd2Pid.THROTTLE_POSITION:
      case Obd2Pid.FUEL_LEVEL:
      case Obd2Pid.COMMANDED_EGR:
      case Obd2Pid.COMMANDED_EVAPORATIVE_PURGE:
      case Obd2Pid.RELATIVE_THROTTLE_POSITION:
      case Obd2Pid.ABSOLUTE_THROTTLE_POSITION_B:
      case Obd2Pid.ABSOLUTE_THROTTLE_POSITION_C:
      case Obd2Pid.ACCELERATOR_PEDAL_POSITION_D:
      case Obd2Pid.ACCELERATOR_PEDAL_POSITION_E:
      case Obd2Pid.ACCELERATOR_PEDAL_POSITION_F:
      case Obd2Pid.COMMANDED_THROTTLE_ACTUATOR:
      // --- PID 52: Ethanol fuel % ---
      case Obd2Pid.ETHANOL_FUEL_PERCENTAGE:
      // --- PID 5A: Relative accelerator pedal position ---
      case Obd2Pid.RELATIVE_ACCELERATOR_PEDAL_POSITION:
      // --- PID 5B: Hybrid battery pack remaining life ---
      case Obd2Pid.HYBRID_BATTERY_PACK_REMAINING_LIFE:
      // --- PID 8D: Throttle position G ---
      case Obd2Pid.THROTTLE_POSITION_G:
        return (A * 100) / 255;

      // --- PIDs 14-1B: O2 Sensor Voltage+STFT — A/200 for voltage (ignore B for STFT) ---
      case Obd2Pid.OXYGEN_SENSOR_1:
      case Obd2Pid.OXYGEN_SENSOR_2:
      case Obd2Pid.OXYGEN_SENSOR_3:
      case Obd2Pid.OXYGEN_SENSOR_4:
      case Obd2Pid.OXYGEN_SENSOR_5:
      case Obd2Pid.OXYGEN_SENSOR_6:
      case Obd2Pid.OXYGEN_SENSOR_7:
      case Obd2Pid.OXYGEN_SENSOR_8:
        return A / 200; // Voltage in volts (0–1.275V)

      // --- PID 1F / 21 / 31: Run time / Distance with MIL / Distance since clear — (A*256)+B → unit: sec or km ---
      case Obd2Pid.RUN_TIME_SINCE_ENGINE_START:
      case Obd2Pid.DISTANCE_TRAVELED_WITH_MIL_ON:
      case Obd2Pid.DISTANCE_TRAVELED_SINCE_CODES_CLEARED:
      // --- PID 4D / 4E: Time run with MIL / Time since codes cleared — (A*256)+B → unit: min ---
      case Obd2Pid.TIME_RUN_WITH_MIL_ON:
      case Obd2Pid.TIME_SINCE_TROUBLE_CODES_CLEARED:
      // --- PID 63: Reference Torque — (A*256)+B → unit: Nm ---
      case Obd2Pid.REFERENCE_TORQUE:
        return (A * 256) + B;

      // --- PID 22: Fuel Rail Pressure (vacuum) — ((A*256)+B)*0.079 → unit: kPa ---
      case Obd2Pid.FUEL_RAIL_PRESSURE:
        return ((A * 256) + B) * 0.079;

      // --- PID 23 / 59: Fuel Rail Gauge/Absolute Pressure — ((A*256)+B)*10 → unit: kPa ---
      case Obd2Pid.FUEL_RAIL_GAUGE_PRESSURE:
      case Obd2Pid.FUEL_RAIL_ABSOLUTE_PRESSURE:
        return ((A * 256) + B) * 10;

      // --- PIDs 24-2B: O2 Sensor (A/B wide range) — equivalence ratio = (2/65536)*(A*256+B) ---
      case Obd2Pid.OXYGEN_SENSOR_1_AB:
      case Obd2Pid.OXYGEN_SENSOR_2_AB:
      case Obd2Pid.OXYGEN_SENSOR_3_AB:
      case Obd2Pid.OXYGEN_SENSOR_4_AB:
      case Obd2Pid.OXYGEN_SENSOR_5_AB:
      case Obd2Pid.OXYGEN_SENSOR_6_AB:
      case Obd2Pid.OXYGEN_SENSOR_7_AB:
      case Obd2Pid.OXYGEN_SENSOR_8_AB:
        return (2 / 65536) * ((A * 256) + B); // Equivalence ratio

      // --- PID 32: EVAP system vapor pressure — signed 16-bit / 4 → unit: Pa
      //     (0x0000 must decode to 0 Pa, so A/B is two's complement, not biased) ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE:
        return this.toSigned16((A * 256) + B) / 4;

      // --- PIDs 34-3B: O2 Sensor C/D — equivalence ratio = (2/65536)*(A*256+B) ---
      case Obd2Pid.OXYGEN_SENSOR_1_CD:
      case Obd2Pid.OXYGEN_SENSOR_2_CD:
      case Obd2Pid.OXYGEN_SENSOR_3_CD:
      case Obd2Pid.OXYGEN_SENSOR_4_CD:
      case Obd2Pid.OXYGEN_SENSOR_5_CD:
      case Obd2Pid.OXYGEN_SENSOR_6_CD:
      case Obd2Pid.OXYGEN_SENSOR_7_CD:
      case Obd2Pid.OXYGEN_SENSOR_8_CD:
        return (2 / 65536) * ((A * 256) + B); // Equivalence ratio

      // --- PIDs 3C-3F: Catalyst Temperature — ((A*256)+B)/10 - 40 → unit: °C ---
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_1_SENSOR_1:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_2_SENSOR_1:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_1_SENSOR_2:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_2_SENSOR_2:
        return (((A * 256) + B) / 10) - 40;

      // --- PID 42: Control Module Voltage — ((A*256)+B)/1000 → unit: V ---
      case Obd2Pid.CONTROL_MODULE_VOLTAGE:
        return ((A * 256) + B) / 1000;

      // --- PID 43: Absolute Load Value — ((A*256)+B)*100/255 → unit: % ---
      case Obd2Pid.ABSOLUTE_LOAD_VALUE:
        return (((A * 256) + B) * 100) / 255;

      // --- PID 44: Fuel/Air Commanded Equivalence Ratio — (2/65536)*((A*256)+B) ---
      case Obd2Pid.FUEL_AIR_COMMANDED_EQUIVALENCE_RATIO:
        return (2 / 65536) * ((A * 256) + B);

      // --- PID 4F: Max value fuel/air equivalence ratio — A (ratio), B (voltage), C (current), D (pressure*10) ---
      case Obd2Pid.MAX_VALUE_FUEL_AIR_EQUIVALENCE_RATIO:
        return A; // Returns A (ratio 0-255)

      // --- PID 50: Max air flow rate from MAF — A*10 → unit: g/s ---
      case Obd2Pid.MAX_VALUE_AIR_FLOW_RATE:
        return A * 10;

      // --- PID 53: Absolute EVAP vapor pressure — ((A*256)+B)/200 → unit: kPa ---
      case Obd2Pid.ABSOLUTE_EVAP_SYSTEM_VAPOR_PRESSURE:
        return ((A * 256) + B) / 200;

      // --- PID 54: EVAP system vapor pressure (signed, alternate) — (A*256+B)-32767 → unit: Pa ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE_B:
        return ((A * 256) + B) - 32767;

      // --- PID 5D: Fuel injection timing — ((A*256)+B)/128 - 210 → unit: ° ---
      case Obd2Pid.FUEL_INJECTION_TIMING:
        return (((A * 256) + B) / 128) - 210;

      // --- PID 5E: Engine fuel rate — ((A*256)+B)/20 → unit: L/h ---
      case Obd2Pid.FUEL_RATE:
        return ((A * 256) + B) / 20;

      // --- PID 61: Driver demand torque / 62: Actual torque — A-125 → unit: % ---
      case Obd2Pid.DRIVER_DEMAND_ENGINE_PERCENT_TORQUE:
      case Obd2Pid.ACTUAL_TORQUE:
      // --- PID 8E: Engine friction percent torque — same formula ---
      case Obd2Pid.ENGINE_FRICTION_PERCENT_TORQUE:
      // --- PID 64: Engine % torque data — 5 values, first one returned ---
      case Obd2Pid.ENGINE_PERCENT_TORQUE_DATA:
        return A - 125;

      // --- PID 74: Turbocharger RPM — ((A*256)+B) → unit: rpm ---
      case Obd2Pid.TURBOCHARGER_RPM:
        return (A * 256) + B;

      // --- PIDs 75-77: Turbocharger / Charge air cooler temps — ((A*256)+B)*0.1-40 → unit: °C ---
      case Obd2Pid.TURBOCHARGER_TEMPERATURE_1:
      case Obd2Pid.TURBOCHARGER_TEMPERATURE_2:
      case Obd2Pid.CHARGE_AIR_COOLER_TEMPERATURE:
        return (((A * 256) + B) * 0.1) - 40;

      // --- PIDs 78-79 / 98-99: Exhaust Gas Temperature — A is a support bitmask,
      //     sensor 1 is in B/C: (((B*256)+C)/10)-40 → unit: °C ---
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_BANK_1:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_BANK_2:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_SENSOR_1:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_SENSOR_2:
        return (((B * 256) + C) / 10) - 40;

      // --- PID 73: Exhaust Pressure — ((A*256)+B)*0.01 → unit: kPa ---
      case Obd2Pid.EXHAUST_PRESSURE:
        return ((A * 256) + B) * 0.01;

      // --- PID 83: NOx Sensor — ((A*256)+B) → unit: ppm ---
      case Obd2Pid.NOX_SENSOR:
      case Obd2Pid.NOX_SENSOR_CORRECTED_DATA:
      case Obd2Pid.NOX_SENSOR_CONCENTRATION:
      case Obd2Pid.NOX_SENSOR_CORRECTED_CONCENTRATION:
        return (A * 256) + B;

      // --- PID 9D: Engine fuel rate (L/h) — ((A*256)+B)*0.05 ---
      case Obd2Pid.ENGINE_FUEL_RATE:
        return ((A * 256) + B) * 0.05;

      // --- PID 9E: Engine exhaust flow rate — ((A*256)+B)*0.2 → unit: kg/h ---
      case Obd2Pid.ENGINE_EXHAUST_FLOW_RATE:
        return ((A * 256) + B) * 0.2;

      // --- PID A2: Cylinder fuel rate — ((A*256)+B)*0.003051 → unit: mg/stroke ---
      case Obd2Pid.CYLINDER_FUEL_RATE:
        return ((A * 256) + B) * 0.003051;

      // --- PID A3: EVAP vapor pressure (A3 variant) — ((A*256)+B)*0.005 → unit: kPa ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE_A3:
        return ((A * 256) + B) * 0.005;

      // --- PID A5: Commanded diesel exhaust fluid dosing — A/2.55 → unit: % ---
      case Obd2Pid.COMMANDED_DIESEL_EXHAUST_FLUID_DOSING:
        return A / 2.55;

      // --- PID A6: Odometer — ((A*2^24)+(B*2^16)+(C*2^8)+D)*0.1 → unit: km ---
      case Obd2Pid.ODOMETER:
        return ((A * 16777216) + (B * 65536) + (C * 256) + D) * 0.1;

      // --- PID C3: Drive motor generator RPM — ((A*256)+B)*0.25 → unit: rpm ---
      case Obd2Pid.DRIVE_MOTOR_GENERATOR_RPM:
        return ((A * 256) + B) * 0.25;

      // --- PID C4: Drive motor generator temperature — A-40 → unit: °C ---
      case Obd2Pid.DRIVE_MOTOR_GENERATOR_TEMPERATURE:
        return A - 40;

      // --- PID 9B: Diesel Exhaust Fluid sensor — 100*D/255 → unit: % ---
      case Obd2Pid.DIESEL_EXHAUST_FLUID_SENSOR_DATA:
        return 100 * D / 255;

      // --- PIDs 01/41: Monitor status since DTCs cleared / this drive cycle — bit-encoded, return A ---
      case Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED:
      case Obd2Pid.MONITOR_STATUS_THIS_DRIVE_CYCLE:
      // --- PID 02: Freeze frame DTC — A raw ---
      case Obd2Pid.FREEZE_DTC:
      // --- PID 5F: Emission requirements — A (enum) ---
      case Obd2Pid.EMISSION_REQUIREMENTS:
      // --- PID 6C: Commanded throttle actuator control — A (bit-encoded) ---
      case Obd2Pid.COMMANDED_THROTTLE_ACTUATOR_CONTROL:
      // --- PID 71: Variable geometry turbo — A (bit-encoded) ---
      case Obd2Pid.VARIABLE_GEOMETRY_TURBO_CONTROL:
      // --- PID 72: Wastegate control — A (bit-encoded) ---
      case Obd2Pid.WASTEGATE_CONTROL:
      // --- PIDs 7D/7E: NTE control area status — A (bit-encoded) ---
      case Obd2Pid.NOX_NTE_CONTROL_AREA_STATUS:
      case Obd2Pid.PM_NTE_CONTROL_AREA_STATUS:
      // --- PIDs 85/88: SCR / NOx reagent system — A (bit-encoded) ---
      case Obd2Pid.SCR_INDUCE_SYSTEM:
      case Obd2Pid.NOX_REAGENT_SYSTEM:
      // --- PID 8B: Diesel aftertreatment — A (bit-encoded) ---
      case Obd2Pid.DIESEL_AFTERTREATMENT:
      // --- PIDs 90-93: WWH-OBD info / counters — A (raw/bit-encoded) ---
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_SYSTEM_INFO_1:
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_SYSTEM_INFO_2:
      case Obd2Pid.FUEL_SYSTEM_CONTROL:
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_COUNTERS_SUPPORT:
      // --- PID 94: NOx warning and inducement system — A (bit-encoded) ---
      case Obd2Pid.NOX_WARNING_AND_INDUCEMENT_SYSTEM:
      // --- PID A9: ABS disable switch state — A (bit-encoded) ---
      case Obd2Pid.ABS_DISABLE_SWITCH_STATE:
        return A;

      // --- PID 65: Auxiliary input/output supported — (A*256)+B (2-byte bitmask) ---
      case Obd2Pid.AUXILIARY_INPUT_OUTPUT_SUPPORTED:
        return (A * 256) + B;

      // --- PID 67: Engine coolant temp sensor (multi-sensor) — A-40 (first sensor) → unit: °C ---
      case Obd2Pid.ENGINE_COOLANT_TEMPERATURE_SENSOR:
      // --- PID 68: Intake air temp sensor — A-40 → unit: °C ---
      case Obd2Pid.INTAKE_AIR_TEMPERATURE_SENSOR:
        return A - 40;

      // --- PID 69: Commanded EGR and EGR error — A*100/255 for commanded, B for error ---
      case Obd2Pid.COMMANDED_EGR_AND_EGR_ERROR:
        return (A * 100) / 255;

      // --- PID 6A: Commanded diesel intake air flow control — A*100/255 → unit: % ---
      case Obd2Pid.COMMANDED_DIESEL_INTAKE_AIR_FLOW_CONTROL:
        return (A * 100) / 255;

      // --- PID 6B: Exhaust gas recirculation temperature — ((A*256)+B)/10 - 40 → unit: °C ---
      case Obd2Pid.EXHAUST_GAS_RECIRCULATION_TEMPERATURE:
        return (((A * 256) + B) / 10) - 40;

      // --- PID 6D: Fuel pressure control system — ((A*256)+B)*0.5 → unit: kPa ---
      case Obd2Pid.FUEL_PRESSURE_CONTROL_SYSTEM:
        return ((A * 256) + B) * 0.5;

      // --- PID 6E: Injection pressure control system — ((A*256)+B)*0.5 → unit: kPa ---
      case Obd2Pid.INJECTION_PRESSURE_CONTROL_SYSTEM:
        return ((A * 256) + B) * 0.5;

      // --- PID 6F: Turbocharger compressor inlet pressure — A → unit: kPa ---
      case Obd2Pid.TURBOCHARGER_COMPRESSOR_INLET_PRESSURE:
        return A;

      // --- PID 70: Boost pressure control — ((A*256)+B)*0.03125 → unit: kPa ---
      case Obd2Pid.BOOST_PRESSURE_CONTROL:
        return ((A * 256) + B) * 0.03125;

      // --- PIDs 7A-7B: Diesel particulate filter — ((A*256)+B)*0.01 → unit: kPa ---
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_1:
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_2:
        return ((A * 256) + B) * 0.01;

      // --- PID 7C: Diesel particulate filter temperature — ((A*256)+B)*0.1 - 40 → unit: °C ---
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_TEMPERATURE:
        return (((A * 256) + B) * 0.1) - 40;

      // --- PID 7F: Engine run time — A is a support bitmask, total run time is in
      //     B..E: (B*2^24)+(C*2^16)+(D*2^8)+E → unit: seconds ---
      case Obd2Pid.ENGINE_RUN_TIME:
        return (B * 16777216) + (C * 65536) + (D * 256) + E;

      // --- PIDs 81-82: Engine run time for AECD — same 4-byte format ---
      case Obd2Pid.ENGINE_RUN_TIME_FOR_AECD_1:
      case Obd2Pid.ENGINE_RUN_TIME_FOR_AECD_2:
      // --- PIDs 89-8A: Run time for AECD 11-20 — same 4-byte format ---
      case Obd2Pid.RUN_TIME_FOR_AECD_11_15:
      case Obd2Pid.RUN_TIME_FOR_AECD_16_20:
        return (A * 16777216) + (B * 65536) + (C * 256) + D;

      // --- PID 86: Particulate matter sensor — ((A*256)+B)*0.0015259 → unit: mg/m³ ---
      case Obd2Pid.PARTICULATE_MATTER_SENSOR:
        return ((A * 256) + B) * 0.0015259;

      // --- PID 8C: O2 sensor wide range — ((A*256)+B)*(2/65536) → equivalence ratio ---
      case Obd2Pid.O2_SENSOR_WIDE_RANGE:
      // --- PID 9C: O2 sensor data — same format ---
      case Obd2Pid.O2_SENSOR_DATA:
        return (2 / 65536) * ((A * 256) + B);

      // --- PID 8F: PM sensor bank 1 and 2 — ((A*256)+B)*0.0015259 → unit: mg/m³ ---
      case Obd2Pid.PM_SENSOR_BANK_1_AND_2:
        return ((A * 256) + B) * 0.0015259;

      // --- PID 9A: Hybrid EV vehicle system data — ((A*256)+B) raw ---
      case Obd2Pid.HYBRID_EV_VEHICLE_SYSTEM_DATA:
        return (A * 256) + B;

      // --- PID 9F: Fuel system percentage use — A*100/255 → unit: % ---
      case Obd2Pid.FUEL_SYSTEM_PERCENTAGE_USE:
        return (A * 100) / 255;

      default:
        return A;
    }
  }

  public static parseRawData(pid: Obd2Pid | string, rawString: string): number | null {
    const bytes = this.parseHexStringToBytes(rawString, pid);
    return this.calculateValue(pid, bytes);
  }

  public static parseSupportedPIDs(hex: string, base: number = 0x00): string[] {
    // Stop at the first non-hex character instead of letting parseInt() produce
    // NaN — "NaN".padStart(4, "0") is 4 chars wide and would silently shift every
    // following bit, yielding a plausible-looking but completely wrong PID list.
    const clean = hex.replace(/\s/g, '').toUpperCase();
    const validLength = clean.search(/[^0-9A-F]/);
    const usable = validLength === -1 ? clean : clean.substring(0, validLength);

    // A supported-PID response carries exactly 4 data bytes (32 bits).
    const nibbles = usable.substring(0, 8);

    let binary = "";
    for (let i = 0; i < nibbles.length; i++) {
      binary += parseInt(nibbles.charAt(i), 16)
        .toString(2)
        .padStart(4, "0");
    }

    const supported: string[] = [];

    for (let i = 0; i < binary.length; i++) {
      if (binary.charAt(i) === "1") {
        const pid = base + i + 1;

        supported.push(
          pid.toString(16).toUpperCase().padStart(2, "0")
        );
      }
    }

    return supported;
  }

  /**
   * Decodes a Mode 03 / 07 / 0A response into DTC strings (e.g. "P0301").
   * Each code is two bytes: the top 2 bits select the category letter, the next
   * 2 bits are the first digit, and the remaining 3 nibbles are digits 2-4.
   * All-zero pairs are padding and are skipped.
   */
  public static parseDtcCodes(rawString: string, responseByte: number = 0x43): string[] {
    const clean = rawString.replace(/[\r\n\s>]/g, '').toUpperCase();
    const header = responseByte.toString(16).toUpperCase().padStart(2, '0');
    const start = clean.indexOf(header);
    if (start === -1) return [];

    let payload = clean.substring(start + 2);

    // Trim anything that is not hex, then keep whole bytes only.
    const badIndex = payload.search(/[^0-9A-F]/);
    if (badIndex !== -1) payload = payload.substring(0, badIndex);
    payload = payload.substring(0, payload.length - (payload.length % 2));

    // On CAN the response byte is followed by a DTC-count byte; on ISO 9141 /
    // KWP2000 the codes start immediately. A leading "01" is also a legal DTC
    // high byte (P01xx), so the two cannot be told apart by value — but they
    // can by length: codes are two bytes each, so a payload with an odd number
    // of bytes must carry the extra count byte.
    const hasCountByte = (payload.length / 2) % 2 === 1;

    return this.decodeDtcPairs(hasCountByte ? payload.substring(2) : payload);
  }

  private static decodeDtcPairs(payload: string): string[] {
    const categories = ['P', 'C', 'B', 'U'];
    const codes: string[] = [];

    for (let i = 0; i + 4 <= payload.length; i += 4) {
      const chunk = payload.substring(i, i + 4);
      if (!/^[0-9A-F]{4}$/.test(chunk)) break;

      const value = parseInt(chunk, 16);
      if (value === 0) continue; // padding

      const category = categories[(value >> 14) & 0x03] ?? 'P';
      // Bits 13-8 hold digits 1-2 (digit 1 is 0-3, so it always renders as one
      // hex char), bits 7-0 hold digits 3-4.
      const highDigits = ((value >> 8) & 0x3f).toString(16).toUpperCase().padStart(2, '0');
      const lowDigits = (value & 0xff).toString(16).toUpperCase().padStart(2, '0');

      codes.push(`${category}${highDigits}${lowDigits}`);
    }

    return codes;
  }

  /**
   * Decodes Mode 01 PID 01 (monitor status): MIL lamp state and stored DTC count.
   */
  public static parseMonitorStatus(rawString: string): { milOn: boolean; dtcCount: number } | null {
    const bytes = this.parseHexStringToBytes(rawString, Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED);
    if (bytes.length < 3 || bytes[0] !== 0x41) return null;

    const A = bytes[2] ?? 0;
    return { milOn: (A & 0x80) !== 0, dtcCount: A & 0x7f };
  }
}
