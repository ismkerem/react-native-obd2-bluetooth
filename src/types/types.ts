// ============================================================================
// OBD2 Classic Bluetooth - Type Definitions
// ============================================================================

import type { Obd2Pid } from './pids';

// ---------------------------------------------------------------------------
// Connection & Bluetooth Types
// ---------------------------------------------------------------------------

export interface BluetoothDevice {
  name: string;
  address: string;
  bonded: boolean;
}

export enum ConnectionState {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  ERROR = 'error',
}

export interface ConnectionInfo {
  state: ConnectionState;
  device: BluetoothDevice | null;
  protocolVersion: string | null;
  firmwareVersion: string | null;
}

// ---------------------------------------------------------------------------
// Vehicle & Generic Data Types
// ---------------------------------------------------------------------------

export interface VehicleInfo {
  vin: string | null;
  calibrationId: string | null;
  ecuName: string | null;
}

export interface GenericObd2Data {
  value: number;
  timestamp: number;
}

// ---------------------------------------------------------------------------
// Diagnostic Trouble Code (DTC) Types
// ---------------------------------------------------------------------------

export enum DtcCategory {
  POWERTRAIN = 'P',
  CHASSIS = 'C',
  BODY = 'B',
  NETWORK = 'U',
}

export enum DtcStatus {
  ACTIVE = 'active',
  STORED = 'stored',
  PENDING = 'pending',
}

export interface DtcCode {
  code: string;
  category: DtcCategory;
  status: DtcStatus;
  description: string | null;
}

export interface DtcResult {
  codes: DtcCode[];
  milOn: boolean;
  dtcCount: number;
  timestamp: number;
}

export interface DtcClearResult {
  success: boolean;
  error: string | null;
  timestamp: number;
}

export interface SupportedPidsResult {
  pids: string[];
  timestamp: number;
}

// ---------------------------------------------------------------------------
// Freeze Frame, Events, Errors & Configuration Types
// ---------------------------------------------------------------------------

export interface FreezeFrameData {
  dtcCode: string;
  rpm: number | null;
  speed: number | null;
  coolantTemperature: number | null;
  engineLoad: number | null;
  fuelSystemStatus: number | null;
  timestamp: number;
}

export interface RawDataEvent {
  command: string;
  response: string;
  timestamp: number;
}

export interface Obd2Error {
  code: Obd2ErrorCode;
  message: string;
  details: string | null;
  timestamp: number;
}

export enum Obd2ErrorCode {
  BLUETOOTH_DISABLED = 'BLUETOOTH_DISABLED',
  BLUETOOTH_PERMISSION_DENIED = 'BLUETOOTH_PERMISSION_DENIED',
  DEVICE_NOT_FOUND = 'DEVICE_NOT_FOUND',
  CONNECTION_FAILED = 'CONNECTION_FAILED',
  CONNECTION_LOST = 'CONNECTION_LOST',
  ELM_INIT_FAILED = 'ELM_INIT_FAILED',
  PROTOCOL_NOT_FOUND = 'PROTOCOL_NOT_FOUND',
  COMMAND_TIMEOUT = 'COMMAND_TIMEOUT',
  INVALID_RESPONSE = 'INVALID_RESPONSE',
  PID_NOT_SUPPORTED = 'PID_NOT_SUPPORTED',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

export interface Obd2Config {
  pollingIntervalMs?: number;
  commandTimeoutMs?: number;
  autoReconnect?: boolean;
  maxReconnectAttempts?: number;
  reconnectDelayMs?: number;
  enabledPids?: Obd2Pid[];
  debugMode?: boolean;
  adaptiveTiming?: boolean;
}

export enum Obd2ServiceMode {
  CURRENT_DATA = '01',
  FREEZE_DATA = '02',
  DIAGNOSTIC_TROUBLE_CODES = '03',
  CLEAR_DIAGNOSTIC_TROUBLE_CODES = '04',
  TEST_OXYGEN_SENSOR = '05',
  TEST_SYSTEM_MONITORING = '06',
  PENDING_DIAGNOSTIC_TROUBLE_CODE = '07',
  CONTROL_OPERATION_SYSTEM = '08',
  VEHICLE_INFO = '09',
  PERMANENT_DIAGNOSTIC_TROUBLE_CODE = '0A',
}
