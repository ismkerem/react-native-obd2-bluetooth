import { NativeEventEmitter } from 'react-native';
import Obd2 from './NativeObd2';
import { type BluetoothDevice, type DtcResult, Obd2ServiceMode } from './types/types';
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

    // sendCommand on the native side already strips spaces, so the response
    // arrives as "41001AF0" — match without spaces.
    const cleaned = raw
      .replace(/4100/i, '')
      .replace(/\s/g, ''); // safety net in case spaces are ever present

    const parsed = Obd2Parser.parseSupportedPIDs(cleaned, 0x00);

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
    const result = await Obd2.readDtc();
    return result as unknown as DtcResult;
  }

  public async clearDtc(): Promise<boolean> {
    return await Obd2.clearDtc();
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
