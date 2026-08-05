import { NativeEventEmitter } from 'react-native';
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

class Obd2Manager {
  private nativeListeners: any[] = [];

  constructor() {
    this.setupInternalListeners();
  }


  private setupInternalListeners() {
    const dataListener = obd2Emitter.addListener(Obd2EventName.DATA, ((event: { pid: string, raw: string }) => {
      const cleanPid = event.pid.startsWith(Obd2ServiceMode.CURRENT_DATA) ? event.pid.substring(2) : event.pid;

      const parsedValue = Obd2Parser.parseRawData(cleanPid, event.raw);

      if (parsedValue !== null) {
        obd2Emitter.emit(Obd2EventName.PID_DATA, { pid: cleanPid, value: parsedValue, timestamp: Date.now() });
      }

    }) as (...args: unknown[]) => unknown);

    // Note: CONNECTION_STATE_CHANGED from the native side is forwarded directly
    // to all JS subscribers. We do NOT re-emit it here to avoid an infinite loop
    // (listener → emit same event → triggers listener again).

    this.nativeListeners.push(dataListener);
  }

  public onPidData(pid: Obd2Pid, callback: (value: number) => void) {
    return obd2Emitter.addListener(Obd2EventName.PID_DATA, ((data: { pid: string, value: number }) => {
      if (data.pid === pid) callback(data.value);
    }) as (...args: unknown[]) => unknown);
  }

  public async getPairedDevices(): Promise<BluetoothDevice[]> {
    const devices = await Obd2.getPairedDevices();
    return devices as unknown as BluetoothDevice[];
  }

  public async getSupportedData(): Promise<string[]> {
    const raw = await Obd2.getSupportedData();

    // Locate the "4100" response header and take exactly the 4 data bytes that
    // follow. A plain string replace() was unsafe: the ELM327 can prefix the
    // reply with "SEARCHING..." or a CAN header, and when several ECUs answer
    // the payloads are concatenated — both cases produced bogus PID lists.
    const bytes = Obd2Parser.parseHexStringToBytes(raw, Obd2Pid.SUPPORTED_INFO_01_20);
    if (bytes.length < 6 || bytes[0] !== 0x41) return [];

    const hex = bytes
      .slice(2, 6)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join('');

    const parsed = Obd2Parser.parseSupportedPIDs(hex, 0x00);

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
    const formattedPids = pids.map(pid => `01${pid}`);
    Obd2.startPolling(formattedPids, intervalMs);
  }

  public stopPolling(): void {
    Obd2.stopPolling();
  }

  public async readPid(pid: string): Promise<string> {
    return await Obd2.readPid(pid);
  }


  public async readAndParsePid(pid: Obd2Pid): Promise<number | null> {
    // Must prefix with service mode "01" — bare PID alone is not a valid OBD2 command.
    const rawData = await Obd2.readPid(`01${pid}`);
    return Obd2Parser.parseRawData(pid, rawData);
  }

  public async readDtc(): Promise<DtcResult> {
    // The native side only returns { rawDtc: string }. Previously that object
    // was cast straight to DtcResult, so `codes`, `milOn` and `dtcCount` were
    // all undefined at runtime — decode them here instead.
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
        await Obd2.readPid(`${Obd2ServiceMode.CURRENT_DATA}${Obd2Pid.MONITOR_STATUS_SINCE_DTCS_CLEARED}`)
      );
      if (monitor) {
        milOn = monitor.milOn;
        dtcCount = monitor.dtcCount;
      }
    } catch {
      // Monitor status is optional — fall back to what Mode 03 reported.
    }

    const dtcResult: DtcResult = { codes, milOn, dtcCount, timestamp: Date.now() };
    obd2Emitter.emit(Obd2EventName.DTC_RECEIVED, dtcResult);

    return dtcResult;
  }

  public async clearDtc(): Promise<boolean> {
    try {
      const success = await Obd2.clearDtc();
      const payload: DtcClearResult = { success, error: null, timestamp: Date.now() };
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
    return obd2Emitter.addListener(event, callback as (...args: unknown[]) => unknown);
  }

  public removeAllListeners(event: Obd2EventName): void {
    obd2Emitter.removeAllListeners(event);
  }
}

export default new Obd2Manager();
