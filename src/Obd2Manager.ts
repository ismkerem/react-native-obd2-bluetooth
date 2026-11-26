import { NativeEventEmitter, type EmitterSubscription } from 'react-native';
import Obd2 from './NativeObd2';
import {
  type BluetoothDevice,
  type DtcClearResult,
  type DtcCode,
  type DtcResult,
  DtcCategory,
  DtcStatus,
  Obd2ServiceMode,
} from './types/types';
import { Obd2Parser } from './Obd2Parser';
import { Obd2Pid } from './types/pids';
import { Obd2EventName } from './types/eventName';

const obd2Emitter = new NativeEventEmitter(Obd2);

const SUPPORTED_PID_RANGES: Array<{ marker: Obd2Pid; base: number }> = [
  { marker: Obd2Pid.SUPPORTED_INFO_01_20, base: 0x00 },
  { marker: Obd2Pid.SUPPORTED_INFO_21_40, base: 0x20 },
  { marker: Obd2Pid.SUPPORTED_INFO_41_60, base: 0x40 },
  { marker: Obd2Pid.SUPPORTED_INFO_61_80, base: 0x60 },
  { marker: Obd2Pid.SUPPORTED_INFO_81_A0, base: 0x80 },
  { marker: Obd2Pid.SUPPORTED_INFO_A1_C0, base: 0xa0 },
  { marker: Obd2Pid.SUPPORTED_INFO_C1_E0, base: 0xc0 },
];

class Obd2Manager {
  private dataListener: EmitterSubscription | null = null;

  constructor() {
    this.setupInternalListeners();
  }

  private setupInternalListeners() {
    this.dataListener?.remove();
    this.dataListener = obd2Emitter.addListener(Obd2EventName.DATA, ((event: {
      pid?: string;
      raw?: string;
    }) => {
      if (!event?.pid || !event?.raw) {
        return;
      }

      const normalizedPid = event.pid.trim().toUpperCase();
      const cleanPid =
        normalizedPid.length >= 4 &&
        normalizedPid.startsWith(Obd2ServiceMode.CURRENT_DATA)
          ? normalizedPid.substring(2)
          : normalizedPid;

      const parsedValue = Obd2Parser.parseRawData(cleanPid, event.raw);

      if (parsedValue !== null) {
        obd2Emitter.emit(Obd2EventName.PID_DATA, {
          pid: cleanPid,
          value: parsedValue,
          timestamp: Date.now(),
        });
      }
    }) as (...args: unknown[]) => unknown);

    // Note: CONNECTION_STATE_CHANGED from the native side is forwarded directly
    // to all JS subscribers. We do NOT re-emit it here to avoid an infinite loop
    // (listener → emit same event → triggers listener again).
  }

  public onPidData(pid: Obd2Pid, callback: (value: number) => void) {
    const targetPid = pid.toUpperCase();
    return obd2Emitter.addListener(Obd2EventName.PID_DATA, ((data: {
      pid?: string;
      value: number;
    }) => {
      if (data?.pid?.toUpperCase() === targetPid) {
        callback(data.value);
      }
    }) as (...args: unknown[]) => unknown);
  }

  public async getPairedDevices(): Promise<BluetoothDevice[]> {
    const devices = await Obd2.getPairedDevices();
    return devices as unknown as BluetoothDevice[];
  }

  private parseSupportedRange(
    raw: string,
    marker: Obd2Pid,
    base: number
  ): string[] {
    const responses = Obd2Parser.parseAllHexResponsesToBytes(raw, marker);
    const pids = new Set<string>();

    for (const bytes of responses) {
      if (bytes.length < 6 || bytes[0] !== 0x41) {
        continue;
      }
      const hex = bytes
        .slice(2, 6)
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join('');
      for (const pid of Obd2Parser.parseSupportedPIDs(hex, base)) {
        pids.add(pid);
      }
    }

    return Array.from(pids);
  }

  public async getSupportedData(): Promise<string[]> {
    const allSupported = new Set<string>();

    const firstRaw = await Obd2.getSupportedData();
    const firstRange = SUPPORTED_PID_RANGES[0]!;
    let currentRangePids = this.parseSupportedRange(
      firstRaw,
      firstRange.marker,
      firstRange.base
    );
    for (const pid of currentRangePids) {
      allSupported.add(pid);
    }

    // Chain subsequent supported-PID blocks (21–40, 41–60, ...) whenever the
    // previous block advertises the next range marker (20, 40, 60, ...).
    for (let i = 1; i < SUPPORTED_PID_RANGES.length; i++) {
      const range = SUPPORTED_PID_RANGES[i]!;
      if (!currentRangePids.includes(range.marker)) {
        break;
      }

      try {
        const raw = await Obd2.readPid(
          `${Obd2ServiceMode.CURRENT_DATA}${range.marker}`
        );
        currentRangePids = this.parseSupportedRange(
          raw,
          range.marker,
          range.base
        );
        if (currentRangePids.length === 0) {
          break;
        }
        for (const pid of currentRangePids) {
          allSupported.add(pid);
        }
      } catch {
        // Stop chaining gracefully if an ECU does not answer an advertised block.
        break;
      }
    }

    const parsed = Array.from(allSupported);

    obd2Emitter.emit(Obd2EventName.SUPPORTED_PIDS, {
      pids: parsed,
      timestamp: Date.now(),
    });

    return parsed;
  }

  public async connect(macAddress: string): Promise<boolean> {
    return await Obd2.connect(macAddress);
  }

  public async disconnect(): Promise<boolean> {
    return await Obd2.disconnect();
  }

  public async getConnectionState(): Promise<string> {
    return await Obd2.getConnectionState();
  }

  public startPolling(pids: Obd2Pid[], intervalMs: number = 250): void {
    const safeInterval = Number.isFinite(intervalMs)
      ? Math.max(0, intervalMs)
      : 250;
    const formattedPids = pids.map(
      (pid) => `${Obd2ServiceMode.CURRENT_DATA}${pid.trim().toUpperCase()}`
    );
    Obd2.startPolling(formattedPids, safeInterval);
  }

  public stopPolling(): void {
    Obd2.stopPolling();
  }

  public async readPid(pid: string): Promise<string> {
    return await Obd2.readPid(pid);
  }

  public async readAndParsePid(pid: Obd2Pid): Promise<number | null> {
    // Must prefix with service mode "01" — bare PID alone is not a valid OBD2 command.
    const rawData = await Obd2.readPid(`${Obd2ServiceMode.CURRENT_DATA}${pid}`);
    return Obd2Parser.parseRawData(pid, rawData);
  }

  public async readDtc(): Promise<DtcResult> {
    // The native side only returns { rawDtc: string }. Decode it here so
    // `codes`, `milOn`, and `dtcCount` are properly populated at runtime.
    const result = (await Obd2.readDtc()) as unknown as { rawDtc?: string };
    const raw = result?.rawDtc ?? '';

    const codes: DtcCode[] = Obd2Parser.parseDtcCodes(raw).map((code) => ({
      code,
      category: (code.charAt(0) as DtcCategory) ?? DtcCategory.POWERTRAIN,
      status: DtcStatus.STORED,
      description: null,
    }));

    // MIL state lives in Mode 01 PID 01, not in the Mode 03 reply.
    let milOn = codes.length > 0;
    let dtcCount = codes.length;
    try {
      const monitor = Obd2Parser.parseMonitorStatus(
        await Obd2.readPid(
          `${Obd2ServiceMode.CURRENT_DATA}${Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED}`
        )
      );
      if (monitor) {
        milOn = monitor.milOn;
        dtcCount = monitor.dtcCount;
      }
    } catch {
      // Monitor status is optional — fall back to what Mode 03 reported.
    }

    const dtcResult: DtcResult = {
      codes,
      milOn,
      dtcCount,
      timestamp: Date.now(),
    };
    obd2Emitter.emit(Obd2EventName.DTC_RECEIVED, dtcResult);

    return dtcResult;
  }

  public async clearDtc(): Promise<boolean> {
    try {
      const success = await Obd2.clearDtc();
      const payload: DtcClearResult = {
        success,
        error: success ? null : 'ECU did not confirm DTC clear',
        timestamp: Date.now(),
      };
      obd2Emitter.emit(Obd2EventName.DTC_CLEARED, payload);
      return success;
    } catch (error: any) {
      const payload: DtcClearResult = {
        success: false,
        error: error?.message ?? 'Unknown error',
        timestamp: Date.now(),
      };
      obd2Emitter.emit(Obd2EventName.DTC_CLEARED, payload);
      throw error;
    }
  }

  public addListener<K extends Obd2EventName>(
    event: K,
    callback: (data: any) => void
  ) {
    return obd2Emitter.addListener(
      event,
      callback as (...args: unknown[]) => unknown
    );
  }

  public removeAllListeners(event: Obd2EventName): void {
    obd2Emitter.removeAllListeners(event);
    // Preserve the internal raw-data → parsed PID_DATA bridge if callers clear DATA listeners.
    if (event === Obd2EventName.DATA) {
      this.dataListener = null;
      this.setupInternalListeners();
    }
  }
}

export default new Obd2Manager();
