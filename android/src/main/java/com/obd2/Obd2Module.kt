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
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class Obd2Module(reactContext: ReactApplicationContext) :
  NativeObd2Spec(reactContext) {


  private val SSP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private val bluetoothManager: BluetoothManager? =
    getSystemService(reactContext, BluetoothManager::class.java)
  private val bluetoothAdapter: BluetoothAdapter? = bluetoothManager?.adapter

  // Touched from the JS thread, the polling thread and the IO executor.
  @Volatile
  private var bluetoothSocket: BluetoothSocket? = null

  @Volatile
  private var inputStream: InputStream? = null

  @Volatile
  private var outputStream: OutputStream? = null

  @Volatile
  private var isPolling = false

  // Set while disconnect() is tearing the socket down, so the polling thread
  // does not report the resulting (expected) IOException as an error.
  @Volatile
  private var isDisconnecting = false

  @Volatile
  private var pollingThread: Thread? = null

  // Every blocking Bluetooth operation runs here. TurboModule methods are
  // invoked on the JS thread, so doing socket IO inline would freeze the UI.
  private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()


  private fun sendEvent(eventName: String, params: WritableMap?) {

    reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, params)

  }

  private fun sendConnectionState(state: String, message: String? = null) {
    val stateMap = Arguments.createMap()
    stateMap.putString("state", state)
    if (message != null) stateMap.putString("message", message)
    sendEvent("obd2_connection_state_changed", stateMap)
  }

  private fun sendError(message: String) {
    val errMap = Arguments.createMap()
    errMap.putString("message", message)
    sendEvent("obd2_error", errMap)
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

    // bondedDevices and device.name both throw SecurityException when
    // BLUETOOTH_CONNECT has not been granted at runtime. Without this catch the
    // promise would never settle and the exception would surface as a crash.
    try {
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
    } catch (e: SecurityException) {
      promise?.reject(
        "BLUETOOTH_PERMISSION_DENIED",
        "BLUETOOTH_CONNECT permission is required to list paired devices: ${e.message}"
      )
    }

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
    if (macAddress.isNullOrBlank()) {
      promise?.reject("INVALID_ADDRESS", "A Bluetooth MAC address is required")
      return
    }

    sendConnectionState("connecting")

    // Run on a background thread — connect() is a blocking call and must
    // never block the React Native JS/UI thread.
    ioExecutor.execute {
      // Drop any previous session first, otherwise the old socket leaks and
      // the streams below would keep pointing at the stale connection.
      stopPollingAndWait()
      closeConnection()

      var socket: BluetoothSocket? = null
      try {
        val device: BluetoothDevice = bluetoothAdapter.getRemoteDevice(macAddress)
        val rfcomm = device.createRfcommSocketToServiceRecord(SSP_UUID)
        socket = rfcomm

        bluetoothAdapter.cancelDiscovery()

        // socket.connect() cannot be interrupted, so it runs in its own thread
        // that we can abandon on timeout. Its exceptions must be caught there:
        // an uncaught throw on a bare Thread takes the whole process down.
        // join() below establishes the happens-before edge for connectError.
        var connectError: Exception? = null
        val connectThread = Thread {
          try {
            rfcomm.connect()
          } catch (e: Exception) {
            connectError = e
          }
        }
        connectThread.start()
        connectThread.join(CONNECT_TIMEOUT_MS)

        if (connectThread.isAlive) {
          connectThread.interrupt()
          runCatching { rfcomm.close() }
          sendConnectionState("error", "Connection timed out")
          promise?.reject("CONNECTION_TIMEOUT", "Bağlantı zaman aşımına uğradı.")
          return@execute
        }

        connectError?.let { throw it }

        bluetoothSocket = rfcomm
        inputStream = rfcomm.inputStream
        outputStream = rfcomm.outputStream

        // ELM327 initialization — sendCommand already blocks until the '>' prompt,
        // so no Thread.sleep() is needed between commands.
        sendCommand("ATZ", RESET_TIMEOUT_MS) // Reset (slow: the adapter reboots)
        sendCommand("ATE0")  // Echo off
        sendCommand("ATL0")  // Linefeed off
        sendCommand("ATS0")  // Spaces off
        sendCommand("ATSP0") // Auto-detect protocol

        sendConnectionState("connected")
        promise?.resolve(true)
      } catch (e: Exception) {
        runCatching { socket?.close() }
        closeConnection()
        sendConnectionState("error", e.message)
        promise?.reject("CONNECTION_FAILED", "Bağlantı kurulamadı: ${e.message}")
      }
    }
  }

  override fun disconnect(promise: Promise?) {
    ioExecutor.execute {
      try {
        isDisconnecting = true
        stopPollingAndWait()
        closeConnection()

        sendConnectionState("disconnected")
        promise?.resolve(true)
      } catch (e: Exception) {
        promise?.reject("DISCONNECT_ERROR", "Unable to disconnect: ${e.message}")
      } finally {
        isDisconnecting = false
      }
    }
  }

  override fun getConnectionState(promise: Promise?) {
    val state = if (bluetoothSocket?.isConnected == true) "connected" else "disconnected"
    promise?.resolve(state)
  }

  override fun getSupportedData(promise: Promise?) {
    ioExecutor.execute {
      try {
        // Correct OBD2 command: service mode 01, PID 00 (supported PIDs 01–20)
        val response = sendCommand("0100")
        promise?.resolve(response)
      } catch (e: Exception) {
        promise?.reject("SUPPORTED_DATA_ERROR", "Failed to read supported PIDs: ${e.message}")
      }
    }
  }

  override fun startPolling(
    pids: ReadableArray?,
    intervalMs: Double
  ) {
    if (bluetoothSocket?.isConnected != true) {
      sendError("startPolling ignored: not connected to an OBD2 adapter")
      return
    }

    // Copy the ReadableArray on the JS thread. Reading it later from the
    // polling thread is not safe once the JS call frame has been torn down.
    val commands = ArrayList<String>()
    for (i in 0 until (pids?.size() ?: 0)) {
      pids?.getString(i)?.let { commands.add(it) }
    }
    if (commands.isEmpty()) {
      sendError("startPolling ignored: no PIDs supplied")
      return
    }

    stopPollingAndWait()

    val delay = intervalMs.toLong().coerceAtLeast(0L)

    isPolling = true
    val thread = Thread {
      while (isPolling) {
        try {
          for (command in commands) {
            if (!isPolling) break
            val response = sendCommand(command)

            if (response.isNotBlank()) {
              val eventMap = Arguments.createMap()
              eventMap.putString("pid", command)
              eventMap.putString("raw", response)
              sendEvent("obd2_data", eventMap)
            }
          }

          if (isPolling && delay > 0) Thread.sleep(delay)

        } catch (e: IOException) {
          // Fatal: socket is dead — stop polling and notify JS, unless we are
          // simply being torn down by disconnect().
          isPolling = false
          if (!isDisconnecting) {
            sendError("Polling stopped due to IO error: ${e.message}")
          }
        } catch (e: InterruptedException) {
          // Thread was interrupted by stopPolling() — exit cleanly.
          isPolling = false
          Thread.currentThread().interrupt()
        } catch (e: Exception) {
          // Non-fatal (e.g. single PID timeout) — log and continue next cycle.
          if (!isDisconnecting) {
            sendError("PID error (continuing): ${e.message}")
          }
        }
      }
    }

    pollingThread = thread
    thread.start()
  }

  override fun stopPolling() {
    isPolling = false
    pollingThread?.interrupt()
  }

  /** Stops the polling loop and waits for it to release the command lock. */
  private fun stopPollingAndWait() {
    isPolling = false
    val thread = pollingThread
    if (thread != null) {
      thread.interrupt()
      runCatching { thread.join(POLLING_JOIN_TIMEOUT_MS) }
      pollingThread = null
    }
  }

  override fun readPid(pid: String, promise: Promise?) {
    ioExecutor.execute {
      try {
        val response = sendCommand(pid)
        promise?.resolve(response)
      } catch (e: Exception) {
        promise?.reject("READ_PID_ERROR", "Unable to read PID: ${e.message}")
      }
    }
  }

  override fun readDtc(promise: Promise?) {
    ioExecutor.execute {
      try {
        val response = sendCommand(Types.DTCError.code) // Show stored DTCs
        val map = Arguments.createMap()
        map.putString("rawDtc", response)
        promise?.resolve(map)
      } catch (e: Exception) {
        promise?.reject("DTC_ERROR", e.message)
      }
    }
  }

  override fun clearDtc(promise: Promise?) {
    ioExecutor.execute {
      try {
        sendCommand(Types.CleanError.code) // Clear DTCs and Freeze Frame data
        promise?.resolve(true)
      } catch (e: Exception) {
        promise?.reject("DTC_CLEAR_ERROR", e.message)
      }
    }
  }

  private fun closeConnection() {
    runCatching { inputStream?.close() }
    runCatching { outputStream?.close() }
    runCatching { bluetoothSocket?.close() }
    inputStream = null
    outputStream = null
    bluetoothSocket = null
  }

  /**
   * Writes a command and reads until the ELM327 '>' prompt.
   *
   * BluetoothSocket streams have no read timeout, so a bare read() blocks
   * forever when the adapter stops answering. Poll available() against a
   * deadline instead and fail loudly, so callers can reject their promise.
   */
  @Synchronized
  @Throws(IOException::class, InterruptedException::class)
  private fun sendCommand(command: String, timeoutMs: Long = COMMAND_TIMEOUT_MS): String {
    val input = inputStream ?: throw IOException("Not connected to an OBD2 adapter")
    val output = outputStream ?: throw IOException("Not connected to an OBD2 adapter")

    // Drop leftovers from a previously timed-out command, otherwise every
    // subsequent response would be off by one.
    while (input.available() > 0) {
      if (input.read() == -1) break
    }

    output.write("$command\r".toByteArray())
    output.flush()

    val buffer = StringBuilder()
    val deadline = System.currentTimeMillis() + timeoutMs

    while (System.currentTimeMillis() < deadline) {
      if (input.available() <= 0) {
        Thread.sleep(READ_POLL_INTERVAL_MS)
        continue
      }

      val b = input.read()
      if (b == -1) throw IOException("Bluetooth stream closed while reading '$command'")

      val char = b.toChar()
      if (char == '>') return buffer.toString() // ELM327 prompt — response complete
      if (char != '\r' && char != '\n' && char != ' ') {
        buffer.append(char)
      }
    }

    throw IOException("Timed out after ${timeoutMs}ms waiting for a response to '$command'")
  }

  override fun addListener(eventName: String?) {

  }

  override fun removeListeners(count: Double) {

  }

  override fun invalidate() {
    stopPollingAndWait()
    closeConnection()
    ioExecutor.shutdownNow()
    super.invalidate()
  }

  companion object {
    const val NAME = NativeObd2Spec.NAME

    private const val CONNECT_TIMEOUT_MS = 10_000L
    private const val COMMAND_TIMEOUT_MS = 5_000L
    private const val RESET_TIMEOUT_MS = 10_000L
    private const val POLLING_JOIN_TIMEOUT_MS = 2_000L
    private const val READ_POLL_INTERVAL_MS = 4L
  }
}
