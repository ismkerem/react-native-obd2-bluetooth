# react-native-obd2

A React Native **TurboModule** for communicating with OBD2 adapters over **Classic Bluetooth**. Built for Android and implemented as a New Architecture module using the React Native codegen spec.

> **⚠️ Hardware requirement:** Only **Bluetooth ELM327** adapters are supported. Wi-Fi and USB adapters are not supported.

> **⚠️ Platform support:** Android only (Phase 1).

---

## Features

- 🔵 **Classic Bluetooth** — connects to paired ELM327 Bluetooth adapters
- 📡 **Dynamic PID polling** — poll any combination of OBD2 PIDs at a configurable interval
- 🔢 **Comprehensive PID parser** — auto-decodes raw hex responses for 100+ standard PIDs (`Obd2Pid` enum)
- 🎯 **Event-driven API** — subscribe to individual PIDs via `onPidData` or listen to raw events with `addListener`
- 🩺 **DTC support** — read and clear Diagnostic Trouble Codes (Service Mode 03 / 04)
- ✅ **TypeScript-first** — full type definitions included

---

## Requirements

| Requirement | Minimum |
|---|---|
| React Native | 0.73+ (New Architecture) |
| Android API | 21+ |
| Bluetooth | Classic Bluetooth (ELM327 adapter) |

---

## Installation

Clone or copy the library source into your project or workspace and link it locally.

```sh
# In your app's package.json, add:
"react-native-obd2": "file:../react-native-obd2"
```

Then install:

```sh
yarn install
# or
npm install
```

### Android Permissions

Add the following permissions to your app's `AndroidManifest.xml`:

```xml
<!-- Android 11 and below -->
<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />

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
} from 'react-native-obd2';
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

### 4. Listen to connection state changes

```ts
const listener = Obd2Manager.addListener(
  Obd2EventName.CONNECTION_STATE_CHANGED,
  (data) => {
    console.log(data.state); // 'connecting' | 'connected' | 'disconnected' | 'error'
  }
);

// Cleanup
listener.remove();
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

```ts
const supported: string[] = await Obd2Manager.getSupportedData();
console.log(supported); // ['0C', '0D', '05', ...]
```

### 9. Read & clear DTCs

```ts
// Read Diagnostic Trouble Codes
const result = await Obd2Manager.readDtc();
console.log(result.milOn);    // MIL (check engine light) status
console.log(result.dtcCount); // Number of codes
console.log(result.codes);    // Array of DtcCode objects

// Clear DTCs
await Obd2Manager.clearDtc();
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
| `getSupportedData` | `() => Promise<string[]>` | Queries which PIDs the vehicle supports |
| `readDtc` | `() => Promise<DtcResult>` | Reads stored Diagnostic Trouble Codes |
| `clearDtc` | `() => Promise<boolean>` | Clears stored DTCs |
| `addListener` | `(event: Obd2EventName, callback) => EmitterSubscription` | Subscribes to a raw library event |
| `removeAllListeners` | `(event: Obd2EventName) => void` | Removes all listeners for a given event |

### `Obd2EventName`

| Event | Description |
|---|---|
| `CONNECTION_STATE_CHANGED` | Fired when connection state changes |
| `PID_DATA` | Fired for each decoded PID value from polling |
| `DATA` | Raw data event from the native layer |
| `DTC_RECEIVED` | Fired when DTCs are read |
| `DTC_CLEARED` | Fired when DTCs are cleared |
| `SUPPORTED_PIDS` | Fired with the list of supported PIDs |
| `RAW_DATA` | Fired with raw command/response pairs |
| `ERROR` | Fired on library errors |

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
  code: string;       // e.g. 'P0300'
  category: DtcCategory; // 'P' | 'C' | 'B' | 'U'
  status: DtcStatus;  // 'active' | 'stored' | 'pending'
  description: string | null;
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

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)

---

## License

MIT — see [LICENSE](./LICENSE) for details.

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
