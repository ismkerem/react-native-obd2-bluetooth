package com.obd2

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import androidx.annotation.RequiresPermission
import androidx.core.content.ContextCompat.getSystemService
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID

class Obd2Module(reactContext: ReactApplicationContext) :
  NativeObd2Spec(reactContext) {


  private val SSP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private val bluetoothManager: BluetoothManager? =
    getSystemService(reactContext, BluetoothManager::class.java)
  private val bluetoothAdapter: BluetoothAdapter? = bluetoothManager?.adapter

  private var bluetoothSocket: BluetoothSocket? = null
  private var inputStream: InputStream? = null
  private var outputStream: OutputStream? = null

  private var isPolling = false
  private var pollingThread: Thread? = null


  private fun sendEvent(eventName: String, params: WritableMap?) {

    reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, params)

  }

  @SuppressLint("MissingPermission")
  override fun getPairedDevices(promise: Promise?) {
    if (bluetoothAdapter == null) {
      promise?.reject("BLUETOOTH_UNAVAILABLE", "Bluetooth is not available on this device")
      return
    } else if (!bluetoothAdapter.isEnabled) {
      promise?.reject("BLUETOOTH_NOT_ENABLED", "Bluetooth is not enabled on this device")
      return
    }

    val pairedDevice: Set<BluetoothDevice>? = bluetoothAdapter.bondedDevices
    val deviceList = Arguments.createArray()

    pairedDevice?.forEach { device ->

      val map = Arguments.createMap()
      map.putString("name", device.name ?: "Unknown Device")
      map.putString("address", device.address)
      map.putBoolean("bonded", true)
      deviceList.pushMap(map)
    }
    promise?.resolve(deviceList)

  }

  @RequiresPermission(Manifest.permission.BLUETOOTH_SCAN)
  override fun connect(macAddress: String?, promise: Promise?) {
    if (bluetoothAdapter == null) {
      promise?.reject("BLUETOOTH_UNAVAILABLE", "The device does not have Bluetooth functionality.")
      return
    }
    if (!bluetoothAdapter.isEnabled) {
      promise?.reject("BLUETOOTH_NOT_ENABLED", "Bluetooth is not enabled")
      return
    }

    // Run on a background thread — connect() is a blocking call and must
    // never block the React Native JS/UI thread.
    Thread {
      try {
        val device: BluetoothDevice = bluetoothAdapter.getRemoteDevice(macAddress)
        val socket = device.createRfcommSocketToServiceRecord(SSP_UUID)
        bluetoothSocket = socket

        bluetoothAdapter.cancelDiscovery()

        val connectThread = Thread { socket.connect() }
        connectThread.start()
        connectThread.join(10_000L)

        if (connectThread.isAlive) {
          connectThread.interrupt()
          socket.close()
          bluetoothSocket = null
          promise?.reject("CONNECTION_TIMEOUT", "Bağlantı zaman aşımına uğradı.")
          return@Thread
        }

        inputStream = socket.inputStream
        outputStream = socket.outputStream

        // ELM327 initialization — sendCommand already blocks until the '>' prompt,
        // so no Thread.sleep() is needed between commands.
        sendCommand("ATZ")   // Reset
        sendCommand("ATE0")  // Echo off
        sendCommand("ATL0")  // Linefeed off
        sendCommand("ATSP0") // Auto-detect protocol

        val stateMap = Arguments.createMap()
        stateMap.putString("state", "connected")
        sendEvent("obd2_connection_state_changed", stateMap)
        promise?.resolve(true)
      } catch (e: Exception) {
        promise?.reject("CONNECTION_FAILED", "Bağlantı kurulamadı: ${e.message}")
      }
    }.start()
  }

  override fun disconnect(promise: Promise?) {
    stopPolling()
    try {
      inputStream?.close()
      outputStream?.close()
      bluetoothSocket?.close()
      // Null out streams so sendCommand returns early if called after disconnect
      inputStream = null
      outputStream = null
      bluetoothSocket = null

      val stateMap = Arguments.createMap()
      stateMap.putString("state", "disconnected")
      sendEvent("obd2_connection_state_changed", stateMap)
      promise?.resolve(true)
    } catch (e: Exception) {
      promise?.reject("DISCONNECT_ERROR", "Unable to disconnect: ${e.message}")
    }
  }

  override fun getConnectionState(promise: Promise?) {
    val state = if (bluetoothSocket?.isConnected == true) "connected" else "disconnected"
    promise?.resolve(state)
  }

  override fun getSupportedData(promise: Promise?) {
    try {
      // Correct OBD2 command: service mode 01, PID 00 (supported PIDs 01–20)
      val response = sendCommand("0100")
      promise?.resolve(response)
    } catch (e: Exception) {
      promise?.reject("SUPPORTED_DATA_ERROR", "Failed to read supported PIDs: ${e.message}")
    }
  }

  override fun startPolling(
    pids: ReadableArray?,
    intervalMs: Double
  ) {
    if (bluetoothSocket?.isConnected != true) return

    stopPolling()

    isPolling = true
    pollingThread = Thread {
      while (isPolling) {
        try {
          for (i in 0 until (pids?.size() ?: 0)) {
            if (!isPolling) break
            val pid = pids?.getString(i) ?: continue
            val response = sendCommand(pid)

            if (response.isNotBlank()) {
              val eventMap = Arguments.createMap()
              eventMap.putString("pid", pid)
              eventMap.putString("raw", response)
              sendEvent("obd2_data", eventMap)
            }
          }

          Thread.sleep(intervalMs.toLong())

        } catch (e: IOException) {
          // Fatal: socket is dead — stop polling and notify JS.
          isPolling = false
          val errMap = Arguments.createMap()
          errMap.putString("message", "Polling stopped due to IO error: ${e.message}")
          sendEvent("obd2_error", errMap)
        } catch (e: InterruptedException) {
          // Thread was interrupted by stopPolling() — exit cleanly.
          isPolling = false
        } catch (e: Exception) {
          // Non-fatal (e.g. single PID timeout) — log and continue next cycle.
          val errMap = Arguments.createMap()
          errMap.putString("message", "PID error (continuing): ${e.message}")
          sendEvent("obd2_error", errMap)
        }
      }
    }

    pollingThread?.start()
  }

  override fun stopPolling() {
    isPolling = false
    pollingThread?.interrupt()
  }

  override fun readPid(pid: String, promise: Promise?) {
    try {
      val response = sendCommand(pid)
      promise?.resolve(response)
    } catch (e: Exception) {
      promise?.reject("READ_PID_ERROR", "Unable to read PID: ${e.message}")
    }
  }

  override fun readDtc(promise: Promise?) {
    try {
      val response = sendCommand(Types.DTCError.code) // Show stored DTCs
      val map = Arguments.createMap()
      map.putString("rawDtc", response)
      promise?.resolve(map)
    } catch (e: Exception) {
      promise?.reject("DTC_ERROR", e.message)
    }
  }

  override fun clearDtc(promise: Promise?) {
    try {
      sendCommand(Types.CleanError.code) // Clear DTCs and Freeze Frame data
      promise?.resolve(true)
    } catch (e: Exception) {
      promise?.reject("DTC_CLEAR_ERROR", e.message)
    }
  }



  @Synchronized
  private fun sendCommand(command: String): String {
    if (outputStream == null || inputStream == null) return ""

    val fullCommand = "$command\r"
    outputStream?.write(fullCommand.toByteArray())
    outputStream?.flush()
    val buffer = StringBuilder()
    var b: Int
    while (true) {
      b = inputStream!!.read()
      if (b == -1) break
      val char = b.toChar()
      if (char == '>') break // ELM327 prompt — response complete
      if (char != '\r' && char != '\n' && char != ' ') {
        buffer.append(char)
      }
    }
    return buffer.toString()

  }

  override fun addListener(eventName: String?) {

  }

  override fun removeListeners(count: Double) {

  }

  companion object {
    const val NAME = NativeObd2Spec.NAME
  }
}
