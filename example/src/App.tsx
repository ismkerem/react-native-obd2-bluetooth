import { useState, useEffect } from 'react';
import {
  StyleSheet, View, Text, TouchableOpacity,
  FlatList, PermissionsAndroid, Platform
} from 'react-native';

// Ana Kütüphanemizi import ediyoruz!
import Obd2Manager, {
  Obd2EventName,
  Obd2Pid,
  type BluetoothDevice,
  ConnectionState
} from 'react-native-obd2';

export default function App() {
  const [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [connectionState, setConnectionState] = useState<string>(ConnectionState.DISCONNECTED);
  const [rpm, setRpm] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(0);
  const [coolantTemp, setCoolantTemp] = useState<number>(0);
  const [engineLoad, setEngineLoad] = useState<number>(0);
  const [fuelLevel, setFuelLevel] = useState<number>(0);
  const [maf, setMaf] = useState<number>(0);
  const [manifoldPressure, setManifoldPressure] = useState<number>(0);
  const [throttlePosition, setThrottlePosition] = useState<number>(0);
  const [actualTorque, setActualTorque] = useState<number>(0);
  const [fuelSystemStatus, setFuelSystemStatus] = useState<number>(0);
  const [fuelRate, setFuelRate] = useState<number>(0);

  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    // 1. Android için gerekli Bluetooth izinlerini istiyoruz
    requestPermissions();

    // 2. Eventleri Dinlemeye Başla
    const rpmListener = Obd2Manager.addListener(Obd2EventName.RPM_DATA, (data) => setRpm(data.rpm));
    const speedListener = Obd2Manager.addListener(Obd2EventName.SPEED_DATA, (data) => setSpeed(data.speed));
    const tempListener = Obd2Manager.addListener(Obd2EventName.COOLANT_TEMPERATURE, (data) => setCoolantTemp(data.temperature));
    const loadListener = Obd2Manager.addListener(Obd2EventName.ENGINE_LOAD, (data) => setEngineLoad(data.load));
    const fuelLvlListener = Obd2Manager.addListener(Obd2EventName.FUEL_LEVEL, (data) => setFuelLevel(data.level));
    const mafListener = Obd2Manager.addListener(Obd2EventName.MAF_DATA, (data) => setMaf(data.rate));
    const pressureListener = Obd2Manager.addListener(Obd2EventName.MANIFOLD_PRESSURE, (data) => setManifoldPressure(data.pressure));
    const throttleListener = Obd2Manager.addListener(Obd2EventName.THROTTLE_POSITION, (data) => setThrottlePosition(data.position));
    const torqueListener = Obd2Manager.addListener(Obd2EventName.TORQUE_DATA, (data) => setActualTorque(data.actualTorque || 0));
    const fuelSysListener = Obd2Manager.addListener(Obd2EventName.FUEL_SYSTEM_STATUS, (data) => setFuelSystemStatus(data.status));
    const fuelRateListener = Obd2Manager.addListener(Obd2EventName.FUEL_RATE, (data) => setFuelRate(data.rate));

    // 3. Bağlantı Durumu Eventini Dinle
    const connListener = Obd2Manager.addListener(Obd2EventName.CONNECTION_STATE_CHANGED, (data) => {
      setConnectionState(data.state);

      // Eğer bağlantı başarılı olduysa, otomatik Polling (okuma) başlatalım
      if (data.state === 'connected') {
        Obd2Manager.startPolling([
          Obd2Pid.RPM,
          Obd2Pid.SPEED,
          Obd2Pid.COOLANT_TEMPERATURE,
          Obd2Pid.ENGINE_LOAD,
          Obd2Pid.FUEL_LEVEL,
          Obd2Pid.MAF,
          Obd2Pid.MANIFOLD_PRESSURE,
          Obd2Pid.THROTTLE_POSITION,
          Obd2Pid.ACTUAL_TORQUE,
          Obd2Pid.FUEL_SYSTEM_STATUS,
          Obd2Pid.FUEL_RATE,
        ], 500);
      }
    });

    // Sayfa kapandığında dinleyicileri temizle
    return () => {
      Obd2Manager.stopPolling();
      Obd2Manager.disconnect();
      rpmListener.remove();
      speedListener.remove();
      tempListener.remove();
      loadListener.remove();
      fuelLvlListener.remove();
      mafListener.remove();
      pressureListener.remove();
      throttleListener.remove();
      torqueListener.remove();
      fuelSysListener.remove();
      fuelRateListener.remove();
      connListener.remove();
    };
  }, []);

  // --- İzinler (Android 12+ ve Altı İçin) ---
  const requestPermissions = async () => {
    if (Platform.OS === 'android') {
      try {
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
        loadDevices();
      } catch (err) {
        console.warn(err);
      }
    }
  };

  // --- Cihazları Getir ---
  const loadDevices = async () => {
    try {
      const pairedDevices = await Obd2Manager.getPairedDevices();
      setDevices(pairedDevices);
      setErrorMsg('');
    } catch (e: any) {
      setErrorMsg(e.message || "Cihazlar alınamadı");
    }
  };

  // --- Bağlan / Bağlantıyı Kes ---
  const toggleConnection = async (macAddress: string) => {
    try {
      if (connectionState === 'connected') {
        await Obd2Manager.disconnect();
      } else {
        setConnectionState(ConnectionState.CONNECTING);
        await Obd2Manager.connect(macAddress);
      }
    } catch (e: any) {
      setErrorMsg(e.message);
      setConnectionState(ConnectionState.DISCONNECTED);
    }
  };

  // --- Arayüz Bileşenleri ---
  const renderDevice = ({ item }: { item: BluetoothDevice }) => (
    <TouchableOpacity
      style={styles.deviceButton}
      onPress={() => toggleConnection(item.address)}
      disabled={connectionState === ConnectionState.CONNECTING}
    >
      <Text style={styles.text}>Cihaz: {item.name} ({item.address})</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>OBD2 Test</Text>

      <Text style={styles.text}>Durum: {connectionState}</Text>
      {errorMsg !== '' && <Text style={styles.text}>Hata: {errorMsg}</Text>}

      {connectionState === 'connected' ? (
        <View style={styles.dataContainer}>
          <Text style={styles.text}>RPM: {Math.round(rpm)}</Text>
          <Text style={styles.text}>Hız: {speed} km/h</Text>
          <Text style={styles.text}>Motor Isısı: {coolantTemp} °C</Text>
          <Text style={styles.text}>Motor Yükü: %{Math.round(engineLoad)}</Text>
          <Text style={styles.text}>Yakıt Seviyesi: %{Math.round(fuelLevel)}</Text>
          <Text style={styles.text}>MAF: {maf} g/s</Text>
          <Text style={styles.text}>Manifold Basıncı: {manifoldPressure} kPa</Text>
          <Text style={styles.text}>Gaz Kelebeği: %{Math.round(throttlePosition)}</Text>
          <Text style={styles.text}>Tork: %{Math.round(actualTorque)}</Text>
          <Text style={styles.text}>Yakıt Sistemi Durumu: {fuelSystemStatus}</Text>
          <Text style={styles.text}>Yakıt Tüketimi: {fuelRate} L/h</Text>

          <TouchableOpacity
            style={styles.button}
            onPress={() => Obd2Manager.disconnect()}
          >
            <Text style={styles.text}>[ Bağlantıyı Kes ]</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.dataContainer}>
          <Text style={styles.text}>Eşleşmiş Cihazlar:</Text>
          <FlatList
            data={devices}
            keyExtractor={(item) => item.address}
            renderItem={renderDevice}
            ListEmptyComponent={
              <Text style={styles.text}>Hiç cihaz bulunamadı.</Text>
            }
          />
          <TouchableOpacity style={styles.button} onPress={loadDevices}>
            <Text style={styles.text}>[ Yenile ]</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: '#fff',
    paddingTop: 50,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 20,
    color: '#000',
  },
  dataContainer: {
    marginTop: 20,
  },
  text: {
    fontSize: 16,
    color: '#000',
    marginBottom: 10,
  },
  deviceButton: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ccc',
  },
  button: {
    marginTop: 20,
    padding: 10,
  }
});
