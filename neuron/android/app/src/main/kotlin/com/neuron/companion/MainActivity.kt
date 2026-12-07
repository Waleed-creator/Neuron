package com.neuron.companion

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class MainActivity : FlutterActivity() {
    // lib/src/device_key.dart talks to this channel.
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "neuron/device").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "publicKey" -> result.success(DeviceKey.publicKey())
                    "sign" -> result.success(DeviceKey.sign(call.argument<ByteArray>("data")!!))
                    "deleteKey" -> result.success(DeviceKey.delete())
                    "name" -> result.success("${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}")
                    // The look's background for Android's own splash; Android keeps it for the
                    // app's next starts (Android 13 and later; lib/src/device_key.dart).
                    "splashTheme" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            splashScreen.setSplashScreenTheme(if (call.arguments == "laal") R.style.LaunchThemeLaal else R.style.LaunchTheme)
                        }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("device_key", e.message, null)
            }
        }
    }
}

// This phone's P-256 key for NEURON, made inside the Android Keystore: the private half
// never leaves the phone's secure hardware. The Hub gets the public half when the phone pairs
// and checks the phone's signatures with it (core/src/devices.ts).
object DeviceKey {
    private const val ALIAS = "neuron-device-key"

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    // The public key as SubjectPublicKeyInfo (DER), base64; made the first time.
    fun publicKey(): String {
        val store = keyStore()
        if (!store.containsAlias(ALIAS)) make()
        return Base64.encodeToString(store.getCertificate(ALIAS).publicKey.encoded, Base64.NO_WRAP)
    }

    // StrongBox (a separate security chip) where the phone has one, otherwise the TEE.
    private fun make() {
        fun spec(strongBox: Boolean) = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(strongBox) }
            .build()
        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
        try {
            generator.initialize(spec(strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P))
            generator.generateKeyPair()
        } catch (e: StrongBoxUnavailableException) {
            generator.initialize(spec(strongBox = false))
            generator.generateKeyPair()
        }
    }

    // SHA256withECDSA, DER-encoded, base64.
    fun sign(data: ByteArray): String {
        val key = keyStore().getKey(ALIAS, null) as PrivateKey
        val signature = Signature.getInstance("SHA256withECDSA").apply {
            initSign(key)
            update(data)
        }
        return Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }

    fun delete(): Nothing? {
        keyStore().deleteEntry(ALIAS)
        return null
    }
}
