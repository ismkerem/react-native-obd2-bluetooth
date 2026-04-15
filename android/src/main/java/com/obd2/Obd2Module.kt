package com.obd2

import com.facebook.react.bridge.ReactApplicationContext

class Obd2Module(reactContext: ReactApplicationContext) :
  NativeObd2Spec(reactContext) {

  override fun multiply(a: Double, b: Double): Double {
    return a * b
  }

  companion object {
    const val NAME = NativeObd2Spec.NAME
  }
}
