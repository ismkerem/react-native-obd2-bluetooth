import { Obd2Pid } from './types';

export class Obd2Parser {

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

    switch (pid) {
      case Obd2Pid.RPM:
        return ((A * 256) + B) / 4;

      case Obd2Pid.SPEED:
        return A;

      case Obd2Pid.COOLANT_TEMPERATURE:
      case Obd2Pid.INTAKE_TEMPERATURE:
        return A - 40;

      case Obd2Pid.ENGINE_LOAD:
        return (A * 100) / 255;

      case Obd2Pid.THROTTLE_POSITION:
      case Obd2Pid.FUEL_LEVEL:
        return (A * 100) / 255;

      case Obd2Pid.MAF:
        return ((A * 256) + B) / 100;

      case Obd2Pid.TIMING_ADVANCE:
        return (A / 2) - 64;

      case Obd2Pid.FUEL_RATE:
        return ((A * 256) + B) / 20;

      case Obd2Pid.ACTUAL_TORQUE:
        return A - 125;

      case Obd2Pid.REFERENCE_TORQUE:
        return (A * 256) + B;

      case Obd2Pid.FUEL_SYSTEM_STATUS:
        return A;

      case Obd2Pid.MANIFOLD_PRESSURE:
        return A;

      default:
        return A;
    }
  }


  public static parseRawData(pid: Obd2Pid | string, rawString: string): number | null {
    const bytes = this.parseHexStringToBytes(rawString, pid);
    return this.calculateValue(pid, bytes);
  }
}
