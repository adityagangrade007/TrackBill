# TrackBill Android app (Capacitor)

The app is a native Android shell that loads https://trackbill.onrender.com/app (see capacitor.config.json),
so website updates reach the app without a new APK.

## One-time toolchain (Ubuntu, no root needed)
Run these in a terminal. They download ~1 GB into ~/tb-android.

    mkdir -p ~/tb-android && cd ~/tb-android
    curl -L -o jdk.tgz https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse
    mkdir jdk && tar xzf jdk.tgz -C jdk --strip-components=1
    curl -L -o cmd.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
    unzip -q cmd.zip -d t && mkdir -p sdk/cmdline-tools && mv t/cmdline-tools sdk/cmdline-tools/latest
    export JAVA_HOME=~/tb-android/jdk ANDROID_HOME=~/tb-android/sdk PATH=$JAVA_HOME/bin:$PATH
    yes | sdk/cmdline-tools/latest/bin/sdkmanager --licenses
    sdk/cmdline-tools/latest/bin/sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"

## Signing key (keep it safe and backed up; never commit it)
    keytool -genkeypair -v -keystore ~/tb-android/trackbill.jks -alias trackbill -keyalg RSA -keysize 2048 -validity 10000

## Build
    cd mobile && npx cap sync android
    cd android && ./gradlew assembleDebug      # quick test APK: app/build/outputs/apk/debug/app-debug.apk
