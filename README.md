# react-native-obd2-bluetooth

A React Native **TurboModule** for communicating with ELM327 OBD2 adapters over **Classic Bluetooth**. Built for Android and implemented as a New Architecture module using the React Native codegen spec.

> **⚠️ Platform & Hardware Support:** **Android only** and **Classic Bluetooth (ELM327) only** are supported. iOS, Wi-Fi, USB, and BLE (Bluetooth Low Energy) adapters are **not** supported.

---

## Features

- 🔵 **Classic Bluetooth only** — connects to paired ELM327 Classic Bluetooth adapters
- 🤖 **Android only** — native Kotlin TurboModule built for React Native New Architecture
- 📡 **Dynamic PID polling** — poll any combination of OBD2 PIDs at a configurable interval
- 🔢 **Comprehensive PID parser** — auto-decodes raw hex responses for 100+ standard PIDs (`Obd2Pid` enum)
- 🎯 **Event-driven API** — subscribe to individual PIDs via `onPidData` or listen to raw events with `addListener`
- 🩺 **DTC support** — read and clear Diagnostic Trouble Codes (Service Mode 03 / 04), including multi-frame ISO-TP CAN and multi-ECU responses
- ✅ **TypeScript-first** — full type definitions included

---

## Requirements

| Requirement | Minimum |
|---|---|
| Platform | Android only (API 24+) |
| React Native | 0.73+ (New Architecture) |
| Connection | Classic Bluetooth only (paired ELM327 adapter) |

---

## Installation

```sh
npm install react-native-obd2-bluetooth
# or
yarn add react-native-obd2-bluetooth
```

The Android native module is autolinked automatically. Rebuild your Android app after installing:

```sh
npx react-native run-android
```

### Android Permissions

Add the following permissions to your app's `AndroidManifest.xml`:

```xml
<!-- Android 11 and below -->
<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />

<!-- Android 12+ -->
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
```

At runtime, request the appropriate permissions before using the library:

```ts
import { PermissionsAndroid, Platform } from 'react-native';

const requestPermissions = async () => {
  if (Platform.OS === 'android') {
    if (Platform.Version >= 31) {
      await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      ]);
    } else {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
    }
  }
};
```

---

## Usage

### 1. Import

```ts
import Obd2Manager, {
  Obd2Pid,
  Obd2EventName,
  ConnectionState,
  type BluetoothDevice,
} from 'react-native-obd2-bluetooth';
```

### 2. List paired devices

Before connecting, pair your ELM327 adapter with the Android device via the system Bluetooth settings.

```ts
const devices: BluetoothDevice[] = await Obd2Manager.getPairedDevices();
// [{ name: 'OBDII', address: '00:1D:A5:02:03:9C', bonded: true }, ...]
```

### 3. Connect

```ts
const success = await Obd2Manager.connect('00:1D:A5:02:03:9C'); // MAC address
```

### 4. Listen to connection state & errors

```ts
const connListener = Obd2Manager.addListener(
  Obd2EventName.CONNECTION_STATE_CHANGED,
  (data) => {
    console.log(data.state); // 'connecting' | 'connected' | 'disconnected' | 'error'
    if (data.message) {
      console.log(data.message);
    }
  }
);

const errorListener = Obd2Manager.addListener(
  Obd2EventName.ERROR,
  (err) => {
    console.warn(err.code, err.message); // { code, message, details, timestamp }
  }
);

// Cleanup
connListener.remove();
errorListener.remove();
```

### 5. Start polling PIDs

After connecting, start polling one or more PIDs at the desired interval (in milliseconds):

```ts
Obd2Manager.startPolling(
  [
    Obd2Pid.RPM,
    Obd2Pid.SPEED,
    Obd2Pid.COOLANT_TEMPERATURE,
    Obd2Pid.ENGINE_LOAD,
    Obd2Pid.THROTTLE_POSITION,
    Obd2Pid.FUEL_LEVEL,
  ],
  500 // poll every 500ms
);
```

### 6. Subscribe to PID data

```ts
const rpmListener = Obd2Manager.onPidData(Obd2Pid.RPM, (value) => {
  console.log(`RPM: ${value}`);
});

const speedListener = Obd2Manager.onPidData(Obd2Pid.SPEED, (value) => {
  console.log(`Speed: ${value} km/h`);
});

// Cleanup
rpmListener.remove();
speedListener.remove();
```

### 7. Read a single PID on demand

```ts
// Returns the parsed numeric value
const temp = await Obd2Manager.readAndParsePid(Obd2Pid.COOLANT_TEMPERATURE);
console.log(`Coolant Temp: ${temp} °C`);

// Returns the raw hex string
const raw = await Obd2Manager.readPid('010C');
```

### 8. Query supported PIDs

Automatically chains across all advertised PID ranges (`01–20`, `21–40`, `41–60`, … up to `C1–E0`) and combines multi-ECU responses:

```ts
const supported: string[] = await Obd2Manager.getSupportedData();
console.log(supported); // ['01', '04', '05', '0C', '0D', '20', '2F', ...]
```

### 9. Read & clear DTCs

Supports single-frame, multi-frame ISO-TP CAN, and multi-ECU responses:

```ts
// Read Diagnostic Trouble Codes (Mode 03 + Mode 01 PID 01 MIL status)
const result = await Obd2Manager.readDtc();
console.log(result.milOn);    // MIL (check engine light) status
console.log(result.dtcCount); // Number of codes
console.log(result.codes);    // Array of DtcCode objects

// Clear DTCs (Mode 04 — returns true only when ECU confirms with 0x44)
const cleared = await Obd2Manager.clearDtc();
console.log(`Cleared: ${cleared}`);
```

### 10. Stop polling & disconnect

```ts
Obd2Manager.stopPolling();
await Obd2Manager.disconnect();
```

---

## API Reference

### `Obd2Manager`

| Method | Signature | Description |
|---|---|---|
| `getPairedDevices` | `() => Promise<BluetoothDevice[]>` | Returns all Bluetooth-paired devices |
| `connect` | `(macAddress: string) => Promise<boolean>` | Connects to an ELM327 adapter |
| `disconnect` | `() => Promise<boolean>` | Disconnects the current session |
| `getConnectionState` | `() => Promise<string>` | Returns the current connection state |
| `startPolling` | `(pids: Obd2Pid[], intervalMs?: number) => void` | Starts periodic PID polling (default: 250ms) |
| `stopPolling` | `() => void` | Stops the polling loop |
| `onPidData` | `(pid: Obd2Pid, callback: (value: number) => void) => EmitterSubscription` | Subscribes to decoded data for a specific PID |
| `readPid` | `(pid: string) => Promise<string>` | Sends a raw OBD2 command and returns the raw response |
| `readAndParsePid` | `(pid: Obd2Pid) => Promise<number \| null>` | Reads and decodes a single PID |
| `getSupportedData` | `() => Promise<string[]>` | Queries all advertised supported PID ranges across responding ECUs |
| `readDtc` | `() => Promise<DtcResult>` | Reads stored Diagnostic Trouble Codes (supports multi-frame CAN & multi-ECU) and MIL status |
| `clearDtc` | `() => Promise<boolean>` | Clears stored DTCs and returns `true` when confirmed by the ECU (`0x44`) |
| `addListener` | `(event: Obd2EventName, callback) => EmitterSubscription` | Subscribes to a raw library event |
| `removeAllListeners` | `(event: Obd2EventName) => void` | Removes user listeners for a given event (keeps internal polling bridge intact) |

### `Obd2EventName`

| Event | Payload | Description |
|---|---|---|
| `CONNECTION_STATE_CHANGED` | `{ state: ConnectionState, message?: string }` | Fired when connection state changes |
| `PID_DATA` | `{ pid: string, value: number, timestamp: number }` | Fired for each decoded PID value from polling |
| `DATA` | `{ pid: string, raw: string }` | Raw polling response event from the native layer |
| `DTC_RECEIVED` | `DtcResult` | Fired when DTCs are read |
| `DTC_CLEARED` | `DtcClearResult` | Fired when DTC clear completes or fails |
| `SUPPORTED_PIDS` | `SupportedPidsResult` | Fired with the list of supported PIDs |
| `ERROR` | `Obd2Error` | Fired on connection, timeout, or polling errors |
| `RAW_DATA` | `RawDataEvent` | Reserved event name for raw command/response pairs |

### Key Types

```ts
interface BluetoothDevice {
  name: string;
  address: string;
  bonded: boolean;
}

enum ConnectionState {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  ERROR = 'error',
}

interface DtcResult {
  codes: DtcCode[];
  milOn: boolean;
  dtcCount: number;
  timestamp: number;
}

interface DtcCode {
  code: string;          // e.g. 'P0300'
  category: DtcCategory; // 'P' | 'C' | 'B' | 'U'
  status: DtcStatus;     // 'active' | 'stored' | 'pending'
  description: string | null;
}

interface DtcClearResult {
  success: boolean;
  error: string | null;
  timestamp: number;
}

interface Obd2Error {
  code: Obd2ErrorCode;
  message: string;
  details: string | null;
  timestamp: number;
}
```

---

## Supported PIDs (`Obd2Pid`)

The `Obd2Pid` enum covers all standard SAE J1979 / ISO 15031-5 PIDs (Service Mode 01) including:

| PID | Description | Unit |
|---|---|---|
| `RPM` | Engine RPM | rpm |
| `SPEED` | Vehicle speed | km/h |
| `COOLANT_TEMPERATURE` | Engine coolant temperature | °C |
| `ENGINE_LOAD` | Calculated engine load | % |
| `THROTTLE_POSITION` | Throttle position | % |
| `FUEL_LEVEL` | Fuel tank level | % |
| `MAF` | Mass air flow rate | g/s |
| `MANIFOLD_PRESSURE` | Intake manifold absolute pressure | kPa |
| `TIMING_ADVANCE` | Ignition timing advance | ° before TDC |
| `INTAKE_TEMPERATURE` | Intake air temperature | °C |
| `FUEL_PRESSURE` | Fuel pressure | kPa |
| `CONTROL_MODULE_VOLTAGE` | Battery / control module voltage | V |
| `ENGINE_OIL_TEMPERATURE` | Engine oil temperature | °C |
| `FUEL_RATE` | Engine fuel consumption rate | L/h |
| `ACTUAL_TORQUE` | Actual engine torque | % |
| `TURBOCHARGER_RPM` | Turbocharger RPM | rpm |
| `ODOMETER` | Odometer reading | km |
| `AMBIENT_AIR_TEMPERATURE` | Ambient air temperature | °C |
| ... | 100+ more PIDs | — |

See [`src/types/pids.ts`](./src/types/pids.ts) for the complete list.

---

## OBD2 Service Modes

The library uses `Obd2ServiceMode` internally to format commands:

| Mode | Description |
|---|---|
| `01` | Current live data |
| `02` | Freeze frame data |
| `03` | Read DTCs |
| `04` | Clear DTCs |
| `05` | Oxygen sensor test results |
| `06` | System monitoring test results |
| `07` | Pending DTCs |
| `08` | Control operation of on-board system |
| `09` | Vehicle information |
| `0A` | Permanent DTCs |


---

## License

MIT 

