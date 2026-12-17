# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# Keep Capacitor plugin & Node.js runtime bridge classes (called via JNI from native-lib.cpp)
-keep class com.yeswanth.jewelleryworks.** { *; }
-keep class io.capawesome.capacitorjs.plugins.nodejs.** { *; }
-keepclassmembers class io.capawesome.capacitorjs.plugins.nodejs.** { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}

# Optional JVM/desktop APIs referenced by mongodb-driver-sync / slf4j not present on Android
-dontwarn javax.naming.**
-dontwarn javax.management.**
-dontwarn javax.security.sasl.**
-dontwarn javax.security.auth.**
-dontwarn javax.annotation.**
-dontwarn org.ietf.jgss.**
-dontwarn org.slf4j.**
-dontwarn com.github.luben.zstd.**
-dontwarn org.xerial.snappy.**
-dontwarn com.sun.jna.**
-dontwarn org.apache.commons.logging.**
-dontwarn java.lang.management.**
-dontwarn com.amazonaws.auth.**
-dontwarn software.amazon.awssdk.**
-dontwarn com.mongodb.crypt.capi.**
-dontwarn io.netty.**
-dontwarn jnr.unixsocket.**
-dontwarn org.bson.codecs.kotlin.**
-dontwarn org.bson.codecs.kotlinx.**
