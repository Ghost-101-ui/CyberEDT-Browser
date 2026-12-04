# CyberEDT Browser

CyberEDT Browser is a privacy-focused Electron desktop browser with a Windows
installer, bundled Tor routing for Ghost mode, tracker blocking, and an
Android-native companion app.

## Desktop

```powershell
npm install
npm run build:win
```

The Windows application ships with the Tor executable located at
`bin/tor/tor.exe`. macOS Tor runtime packaging requirements are documented in
[`bin/tor/README.md`](bin/tor/README.md).

## Android

The Android project is in [`android`](android). It uses the Guardian Project
`tor-android` package to bundle architecture-specific Tor libraries and is
configured for Android API 24 and above.

```powershell
cd android
./gradlew :app:assembleDebug
```

The debug APK is generated at
`android/app/build/outputs/apk/debug/app-debug.apk`.

## Privacy note

Ghost mode is designed to route its isolated browser traffic through the
bundled Tor runtime. It is not a guarantee of anonymity; users should follow
Tor Project guidance and avoid mixing identifying accounts with anonymous use.
