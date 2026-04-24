import { NativeEventEmitter } from 'react-native';
import Obd2 from './NativeObd2';
import { Obd2EventName, type Obd2EventPayloadMap, type BluetoothDevice, type DtcResult, Obd2Pid } from './types';
import { Obd2Parser } from './Obd2Parser';

const obd2Emitter = new NativeEventEmitter(Obd2);

class Obd2Manager {
  private nativeListeners: any[] = [];

  constructor() {
    this.setupInternalListeners();
  }


  private setupInternalListeners() {
    const dataListener = obd2Emitter.addListener('obd2_data', ((event: { pid: string, raw: string }) => {
      const cleanPid = event.pid.startsWith('01') ? event.pid.substring(2) : event.pid;

      const parsedValue = Obd2Parser.parseRawData(cleanPid, event.raw);

      if (parsedValue !== null) {
        let eventName: Obd2EventName | null = null;
        const payload: any = { timestamp: Date.now() };

        switch (cleanPid) {
          case Obd2Pid.RPM:
            eventName = Obd2EventName.RPM_DATA;
            payload.rpm = parsedValue;
            break;
          case Obd2Pid.SPEED:
            eventName = Obd2EventName.SPEED_DATA;
            payload.speed = parsedValue;
            break;
          case Obd2Pid.COOLANT_TEMPERATURE:
            eventName = Obd2EventName.COOLANT_TEMPERATURE;
            payload.temperature = parsedValue;
            break;
          case Obd2Pid.INTAKE_TEMPERATURE:
            eventName = Obd2EventName.INTAKE_TEMPERATURE;
            payload.temperature = parsedValue;
            break;
          case Obd2Pid.ENGINE_LOAD:
            eventName = Obd2EventName.ENGINE_LOAD;
            payload.load = parsedValue;
            break;
          case Obd2Pid.THROTTLE_POSITION:
            eventName = Obd2EventName.THROTTLE_POSITION;
            payload.position = parsedValue;
            break;
          case Obd2Pid.FUEL_LEVEL:
            eventName = Obd2EventName.FUEL_LEVEL;
            payload.level = parsedValue;
            break;
          case Obd2Pid.FUEL_RATE:
            eventName = Obd2EventName.FUEL_RATE;
            payload.rate = parsedValue;
            break;
          case Obd2Pid.ACTUAL_TORQUE:
            eventName = Obd2EventName.TORQUE_DATA;
            payload.actualTorque = parsedValue;
            payload.torquePercent = parsedValue;
            payload.referenceTorque = null;
            break;
          case Obd2Pid.REFERENCE_TORQUE:
            eventName = Obd2EventName.TORQUE_DATA;
            payload.referenceTorque = parsedValue;
            payload.actualTorque = null;
            payload.torquePercent = 0;
            break;
          case Obd2Pid.MAF:
            eventName = Obd2EventName.MAF_DATA;
            payload.rate = parsedValue;
            break;
          case Obd2Pid.MANIFOLD_PRESSURE:
            eventName = Obd2EventName.MANIFOLD_PRESSURE;
            payload.pressure = parsedValue;
            break;
          case Obd2Pid.TIMING_ADVANCE:
            eventName = Obd2EventName.TIMING_ADVANCE;
            payload.advance = parsedValue;
            break;
          case Obd2Pid.FUEL_SYSTEM_STATUS:
            eventName = Obd2EventName.FUEL_SYSTEM_STATUS;
            payload.status = parsedValue;
            break;
        }

        if (eventName) {
          obd2Emitter.emit(eventName, payload);
        }
      }
    }) as (...args: unknown[]) => unknown);

    const connListener = obd2Emitter.addListener('obd2_connection_state_changed', ((event: { state: string }) => {
      obd2Emitter.emit(Obd2EventName.CONNECTION_STATE_CHANGED, {
        state: event.state,
        device: null,
        protocolVersion: null,
        firmwareVersion: null
      });
    }) as (...args: unknown[]) => unknown);

    this.nativeListeners.push(dataListener, connListener);
  }

  public async getPairedDevices(): Promise<BluetoothDevice[]> {
    const devices = await Obd2.getPairedDevices();
    return devices as unknown as BluetoothDevice[];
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
    const rawData = await Obd2.readPid(pid);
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
    callback: (data: Obd2EventPayloadMap[K]) => void
  ) {
    return obd2Emitter.addListener(event, callback as (...args: unknown[]) => unknown);
  }

  public removeAllListeners(event: Obd2EventName): void {
    obd2Emitter.removeAllListeners(event);
  }
}

export default new Obd2Manager();
