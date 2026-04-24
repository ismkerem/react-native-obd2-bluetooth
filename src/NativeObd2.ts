import { TurboModuleRegistry, type TurboModule } from 'react-native';


export interface Spec extends TurboModule {
  getPairedDevices(): Promise<Object[]>;
  connect(macAddress: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
  getConnectionState(): Promise<string>;



  getSupportedData(): Promise<Object[]>;

  startPolling(pids: string[], intervalMs: number): void;
  stopPolling(): void;

  readPid(pid: string): Promise<string>;

  readDtc(): Promise<Object>;
  clearDtc(): Promise<boolean>;

  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('Obd2');
