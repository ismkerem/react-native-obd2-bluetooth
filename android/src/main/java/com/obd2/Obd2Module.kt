package com.obd2

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import androidx.core.content.ContextCompat.getSystemService
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

class Obd2Module(reactContext: ReactApplicationContext) :
  NativeObd2Spec(reactContext) {

  private val sppUuid = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private val bluetoothManager: BluetoothManager? =
    getSystemService(reactContext, BluetoothManager::class.java)
  private val bluetoothAdapter: BluetoothAdapter? = bluetoothManager?.adapter

  // Serializes command request/response cycles on the Bluetooth streams.
  // closeConnection() intentionally does NOT acquire this lock so tearing down
  // a stalled socket can unblock an in-flight read/write without deadlocking.
  private val commandLock = Any()

  // Touched from the JS thread, the polling thread, and the IO executor.
  @Volatile
  private var bluetoothSocket: BluetoothSocket? = null

  @Volatile
  private var inputStream: InputStream? = null

  @Volatile
  private var outputStream: OutputStream? = null

  @Volatile
  private var connectionState: String = "disconnected"

  @Volatile
  private var isPolling = false

  // Set while disconnect()/connect()/invalidate() is tearing the socket down,
  // so the polling thread does not report the expected IOException as an error.
  @Volatile
  private var isDisconnecting = false

  @Volatile
  private var pollingThread: Thread? = null

  // Monotonically incremented on every startPolling/stopPolling/disconnect so
  // stale queued startPolling tasks on ioExecutor are cancelled cleanly.
  private val pollingGeneration = AtomicLong(0L)

  // Every blocking Bluetooth operation runs here. TurboModule methods are
  // invoked on the JS thread, so doing socket IO inline would freeze the UI.
  private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()

  private fun runOnIo(promise: Promise? = null, block: () -> Unit) {
    if (ioExecutor.isShutdown) {
      promise?.reject("MODULE_INVALIDATED", "OBD2 module has been invalidated")
      return
    }
    try {
      ioExecutor.execute(block)
    } catch (e: RejectedExecutionException) {
      promise?.reject("MODULE_INVALIDATED", "OBD2 module has been invalidated: ${e.message}")
    }
  }

  private fun sendEvent(eventName: String, params: WritableMap?) {
    if (!reactApplicationContext.hasActiveReactInstance()) return
    runCatching {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(eventName, params)
    }
  }

  private fun sendConnectionState(state: String, message: String? = null) {
    connectionState = state
    val stateMap = Arguments.createMap()
    stateMap.putString("state", state)
    if (message != null) stateMap.putString("message", message)
    sendEvent("obd2_connection_state_changed", stateMap)
  }

  private fun sendError(
    message: String,
    code: String = "UNKNOWN_ERROR",
    details: String? = null
  ) {
    val errMap = Arguments.createMap()
    errMap.putString("code", code)
    errMap.putString("message", message)
    if (details != null) {
      errMap.putString("details", details)
    } else {
      errMap.putNull("details")
    }
    errMap.putDouble("timestamp", System.currentTimeMillis().toDouble())
    sendEvent("obd2_error", errMap)
  }

  private fun handleUnexpectedDisconnect(e: IOException) {
    closeConnection()
    val wasConnected = connectionState == "connected"
    sendError(
      message = "Polling stopped due to IO error: ${e.message}",
      code = "CONNECTION_LOST",
      details = e.message
    )
    if (wasConnected) {
      sendConnectionState("disconnected", e.message)
    } else {
      connectionState = "disconnected"
    }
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
      val pairedDevices: Set<BluetoothDevice>? = bluetoothAdapter.bondedDevices
      val deviceList = Arguments.createArray()

      pairedDevices?.forEach { device ->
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
    } catch (e: Exception) {
      promise?.reject("PAIRED_DEVICES_ERROR", "Failed to list paired devices: ${e.message}")
    }
  }

  @SuppressLint("MissingPermission")
  override fun connect(macAddress: String?, promise: Promise?) {
    val adapter = bluetoothAdapter
    if (adapter == null) {
      promise?.reject("BLUETOOTH_UNAVAILABLE", "The device does not have Bluetooth functionality.")
      return
    }
    if (!adapter.isEnabled) {
      promise?.reject("BLUETOOTH_NOT_ENABLED", "Bluetooth is not enabled")
      return
    }
    val normalizedAddress = macAddress?.trim()?.uppercase(Locale.US)
    if (normalizedAddress.isNullOrEmpty() || !BluetoothAdapter.checkBluetoothAddress(normalizedAddress)) {
      promise?.reject("INVALID_ADDRESS", "A valid Bluetooth MAC address is required")
      return
    }

    // Run on a background thread — connect() is a blocking call and must
    // never block the React Native JS/UI thread.
    runOnIo(promise) {
      sendConnectionState("connecting")

      // Drop any previous session first, otherwise the old socket leaks and
      // the streams below would keep pointing at the stale connection.
      isDisconnecting = true
      try {
        stopPollingAndWait()
        closeConnection()
      } finally {
        isDisconnecting = false
      }

      var socket: BluetoothSocket? = null
      try {
        val device: BluetoothDevice = adapter.getRemoteDevice(normalizedAddress)
        val rfcomm = device.createRfcommSocketToServiceRecord(sppUuid)
        socket = rfcomm

        // Best-effort optimization: discovery slows down RFCOMM connect, but
        // do not abort the connection if BLUETOOTH_SCAN was not granted.
        runCatching { adapter.cancelDiscovery() }

        // socket.connect() cannot be interrupted, so it runs in its own thread
        // that we can abandon on timeout. Its exceptions must be caught there:
        // an uncaught throw on a bare Thread takes the whole process down.
        val connectError = AtomicReference<Throwable?>(null)
        val connectThread = Thread({
          try {
            rfcomm.connect()
          } catch (t: Throwable) {
            connectError.set(t)
          }
        }, "obd2-connect")
        connectThread.start()

        try {
          connectThread.join(CONNECT_TIMEOUT_MS)
        } catch (e: InterruptedException) {
          connectThread.interrupt()
          runCatching { rfcomm.close() }
          Thread.currentThread().interrupt()
          sendConnectionState("disconnected", "Connection interrupted")
          promise?.reject("CONNECTION_CANCELLED", "Connection was interrupted")
          return@runOnIo
        }

        if (connectThread.isAlive) {
          connectThread.interrupt()
          runCatching { rfcomm.close() }
          sendConnectionState("error", "Connection timed out")
          promise?.reject("CONNECTION_TIMEOUT", "Connection timed out")
          return@runOnIo
        }

        connectError.get()?.let { err ->
          if (err is Exception) throw err else throw IOException(err.message ?: "Connection failed", err)
        }

        bluetoothSocket = rfcomm
        inputStream = rfcomm.inputStream
        outputStream = rfcomm.outputStream

        // ELM327 initialization — sendCommand already blocks until the '>' prompt,
        // so no Thread.sleep() is needed between commands.
        sendCommand("ATZ", RESET_TIMEOUT_MS) // Reset (slow: the adapter reboots)
        sendCommand("ATE0") // Echo off
        sendCommand("ATL0") // Linefeed off
        sendCommand("ATS0") // Spaces off
        sendCommand("ATSP0") // Auto-detect protocol

        sendConnectionState("connected")
        promise?.resolve(true)
      } catch (e: SecurityException) {
        runCatching { socket?.close() }
        closeConnection()
        sendConnectionState("error", e.message)
        promise?.reject(
          "BLUETOOTH_PERMISSION_DENIED",
          "BLUETOOTH_CONNECT permission is required to connect: ${e.message}"
        )
      } catch (e: Exception) {
        runCatching { socket?.close() }
        closeConnection()
        sendConnectionState("error", e.message)
        promise?.reject("CONNECTION_FAILED", "Connection failed: ${e.message}")
      }
    }
  }

  override fun disconnect(promise: Promise?) {
    // Cancel any queued startPolling immediately on the calling thread.
    pollingGeneration.incrementAndGet()
    isPolling = false
    pollingThread?.interrupt()

    runOnIo(promise) {
      isDisconnecting = true
      try {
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
    val state = if (connectionState == "connected" && bluetoothSocket?.isConnected != true) {
      "disconnected"
    } else {
      connectionState
    }
    promise?.resolve(state)
  }

  override fun getSupportedData(promise: Promise?) {
    runOnIo(promise) {
      try {
        // OBD2 service mode 01, PID 00 (supported PIDs 01–20)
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
    if (connectionState != "connected" || bluetoothSocket?.isConnected != true) {
      sendError(
        message = "startPolling ignored: not connected to an OBD2 adapter",
        code = "CONNECTION_LOST"
      )
      return
    }

    // Copy the ReadableArray on the JS thread. Reading it later from the
    // polling thread is not safe once the JS call frame has been torn down.
    val commands = ArrayList<String>()
    for (i in 0 until (pids?.size() ?: 0)) {
      pids?.getString(i)?.trim()?.takeIf { it.isNotEmpty() }?.let { commands.add(it) }
    }
    if (commands.isEmpty()) {
      sendError(
        message = "startPolling ignored: no PIDs supplied",
        code = "INVALID_RESPONSE"
      )
      return
    }

    val delay = if (intervalMs.isNaN() || intervalMs.isInfinite()) {
      DEFAULT_POLLING_INTERVAL_MS
    } else {
      intervalMs.toLong().coerceAtLeast(0L)
    }

    val generation = pollingGeneration.incrementAndGet()

    // Stop any previous polling thread and launch the new one off the JS thread
    // so joining the old thread never freezes React Native UI/JS execution.
    runOnIo {
      if (pollingGeneration.get() != generation) return@runOnIo
      if (connectionState != "connected" || bluetoothSocket?.isConnected != true) return@runOnIo

      stopCurrentPollingThread()

      if (pollingGeneration.get() != generation) return@runOnIo
      if (connectionState != "connected" || bluetoothSocket?.isConnected != true) return@runOnIo

      isPolling = true
      val thread = Thread({
        while (isPolling && pollingGeneration.get() == generation) {
          try {
            for (command in commands) {
              if (!isPolling || pollingGeneration.get() != generation) break
              try {
                val response = sendCommand(command)

                if (response.isNotBlank()) {
                  val eventMap = Arguments.createMap()
                  eventMap.putString("pid", command)
                  eventMap.putString("raw", response)
                  sendEvent("obd2_data", eventMap)
                }
              } catch (e: TimeoutException) {
                // Non-fatal: single PID timed out — notify JS and move on to the next PID.
                if (!isDisconnecting && isPolling) {
                  sendError(
                    message = "PID '$command' timed out (continuing): ${e.message}",
                    code = "COMMAND_TIMEOUT",
                    details = e.message
                  )
                }
              }
            }

            if (isPolling && pollingGeneration.get() == generation && delay > 0) {
              Thread.sleep(delay)
            }
          } catch (e: IOException) {
            // Fatal: socket is dead — stop polling, clean up, and notify JS,
            // unless we are simply being torn down by disconnect().
            isPolling = false
            if (!isDisconnecting) {
              handleUnexpectedDisconnect(e)
            }
          } catch (e: IllegalStateException) {
            isPolling = false
            if (!isDisconnecting) {
              sendError(
                message = e.message ?: "Not connected to an OBD2 adapter",
                code = "CONNECTION_LOST",
                details = e.message
              )
            }
          } catch (e: InterruptedException) {
            // Thread was interrupted by stopPolling() — exit cleanly.
            isPolling = false
            Thread.currentThread().interrupt()
          } catch (e: Exception) {
            // Non-fatal error — report and continue next cycle.
            if (!isDisconnecting && isPolling) {
              sendError(
                message = "PID error (continuing): ${e.message}",
                code = "UNKNOWN_ERROR",
                details = e.message
              )
            }
          }
        }
      }, "obd2-polling")

      pollingThread = thread
      thread.start()
    }
  }

  override fun stopPolling() {
    pollingGeneration.incrementAndGet()
    isPolling = false
    pollingThread?.interrupt()
  }

  /** Cancels any pending or active polling loop and waits for the thread to exit. */
  private fun stopPollingAndWait() {
    pollingGeneration.incrementAndGet()
    stopCurrentPollingThread()
  }

  private fun stopCurrentPollingThread() {
    isPolling = false
    val thread = pollingThread
    if (thread != null) {
      thread.interrupt()
      runCatching { thread.join(POLLING_JOIN_TIMEOUT_MS) }
      if (pollingThread === thread) {
        pollingThread = null
      }
    }
  }

  override fun readPid(pid: String?, promise: Promise?) {
    if (pid.isNullOrBlank()) {
      promise?.reject("INVALID_PID", "A PID command is required")
      return
    }
    runOnIo(promise) {
      try {
        val response = sendCommand(pid)
        promise?.resolve(response)
      } catch (e: Exception) {
        promise?.reject("READ_PID_ERROR", "Unable to read PID: ${e.message}")
      }
    }
  }

  override fun readDtc(promise: Promise?) {
    runOnIo(promise) {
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
    runOnIo(promise) {
      try {
        val response = sendCommand(Types.CleanError.code) // Clear DTCs and Freeze Frame data
        promise?.resolve(isClearDtcSuccess(response))
      } catch (e: Exception) {
        promise?.reject("DTC_CLEAR_ERROR", e.message)
      }
    }
  }

  private fun isClearDtcSuccess(response: String): Boolean {
    return response.lineSequence()
      .map { it.trim().uppercase(Locale.US) }
      .any { line ->
        val hexLine = line.replace(ISO_TP_PREFIX_REGEX, "")
        hexLine.startsWith("44") &&
          hexLine.length % 2 == 0 &&
          hexLine.all { it in '0'..'9' || it in 'A'..'F' }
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
   * monotonic deadline instead and throw TimeoutException on expiry so callers
   * can distinguish transient timeouts from fatal socket IO failures.
   */
  @Throws(
    IOException::class,
    InterruptedException::class,
    TimeoutException::class,
    IllegalStateException::class
  )
  private fun sendCommand(command: String, timeoutMs: Long = COMMAND_TIMEOUT_MS): String =
    synchronized(commandLock) {
      if (Thread.currentThread().isInterrupted) {
        throw InterruptedException("Command '$command' cancelled before sending")
      }

      val sanitized = command.replace("\r", "").replace("\n", "").trim()
      if (sanitized.isEmpty()) {
        throw IllegalArgumentException("OBD2 command must not be empty")
      }

      val input = inputStream ?: throw IllegalStateException("Not connected to an OBD2 adapter")
      val output = outputStream ?: throw IllegalStateException("Not connected to an OBD2 adapter")

      // Drop leftovers from a previously timed-out command, otherwise every
      // subsequent response would be off by one.
      val drainBuffer = ByteArray(256)
      while (input.available() > 0) {
        val toRead = minOf(input.available(), drainBuffer.size)
        if (input.read(drainBuffer, 0, toRead) <= 0) break
      }

      output.write("$sanitized\r".toByteArray(Charsets.US_ASCII))
      output.flush()

      val buffer = StringBuilder()
      val deadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)

      while (System.nanoTime() < deadlineNanos) {
        if (input.available() <= 0) {
          Thread.sleep(READ_POLL_INTERVAL_MS)
          continue
        }

        val b = input.read()
        if (b == -1) throw IOException("Bluetooth stream closed while reading '$sanitized'")

        val char = b.toChar()
        if (char == '>') return buffer.toString().trim() // ELM327 prompt — response complete
        if (char == '\r' || char == '\n') {
          // Preserve line breaks between multi-frame / multi-ECU lines while
          // keeping single-line responses compact and identical to before.
          if (buffer.isNotEmpty() && buffer[buffer.length - 1] != '\n') {
            buffer.append('\n')
          }
        } else if (char != ' ' && b in 0x21..0x7E) {
          buffer.append(char)
        }
      }

      throw TimeoutException("Timed out after ${timeoutMs}ms waiting for a response to '$sanitized'")
    }

  override fun addListener(eventName: String?) {
    // Required for React Native NativeEventEmitter compatibility.
  }

  override fun removeListeners(count: Double) {
    // Required for React Native NativeEventEmitter compatibility.
  }

  override fun invalidate() {
    isDisconnecting = true
    try {
      stopPollingAndWait()
      closeConnection()
      connectionState = "disconnected"
    } finally {
      isDisconnecting = false
    }
    ioExecutor.shutdownNow()
    super.invalidate()
  }

  companion object {
    const val NAME = NativeObd2Spec.NAME

    private val ISO_TP_PREFIX_REGEX = Regex("^[0-9A-F]:")
    private const val CONNECT_TIMEOUT_MS = 10_000L
    private const val COMMAND_TIMEOUT_MS = 5_000L
    private const val RESET_TIMEOUT_MS = 10_000L
    private const val POLLING_JOIN_TIMEOUT_MS = 2_000L
    private const val DEFAULT_POLLING_INTERVAL_MS = 250L
    private const val READ_POLL_INTERVAL_MS = 4L
  }
}
