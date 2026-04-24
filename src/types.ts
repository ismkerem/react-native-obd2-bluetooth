// ============================================================================
// OBD2 Classic Bluetooth - Type Definitions
// ============================================================================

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

export interface RpmData {
  rpm: number;
  timestamp: number;
}

export interface SpeedData {
  speed: number;
  timestamp: number;
}

export interface CoolantTemperatureData {
  temperature: number;
  timestamp: number;
}

export interface IntakeTemperatureData {
  temperature: number;
  timestamp: number;
}

export interface FuelLevelData {
  level: number;
  timestamp: number;
}

export interface FuelRateData {
  rate: number;
  timestamp: number;
}

export interface FuelSystemStatusData {
  status: FuelSystemStatus;
  timestamp: number;
}

export enum FuelSystemStatus {
  OPEN_LOOP_INSUFFICIENT_TEMP = 1,
  CLOSED_LOOP = 2,
  OPEN_LOOP_LOAD_OR_DECEL = 4,
  OPEN_LOOP_SYSTEM_FAILURE = 8,
  CLOSED_LOOP_FAULT = 16,
}

export interface EngineLoadData {
  load: number;
  timestamp: number;
}

export interface TorqueData {
  torquePercent: number;
  referenceTorque: number | null;
  actualTorque: number | null;
  timestamp: number;
}

export interface ThrottlePositionData {
  position: number;
  timestamp: number;
}

export interface MafData {
  rate: number;
  timestamp: number;
}

export interface ManifoldPressureData {
  pressure: number;
  timestamp: number;
}

export interface TimingAdvanceData {
  advance: number;
  timestamp: number;
}

export interface VoltageData {
  voltage: number;
  timestamp: number;
}

export interface VehicleInfo {
  vin: string | null;
  calibrationId: string | null;
  ecuName: string | null;
}

export interface Obd2LiveData {
  rpm: RpmData | null;
  speed: SpeedData | null;
  coolantTemperature: CoolantTemperatureData | null;
  intakeTemperature: IntakeTemperatureData | null;
  fuelLevel: FuelLevelData | null;
  fuelRate: FuelRateData | null;
  engineLoad: EngineLoadData | null;
  torque: TorqueData | null;
  throttlePosition: ThrottlePositionData | null;
  maf: MafData | null;
  manifoldPressure: ManifoldPressureData | null;
  timingAdvance: TimingAdvanceData | null;
  voltage: VoltageData | null;
}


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


export interface FreezeFrameData {
  dtcCode: string;
  rpm: number | null;
  speed: number | null;
  coolantTemperature: number | null;
  engineLoad: number | null;
  fuelSystemStatus: number | null;
  timestamp: number;
}


export enum Obd2EventName {
  CONNECTION_STATE_CHANGED = 'obd2_connection_state_changed',
  RPM_DATA = 'obd2_rpm_data',
  SPEED_DATA = 'obd2_speed_data',
  COOLANT_TEMPERATURE = 'obd2_coolant_temperature',
  INTAKE_TEMPERATURE = 'obd2_intake_temperature',
  FUEL_LEVEL = 'obd2_fuel_level',
  FUEL_RATE = 'obd2_fuel_rate',
  ENGINE_LOAD = 'obd2_engine_load',
  TORQUE_DATA = 'obd2_torque_data',
  THROTTLE_POSITION = 'obd2_throttle_position',
  MAF_DATA = 'obd2_maf_data',
  MANIFOLD_PRESSURE = 'obd2_manifold_pressure',
  TIMING_ADVANCE = 'obd2_timing_advance',
  VOLTAGE_DATA = 'obd2_voltage_data',
  FUEL_SYSTEM_STATUS = 'obd2_fuel_system_status',
  DTC_RECEIVED = 'obd2_dtc_received',
  DTC_CLEARED = 'obd2_dtc_cleared',
  RAW_DATA = 'obd2_raw_data',
  ERROR = 'obd2_error',
}

export interface Obd2EventPayloadMap {
  [Obd2EventName.CONNECTION_STATE_CHANGED]: ConnectionInfo;
  [Obd2EventName.RPM_DATA]: RpmData;
  [Obd2EventName.SPEED_DATA]: SpeedData;
  [Obd2EventName.COOLANT_TEMPERATURE]: CoolantTemperatureData;
  [Obd2EventName.INTAKE_TEMPERATURE]: IntakeTemperatureData;
  [Obd2EventName.FUEL_LEVEL]: FuelLevelData;
  [Obd2EventName.FUEL_RATE]: FuelRateData;
  [Obd2EventName.ENGINE_LOAD]: EngineLoadData;
  [Obd2EventName.TORQUE_DATA]: TorqueData;
  [Obd2EventName.THROTTLE_POSITION]: ThrottlePositionData;
  [Obd2EventName.MAF_DATA]: MafData;
  [Obd2EventName.MANIFOLD_PRESSURE]: ManifoldPressureData;
  [Obd2EventName.TIMING_ADVANCE]: TimingAdvanceData;
  [Obd2EventName.VOLTAGE_DATA]: VoltageData;
  [Obd2EventName.FUEL_SYSTEM_STATUS]: FuelSystemStatusData;
  [Obd2EventName.DTC_RECEIVED]: DtcResult;
  [Obd2EventName.DTC_CLEARED]: DtcClearResult;
  [Obd2EventName.RAW_DATA]: RawDataEvent;
  [Obd2EventName.ERROR]: Obd2Error;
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

export enum Obd2Pid {
  RPM = '0C',
  SPEED = '0D',
  COOLANT_TEMPERATURE = '05',
  INTAKE_TEMPERATURE = '0F',
  FUEL_LEVEL = '2F',
  FUEL_RATE = '5E',
  ENGINE_LOAD = '04',
  ACTUAL_TORQUE = '62',
  REFERENCE_TORQUE = '63',
  THROTTLE_POSITION = '11',
  MAF = '10',
  MANIFOLD_PRESSURE = '0B',
  TIMING_ADVANCE = '0E',
  FUEL_SYSTEM_STATUS = '03',
}
