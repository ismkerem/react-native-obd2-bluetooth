import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  FlatList,
  PermissionsAndroid,
  Platform,
} from 'react-native';

// Ana Kütüphanemizi import ediyoruz!
import Obd2Manager, {
  Obd2EventName,
  Obd2Pid,
  type BluetoothDevice,
  ConnectionState,
} from 'react-native-obd2-bluetooth';

export default function App() {
  const [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [connectionState, setConnectionState] = useState<string>(
    ConnectionState.DISCONNECTED
  );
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

  // --- Cihazları Getir ---
  const loadDevices = useCallback(async () => {
    try {
      const pairedDevices = await Obd2Manager.getPairedDevices();
      setDevices(pairedDevices);
      setErrorMsg('');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Cihazlar alınamadı');
    }
  }, []);

  // --- İzinler (Android 12+ ve Altı İçin) ---
  const requestPermissions = useCallback(async () => {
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
  }, [loadDevices]);

  useEffect(() => {
    // 1. Android için gerekli Bluetooth izinlerini istiyoruz
    requestPermissions();

    // 2. Eventleri Dinlemeye Başla
    const rpmListener = Obd2Manager.onPidData(Obd2Pid.RPM, (v) => setRpm(v));
    const speedListener = Obd2Manager.onPidData(Obd2Pid.SPEED, (v) =>
      setSpeed(v)
    );
    const tempListener = Obd2Manager.onPidData(
      Obd2Pid.COOLANT_TEMPERATURE,
      (v) => setCoolantTemp(v)
    );
    const loadListener = Obd2Manager.onPidData(Obd2Pid.ENGINE_LOAD, (v) =>
      setEngineLoad(v)
    );
    const fuelLvlListener = Obd2Manager.onPidData(Obd2Pid.FUEL_LEVEL, (v) =>
      setFuelLevel(v)
    );
    const mafListener = Obd2Manager.onPidData(Obd2Pid.MAF, (v) => setMaf(v));
    const pressureListener = Obd2Manager.onPidData(
      Obd2Pid.MANIFOLD_PRESSURE,
      (v) => setManifoldPressure(v)
    );
    const throttleListener = Obd2Manager.onPidData(
      Obd2Pid.THROTTLE_POSITION,
      (v) => setThrottlePosition(v)
    );
    const torqueListener = Obd2Manager.onPidData(Obd2Pid.ACTUAL_TORQUE, (v) =>
      setActualTorque(v)
    );
    const fuelSysListener = Obd2Manager.onPidData(
      Obd2Pid.FUEL_SYSTEM_STATUS,
      (v) => setFuelSystemStatus(v)
    );
    const fuelRateListener = Obd2Manager.onPidData(Obd2Pid.FUEL_RATE, (v) =>
      setFuelRate(v)
    );

    // 3. Bağlantı Durumu Eventini Dinle
    const connListener = Obd2Manager.addListener(
      Obd2EventName.CONNECTION_STATE_CHANGED,
      (data) => {
        setConnectionState(data.state);

        if (data.state === ConnectionState.CONNECTED) {
          setErrorMsg('');
          // Bağlantı başarılı olduysa otomatik Polling (okuma) başlat
          Obd2Manager.startPolling(
            [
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
            ],
            500
          );
        } else if (data.state === ConnectionState.ERROR && data.message) {
          setErrorMsg(data.message);
        }
      }
    );

    // 4. Kütüphaneden gelen hataları göster (bağlantı/polling sorunları
    //    aksi hâlde sessizce kayboluyordu)
    const errorListener = Obd2Manager.addListener(Obd2EventName.ERROR, (data) =>
      setErrorMsg(data?.message ?? 'Bilinmeyen hata')
    );

    // Sayfa kapandığında dinleyicileri temizle
    return () => {
      Obd2Manager.stopPolling();
      // disconnect() hata dönerse "unhandled promise rejection" oluşmasın.
      Obd2Manager.disconnect().catch(() => {});
      errorListener.remove();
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
  }, [requestPermissions]);

  // --- Bağlan / Bağlantıyı Kes ---
  const toggleConnection = async (macAddress: string) => {
    try {
      setErrorMsg('');
      if (connectionState === ConnectionState.CONNECTED) {
        await Obd2Manager.disconnect();
      } else {
        setConnectionState(ConnectionState.CONNECTING);
        await Obd2Manager.connect(macAddress);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Bağlantı hatası');
      setConnectionState(ConnectionState.DISCONNECTED);
    }
  };

  const handleDisconnect = async () => {
    try {
      setErrorMsg('');
      await Obd2Manager.disconnect();
    } catch (e: any) {
      setErrorMsg(e?.message || 'Bağlantı kesilemedi');
    }
  };

  // --- Arayüz Bileşenleri ---
  const renderDevice = ({ item }: { item: BluetoothDevice }) => (
    <TouchableOpacity
      style={styles.deviceButton}
      onPress={() => toggleConnection(item.address)}
      disabled={connectionState === ConnectionState.CONNECTING}
    >
      <Text style={styles.text}>
        Cihaz: {item.name} ({item.address})
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>OBD2 Test</Text>

      <Text style={styles.text}>Durum: {connectionState}</Text>
      {errorMsg !== '' && <Text style={styles.text}>Hata: {errorMsg}</Text>}

      {connectionState === ConnectionState.CONNECTED ? (
        <View style={styles.dataContainer}>
          <Text style={styles.text}>RPM: {Math.round(rpm)}</Text>
          <Text style={styles.text}>Hız: {speed} km/h</Text>
          <Text style={styles.text}>Motor Isısı: {coolantTemp} °C</Text>
          <Text style={styles.text}>Motor Yükü: %{Math.round(engineLoad)}</Text>
          <Text style={styles.text}>
            Yakıt Seviyesi: %{Math.round(fuelLevel)}
          </Text>
          <Text style={styles.text}>MAF: {maf} g/s</Text>
          <Text style={styles.text}>
            Manifold Basıncı: {manifoldPressure} kPa
          </Text>
          <Text style={styles.text}>
            Gaz Kelebeği: %{Math.round(throttlePosition)}
          </Text>
          <Text style={styles.text}>Tork: %{Math.round(actualTorque)}</Text>
          <Text style={styles.text}>
            Yakıt Sistemi Durumu: {fuelSystemStatus}
          </Text>
          <Text style={styles.text}>Yakıt Tüketimi: {fuelRate} L/h</Text>

          <TouchableOpacity style={styles.button} onPress={handleDisconnect}>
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
    flex: 1,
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
  },
});
