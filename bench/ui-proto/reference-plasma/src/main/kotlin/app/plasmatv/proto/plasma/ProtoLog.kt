package app.plasmatv.proto.plasma

import android.util.Log

/**
 * Маркеры измерения: точные строки через Log.i("UIPROTO", …).
 * FOCUS логируется на первом кадре после приземления фокуса (onFocusChanged + withFrameNanos).
 */
object ProtoLog {
    const val TAG = "UIPROTO"

    fun readyHome() = Log.i(TAG, "READY home")
    fun focus(itemId: String) = Log.i(TAG, "FOCUS $itemId")
    fun debug(message: String) = Log.i(TAG, "DEBUG $message")
}