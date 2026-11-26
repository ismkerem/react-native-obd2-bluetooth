import { Obd2Pid } from './types/pids';

interface ParsedMessage {
  expectedBytes: number | null;
  hex: string;
}

export class Obd2Parser {
  /** Reinterprets a 16-bit unsigned value as a two's-complement signed value. */
  private static toSigned16(value: number): number {
    return value >= 0x8000 ? value - 0x10000 : value;
  }

  /**
   * Splits a raw ELM327 response into individual ECU messages, reassembling
   * ISO-TP multi-frame sequences (`0:...`, `1:...`, ...) and capturing any
   * preceding 3-hex-digit ISO-TP byte length line (e.g. `00E`).
   */
  private static extractMessages(raw: string): ParsedMessage[] {
    if (!raw) {
      return [];
    }

    const lines = raw
      .replace(/>/g, '')
      .split(/[\r\n]+/)
      .map((line) => line.replace(/\s+/g, '').toUpperCase())
      .filter((line) => line.length > 0);

    const messages: ParsedMessage[] = [];
    let pendingLength: number | null = null;
    let currentIsoTp: ParsedMessage | null = null;

    for (const line of lines) {
      if (/^[0-9A-F]{3}$/.test(line)) {
        if (currentIsoTp) {
          messages.push(currentIsoTp);
          currentIsoTp = null;
        }
        pendingLength = parseInt(line, 16);
        continue;
      }

      const frameMatch = line.match(/^([0-9A-F]):(.*)$/);
      if (frameMatch) {
        const frameIdx = frameMatch[1] ?? '';
        const frameData = frameMatch[2] ?? '';
        if (frameIdx === '0' || !currentIsoTp) {
          if (currentIsoTp) {
            messages.push(currentIsoTp);
          }
          currentIsoTp = { expectedBytes: pendingLength, hex: frameData };
          pendingLength = null;
        } else {
          currentIsoTp.hex += frameData;
        }
        continue;
      }

      if (currentIsoTp) {
        messages.push(currentIsoTp);
        currentIsoTp = null;
      }
      pendingLength = null;
      messages.push({
        expectedBytes: null,
        hex: line.replace(/[0-9A-F]:/g, ''),
      });
    }

    if (currentIsoTp) {
      messages.push(currentIsoTp);
    }

    return messages;
  }

  private static hexToBytes(hex: string): number[] {
    const bytes: number[] = [];
    for (let i = 0; i < hex.length; i += 2) {
      const hexPair = hex.substring(i, i + 2);
      if (hexPair.length === 2 && /^[0-9A-F]{2}$/.test(hexPair)) {
        bytes.push(parseInt(hexPair, 16));
      } else {
        break;
      }
    }
    return bytes;
  }

  private static findMode01Payload(
    msg: ParsedMessage,
    expectedHeader: string
  ): string | null {
    let candidate = msg.hex;
    if (
      msg.expectedBytes !== null &&
      msg.expectedBytes > 0 &&
      candidate.length > msg.expectedBytes * 2
    ) {
      candidate = candidate.substring(0, msg.expectedBytes * 2);
    }

    // Reject negative UDS/OBD2 responses (7F <service> <NRC>)
    if (candidate.startsWith('7F')) {
      return null;
    }

    // If this line is already a clean Mode 01 response (41 <PID> ...), require
    // an exact PID match at offset 0 so data bytes from another PID cannot
    // accidentally match `expectedHeader`.
    if (/^41[0-9A-F]{2}/.test(candidate)) {
      return candidate.startsWith(expectedHeader) ? candidate : null;
    }

    const startIndex = candidate.indexOf(expectedHeader);
    return startIndex !== -1 ? candidate.substring(startIndex) : null;
  }

  public static parseHexStringToBytes(raw: string, pid?: string): number[] {
    if (!raw) {
      return [];
    }

    const messages = this.extractMessages(raw);

    if (pid) {
      const expectedHeader = `41${pid.trim().toUpperCase()}`;
      for (const msg of messages) {
        const matched = this.findMode01Payload(msg, expectedHeader);
        if (matched !== null) {
          return this.hexToBytes(matched);
        }
      }
      return [];
    }

    const clean = raw
      .replace(/[\r\n\s>]/g, '')
      .toUpperCase()
      .replace(/[0-9A-F]:/g, '');
    return this.hexToBytes(clean);
  }

  /**
   * Extracts byte arrays for all ECU responses matching a given Mode 01 PID
   * (e.g. multiple ECUs answering `0100` supported PIDs).
   */
  public static parseAllHexResponsesToBytes(
    raw: string,
    pid: string
  ): number[][] {
    if (!raw || !pid) {
      return [];
    }

    const expectedHeader = `41${pid.trim().toUpperCase()}`;
    const results: number[][] = [];

    for (const msg of this.extractMessages(raw)) {
      const matched = this.findMode01Payload(msg, expectedHeader);
      if (matched !== null) {
        const bytes = this.hexToBytes(matched);
        if (bytes.length > 0) {
          results.push(bytes);
        }
      }
    }

    return results;
  }

  public static calculateValue(
    pid: Obd2Pid | string,
    bytes: number[]
  ): number | null {
    if (bytes.length < 3 || bytes[0] !== 0x41) {
      return null;
    }

    const normalizedPid = pid.trim().toUpperCase();
    if (/^[0-9A-F]{2}$/.test(normalizedPid)) {
      const expectedPidByte = parseInt(normalizedPid, 16);
      if (bytes[1] !== expectedPidByte) {
        return null;
      }
    }

    const A = bytes[2];
    if (A === undefined) {
      return null;
    }
    const B = bytes[3];
    const C = bytes[4];
    const D = bytes[5];
    const E = bytes[6];

    switch (normalizedPid) {
      // --- PID 0C: RPM — ((A*256)+B) / 4 → unit: rpm ---
      case Obd2Pid.RPM:
        return B !== undefined ? (A * 256 + B) / 4 : null;

      // --- PID 0D: Speed — A → unit: km/h ---
      case Obd2Pid.SPEED:
        return A;

      // --- PID 03: Fuel System Status — bit-encoded, return A as raw ---
      case Obd2Pid.FUEL_SYSTEM_STATUS:
        return A;

      // --- PID 04: Engine Load — A/2.55 → unit: % ---
      case Obd2Pid.ENGINE_LOAD:
        return A / 2.55;

      // --- Single-byte temperatures (05, 0F, 46, 5C, 84, C4): A-40 → unit: °C ---
      case Obd2Pid.COOLANT_TEMPERATURE:
      case Obd2Pid.INTAKE_TEMPERATURE:
      case Obd2Pid.AMBIENT_AIR_TEMPERATURE:
      case Obd2Pid.ENGINE_OIL_TEMPERATURE:
      case Obd2Pid.MANIFOLD_SURFACE_TEMPERATURE:
      case Obd2Pid.DRIVE_MOTOR_GENERATOR_TEMPERATURE:
        return A - 40;

      // --- Multi-sensor temperatures (67, 68): A is support bitmask, sensor 1 is B-40 → unit: °C ---
      case Obd2Pid.ENGINE_COOLANT_TEMPERATURE_SENSOR:
      case Obd2Pid.INTAKE_AIR_TEMPERATURE_SENSOR:
        return B !== undefined ? B - 40 : null;

      // --- Fuel trims (06-09), EGR Error (2D), Secondary O2 trims (55-58): ((A-128)*100)/128 → unit: % ---
      case Obd2Pid.SHORT_TERM_FUEL_TRIM_BANK_1:
      case Obd2Pid.LONG_TERM_FUEL_TRIM_BANK_1:
      case Obd2Pid.SHORT_TERM_FUEL_TRIM_BANK_2:
      case Obd2Pid.LONG_TERM_FUEL_TRIM_BANK_2:
      case Obd2Pid.EGR_ERROR:
      case Obd2Pid.SHORT_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_1:
      case Obd2Pid.LONG_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_1:
      case Obd2Pid.SHORT_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_2:
      case Obd2Pid.LONG_TERM_SECONDARY_OXYGEN_SENSOR_TRIM_2:
        return ((A - 128) * 100) / 128;

      // --- PID 0A: Fuel Pressure — A*3 → unit: kPa ---
      case Obd2Pid.FUEL_PRESSURE:
        return A * 3;

      // --- Raw / bit-encoded / 1-byte unsigned integer PIDs (kPa, counts, enums, status) ---
      case Obd2Pid.MANIFOLD_PRESSURE:
      case Obd2Pid.ABSOLUTE_BAROMETRIC_PRESSURE:
      case Obd2Pid.WARMUPS_SINCE_CODES_CLEARED:
      case Obd2Pid.COMMANDED_SECONDARY_AIR_STATUS:
      case Obd2Pid.OXYGEN_SENSORS_PRESENT_2_BANKS:
      case Obd2Pid.OBD_STANDARDS:
      case Obd2Pid.OXYGEN_SENSORS_PRESENT_4_BANKS:
      case Obd2Pid.AUXILIARY_INPUT_STATUS:
      case Obd2Pid.FUEL_TYPE:
      case Obd2Pid.NOX_CONTROL_DIAGNOSTIC_WARNING_LAMP:
      case Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED:
      case Obd2Pid.MONITOR_STATUS_THIS_DRIVE_CYCLE:
      case Obd2Pid.FREEZE_DTC:
      case Obd2Pid.EMISSION_REQUIREMENTS:
      case Obd2Pid.COMMANDED_THROTTLE_ACTUATOR_CONTROL:
      case Obd2Pid.TURBOCHARGER_COMPRESSOR_INLET_PRESSURE:
      case Obd2Pid.VARIABLE_GEOMETRY_TURBO_CONTROL:
      case Obd2Pid.WASTEGATE_CONTROL:
      case Obd2Pid.NOX_NTE_CONTROL_AREA_STATUS:
      case Obd2Pid.PM_NTE_CONTROL_AREA_STATUS:
      case Obd2Pid.SCR_INDUCE_SYSTEM:
      case Obd2Pid.NOX_REAGENT_SYSTEM:
      case Obd2Pid.DIESEL_AFTERTREATMENT:
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_SYSTEM_INFO_1:
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_SYSTEM_INFO_2:
      case Obd2Pid.FUEL_SYSTEM_CONTROL:
      case Obd2Pid.WWH_OBD_VEHICLE_OBD_COUNTERS_SUPPORT:
      case Obd2Pid.NOX_WARNING_AND_INDUCEMENT_SYSTEM:
      case Obd2Pid.ABS_DISABLE_SWITCH_STATE:
      case Obd2Pid.MAX_VALUE_FUEL_AIR_EQUIVALENCE_RATIO:
        return A;

      // --- PID 0E: Timing Advance — (A/2)-64 → unit: ° before TDC ---
      case Obd2Pid.TIMING_ADVANCE:
        return A / 2 - 64;

      // --- PID 10: MAF Air Flow Rate — ((A*256)+B)/100 → unit: g/s ---
      case Obd2Pid.MAF:
        return B !== undefined ? (A * 256 + B) / 100 : null;

      // --- PID 66 (MAF sensor) / PID 87 (MAP): A is support bitmask, sensor A in B/C: ((B*256)+C)/32 ---
      case Obd2Pid.MASS_AIR_FLOW_SENSOR:
      case Obd2Pid.INTAKE_MANIFOLD_ABSOLUTE_PRESSURE:
        return B !== undefined && C !== undefined ? (B * 256 + C) / 32 : null;

      // --- PID A4: Transmission actual gear — A is support bitmask, ratio in C/D: ((C*256)+D)/1000 ---
      case Obd2Pid.TRANSMISSION_ACTUAL_GEAR:
        return C !== undefined && D !== undefined ? (C * 256 + D) / 1000 : null;

      // --- Percentage PIDs: (A * 100) / 255 → unit: % ---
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
      case Obd2Pid.ETHANOL_FUEL_PERCENTAGE:
      case Obd2Pid.RELATIVE_ACCELERATOR_PEDAL_POSITION:
      case Obd2Pid.HYBRID_BATTERY_PACK_REMAINING_LIFE:
      case Obd2Pid.COMMANDED_EGR_AND_EGR_ERROR:
      case Obd2Pid.COMMANDED_DIESEL_INTAKE_AIR_FLOW_CONTROL:
      case Obd2Pid.THROTTLE_POSITION_G:
      case Obd2Pid.FUEL_SYSTEM_PERCENTAGE_USE:
        return (A * 100) / 255;

      // --- PIDs 14-1B: O2 Sensor Voltage — A/200 → unit: V (0–1.275V) ---
      case Obd2Pid.OXYGEN_SENSOR_1:
      case Obd2Pid.OXYGEN_SENSOR_2:
      case Obd2Pid.OXYGEN_SENSOR_3:
      case Obd2Pid.OXYGEN_SENSOR_4:
      case Obd2Pid.OXYGEN_SENSOR_5:
      case Obd2Pid.OXYGEN_SENSOR_6:
      case Obd2Pid.OXYGEN_SENSOR_7:
      case Obd2Pid.OXYGEN_SENSOR_8:
        return A / 200;

      // --- 2-byte unsigned integers: (A*256)+B ---
      case Obd2Pid.RUN_TIME_SINCE_ENGINE_START:
      case Obd2Pid.DISTANCE_TRAVELED_WITH_MIL_ON:
      case Obd2Pid.DISTANCE_TRAVELED_SINCE_CODES_CLEARED:
      case Obd2Pid.TIME_RUN_WITH_MIL_ON:
      case Obd2Pid.TIME_SINCE_TROUBLE_CODES_CLEARED:
      case Obd2Pid.REFERENCE_TORQUE:
      case Obd2Pid.AUXILIARY_INPUT_OUTPUT_SUPPORTED:
      case Obd2Pid.NOX_SENSOR:
      case Obd2Pid.NOX_SENSOR_CORRECTED_DATA:
      case Obd2Pid.NOX_SENSOR_CONCENTRATION:
      case Obd2Pid.NOX_SENSOR_CORRECTED_CONCENTRATION:
      case Obd2Pid.HYBRID_EV_VEHICLE_SYSTEM_DATA:
        return B !== undefined ? A * 256 + B : null;

      // --- PID 22: Fuel Rail Pressure (vacuum) — ((A*256)+B)*0.079 → unit: kPa ---
      case Obd2Pid.FUEL_RAIL_PRESSURE:
        return B !== undefined ? (A * 256 + B) * 0.079 : null;

      // --- PID 23 / 59: Fuel Rail Gauge/Absolute Pressure — ((A*256)+B)*10 → unit: kPa ---
      case Obd2Pid.FUEL_RAIL_GAUGE_PRESSURE:
      case Obd2Pid.FUEL_RAIL_ABSOLUTE_PRESSURE:
        return B !== undefined ? (A * 256 + B) * 10 : null;

      // --- O2 Sensor equivalence ratios (24-2B, 34-3B, 44, 8C, 9C): (2/65536)*(A*256+B) ---
      case Obd2Pid.OXYGEN_SENSOR_1_AB:
      case Obd2Pid.OXYGEN_SENSOR_2_AB:
      case Obd2Pid.OXYGEN_SENSOR_3_AB:
      case Obd2Pid.OXYGEN_SENSOR_4_AB:
      case Obd2Pid.OXYGEN_SENSOR_5_AB:
      case Obd2Pid.OXYGEN_SENSOR_6_AB:
      case Obd2Pid.OXYGEN_SENSOR_7_AB:
      case Obd2Pid.OXYGEN_SENSOR_8_AB:
      case Obd2Pid.OXYGEN_SENSOR_1_CD:
      case Obd2Pid.OXYGEN_SENSOR_2_CD:
      case Obd2Pid.OXYGEN_SENSOR_3_CD:
      case Obd2Pid.OXYGEN_SENSOR_4_CD:
      case Obd2Pid.OXYGEN_SENSOR_5_CD:
      case Obd2Pid.OXYGEN_SENSOR_6_CD:
      case Obd2Pid.OXYGEN_SENSOR_7_CD:
      case Obd2Pid.OXYGEN_SENSOR_8_CD:
      case Obd2Pid.FUEL_AIR_COMMANDED_EQUIVALENCE_RATIO:
      case Obd2Pid.O2_SENSOR_WIDE_RANGE:
      case Obd2Pid.O2_SENSOR_DATA:
        return B !== undefined ? (2 / 65536) * (A * 256 + B) : null;

      // --- PID 32: EVAP system vapor pressure — signed 16-bit / 4 → unit: Pa ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE:
        return B !== undefined ? this.toSigned16(A * 256 + B) / 4 : null;

      // --- Catalyst / EGR / Turbo / CACT / DPF temperatures: ((A*256)+B)/10 - 40 → unit: °C ---
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_1_SENSOR_1:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_2_SENSOR_1:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_1_SENSOR_2:
      case Obd2Pid.CATALYST_TEMPERATURE_BANK_2_SENSOR_2:
      case Obd2Pid.EXHAUST_GAS_RECIRCULATION_TEMPERATURE:
      case Obd2Pid.TURBOCHARGER_TEMPERATURE_1:
      case Obd2Pid.TURBOCHARGER_TEMPERATURE_2:
      case Obd2Pid.CHARGE_AIR_COOLER_TEMPERATURE:
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_TEMPERATURE:
        return B !== undefined ? (A * 256 + B) / 10 - 40 : null;

      // --- PID 42: Control Module Voltage — ((A*256)+B)/1000 → unit: V ---
      case Obd2Pid.CONTROL_MODULE_VOLTAGE:
        return B !== undefined ? (A * 256 + B) / 1000 : null;

      // --- PID 43: Absolute Load Value — ((A*256)+B)*100/255 → unit: % ---
      case Obd2Pid.ABSOLUTE_LOAD_VALUE:
        return B !== undefined ? ((A * 256 + B) * 100) / 255 : null;

      // --- PID 50: Max air flow rate from MAF — A*10 → unit: g/s ---
      case Obd2Pid.MAX_VALUE_AIR_FLOW_RATE:
        return A * 10;

      // --- PID 53: Absolute EVAP vapor pressure — ((A*256)+B)/200 → unit: kPa ---
      case Obd2Pid.ABSOLUTE_EVAP_SYSTEM_VAPOR_PRESSURE:
        return B !== undefined ? (A * 256 + B) / 200 : null;

      // --- PID 54: EVAP system vapor pressure (alternate) — (A*256+B)-32767 → unit: Pa ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE_B:
        return B !== undefined ? A * 256 + B - 32767 : null;

      // --- PID 5D: Fuel injection timing — ((A*256)+B)/128 - 210 → unit: ° ---
      case Obd2Pid.FUEL_INJECTION_TIMING:
        return B !== undefined ? (A * 256 + B) / 128 - 210 : null;

      // --- PID 5E: Engine fuel rate — ((A*256)+B)/20 → unit: L/h ---
      case Obd2Pid.FUEL_RATE:
        return B !== undefined ? (A * 256 + B) / 20 : null;

      // --- Torque percentage PIDs (61, 62, 64, 8E): A-125 → unit: % ---
      case Obd2Pid.DRIVER_DEMAND_ENGINE_PERCENT_TORQUE:
      case Obd2Pid.ACTUAL_TORQUE:
      case Obd2Pid.ENGINE_FRICTION_PERCENT_TORQUE:
      case Obd2Pid.ENGINE_PERCENT_TORQUE_DATA:
        return A - 125;

      // --- PID 74: Turbocharger RPM — A is support bitmask, Turbo A in B/C: ((B*256)+C)*10 → unit: rpm ---
      case Obd2Pid.TURBOCHARGER_RPM:
        return B !== undefined && C !== undefined ? (B * 256 + C) * 10 : null;

      // --- PIDs 78-79 / 98-99: Exhaust Gas Temperature — A is support bitmask, sensor 1 in B/C: (((B*256)+C)/10)-40 → unit: °C ---
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_BANK_1:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_BANK_2:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_SENSOR_1:
      case Obd2Pid.EXHAUST_GAS_TEMPERATURE_SENSOR_2:
        return B !== undefined && C !== undefined
          ? (B * 256 + C) / 10 - 40
          : null;

      // --- PID 73 / 7A / 7B: Exhaust / DPF pressure — ((A*256)+B)*0.01 → unit: kPa ---
      case Obd2Pid.EXHAUST_PRESSURE:
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_1:
      case Obd2Pid.DIESEL_PARTICULATE_FILTER_2:
        return B !== undefined ? (A * 256 + B) * 0.01 : null;

      // --- PID 9D: Engine fuel rate — ((A*256)+B)*0.05 ---
      case Obd2Pid.ENGINE_FUEL_RATE:
        return B !== undefined ? (A * 256 + B) * 0.05 : null;

      // --- PID 9E: Engine exhaust flow rate — ((A*256)+B)*0.2 → unit: kg/h ---
      case Obd2Pid.ENGINE_EXHAUST_FLOW_RATE:
        return B !== undefined ? (A * 256 + B) * 0.2 : null;

      // --- PID A2: Cylinder fuel rate — ((A*256)+B)/32 → unit: mg/stroke ---
      case Obd2Pid.CYLINDER_FUEL_RATE:
        return B !== undefined ? (A * 256 + B) / 32 : null;

      // --- PID A3: EVAP vapor pressure (A3 variant) — ((A*256)+B)*0.005 → unit: kPa ---
      case Obd2Pid.EVAP_SYSTEM_VAPOR_PRESSURE_A3:
        return B !== undefined ? (A * 256 + B) * 0.005 : null;

      // --- PID A5: Commanded diesel exhaust fluid dosing — A/2.55 → unit: % ---
      case Obd2Pid.COMMANDED_DIESEL_EXHAUST_FLUID_DOSING:
        return A / 2.55;

      // --- PID A6: Odometer — ((A*2^24)+(B*2^16)+(C*2^8)+D)*0.1 → unit: km ---
      case Obd2Pid.ODOMETER:
        return B !== undefined && C !== undefined && D !== undefined
          ? (A * 16777216 + B * 65536 + C * 256 + D) * 0.1
          : null;

      // --- PID C3: Drive motor generator RPM — ((A*256)+B)*0.25 → unit: rpm ---
      case Obd2Pid.DRIVE_MOTOR_GENERATOR_RPM:
        return B !== undefined ? (A * 256 + B) * 0.25 : null;

      // --- PID 9B: Diesel Exhaust Fluid sensor — 100*D/255 → unit: % ---
      case Obd2Pid.DIESEL_EXHAUST_FLUID_SENSOR_DATA:
        return D !== undefined ? (100 * D) / 255 : null;

      // --- PID 6D / 6E: Fuel / Injection pressure control — ((A*256)+B)*0.5 → unit: kPa ---
      case Obd2Pid.FUEL_PRESSURE_CONTROL_SYSTEM:
      case Obd2Pid.INJECTION_PRESSURE_CONTROL_SYSTEM:
        return B !== undefined ? (A * 256 + B) * 0.5 : null;

      // --- PID 70: Boost pressure control — ((A*256)+B)*0.03125 → unit: kPa ---
      case Obd2Pid.BOOST_PRESSURE_CONTROL:
        return B !== undefined ? (A * 256 + B) * 0.03125 : null;

      // --- PID 7F: Engine run time — A is support bitmask, total run time in B..E → unit: seconds ---
      case Obd2Pid.ENGINE_RUN_TIME:
        return B !== undefined &&
          C !== undefined &&
          D !== undefined &&
          E !== undefined
          ? B * 16777216 + C * 65536 + D * 256 + E
          : null;

      // --- PIDs 81-82 / 89-8A: Engine run time for AECD — 4-byte unsigned seconds ---
      case Obd2Pid.ENGINE_RUN_TIME_FOR_AECD_1:
      case Obd2Pid.ENGINE_RUN_TIME_FOR_AECD_2:
      case Obd2Pid.RUN_TIME_FOR_AECD_11_15:
      case Obd2Pid.RUN_TIME_FOR_AECD_16_20:
        return B !== undefined && C !== undefined && D !== undefined
          ? A * 16777216 + B * 65536 + C * 256 + D
          : null;

      // --- PID 86 / 8F: Particulate matter sensor — ((A*256)+B)*0.0015259 → unit: mg/m³ ---
      case Obd2Pid.PARTICULATE_MATTER_SENSOR:
      case Obd2Pid.PM_SENSOR_BANK_1_AND_2:
        return B !== undefined ? (A * 256 + B) * 0.0015259 : null;

      default:
        return A;
    }
  }

  public static parseRawData(
    pid: Obd2Pid | string,
    rawString: string
  ): number | null {
    const bytes = this.parseHexStringToBytes(rawString, pid);
    return this.calculateValue(pid, bytes);
  }

  public static parseSupportedPIDs(hex: string, base: number = 0x00): string[] {
    if (!hex) {
      return [];
    }

    // Stop at the first non-hex character instead of letting parseInt() produce
    // NaN — "NaN".padStart(4, "0") is 4 chars wide and would silently shift every
    // following bit, yielding a plausible-looking but completely wrong PID list.
    const clean = hex.replace(/\s/g, '').toUpperCase();
    const validLength = clean.search(/[^0-9A-F]/);
    const usable = validLength === -1 ? clean : clean.substring(0, validLength);

    // A supported-PID response carries exactly 4 data bytes (32 bits).
    const nibbles = usable.substring(0, 8);

    let binary = '';
    for (let i = 0; i < nibbles.length; i++) {
      binary += parseInt(nibbles.charAt(i), 16).toString(2).padStart(4, '0');
    }

    const supported: string[] = [];

    for (let i = 0; i < binary.length; i++) {
      if (binary.charAt(i) === '1') {
        const pid = base + i + 1;

        supported.push(pid.toString(16).toUpperCase().padStart(2, '0'));
      }
    }

    return supported;
  }

  /**
   * Decodes a Mode 03 / 07 / 0A response into DTC strings (e.g. "P0301").
   * Handles single-frame, multi-frame ISO-TP CAN (`0:...`, `1:...`), and
   * multi-ECU responses. All-zero pairs are padding and are skipped.
   */
  public static parseDtcCodes(
    rawString: string,
    responseByte: number = 0x43
  ): string[] {
    if (!rawString) {
      return [];
    }

    const header = responseByte.toString(16).toUpperCase().padStart(2, '0');
    const allCodes: string[] = [];

    for (const msg of this.extractMessages(rawString)) {
      let candidate = msg.hex;
      if (
        msg.expectedBytes !== null &&
        msg.expectedBytes > 0 &&
        candidate.length > msg.expectedBytes * 2
      ) {
        candidate = candidate.substring(0, msg.expectedBytes * 2);
      }

      if (candidate.startsWith('7F')) {
        continue;
      }

      // Skip clean responses belonging to a different OBD2 service (e.g. 41xx).
      if (/^4[0-9A-F]/.test(candidate) && !candidate.startsWith(header)) {
        continue;
      }

      const start = candidate.indexOf(header);
      if (start === -1) {
        continue;
      }

      let payload = candidate.substring(start + 2);

      // Trim anything that is not hex, then keep whole bytes only.
      const badIndex = payload.search(/[^0-9A-F]/);
      if (badIndex !== -1) {
        payload = payload.substring(0, badIndex);
      }
      payload = payload.substring(0, payload.length - (payload.length % 2));

      // On CAN the response byte is followed by a DTC-count byte; on ISO 9141 /
      // KWP2000 the codes start immediately. Codes are two bytes each, so a
      // payload with an odd number of bytes carries the extra count byte.
      const hasCountByte = (payload.length / 2) % 2 === 1;
      const decoded = this.decodeDtcPairs(
        hasCountByte ? payload.substring(2) : payload
      );
      allCodes.push(...decoded);
    }

    return allCodes;
  }

  /* eslint-disable no-bitwise */
  private static decodeDtcPairs(payload: string): string[] {
    const categories = ['P', 'C', 'B', 'U'];
    const codes: string[] = [];

    for (let i = 0; i + 4 <= payload.length; i += 4) {
      const chunk = payload.substring(i, i + 4);
      if (!/^[0-9A-F]{4}$/.test(chunk)) {
        break;
      }

      const value = parseInt(chunk, 16);
      if (value === 0) {
        continue; // padding
      }

      const category = categories[(value >> 14) & 0x03] ?? 'P';
      // Bits 13-8 hold digits 1-2 (digit 1 is 0-3, so it always renders as one
      // hex char), bits 7-0 hold digits 3-4.
      const highDigits = ((value >> 8) & 0x3f)
        .toString(16)
        .toUpperCase()
        .padStart(2, '0');
      const lowDigits = (value & 0xff)
        .toString(16)
        .toUpperCase()
        .padStart(2, '0');

      codes.push(`${category}${highDigits}${lowDigits}`);
    }

    return codes;
  }

  /**
   * Decodes Mode 01 PID 01 (monitor status): MIL lamp state and stored DTC count.
   */
  public static parseMonitorStatus(
    rawString: string
  ): { milOn: boolean; dtcCount: number } | null {
    const bytes = this.parseHexStringToBytes(
      rawString,
      Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED
    );
    if (bytes.length < 3 || bytes[0] !== 0x41 || bytes[1] !== 0x01) {
      return null;
    }

    const A = bytes[2] ?? 0;
    return { milOn: (A & 0x80) !== 0, dtcCount: A & 0x7f };
  }
  /* eslint-enable no-bitwise */
}
