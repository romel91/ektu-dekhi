# Ektu Dekhi

Free remote desktop for Windows and Mac. See and control another computer with an ID and a password. No account, no ads, no time limit.

## Download

| Computer | Link |
|---|---|
| Windows 10 / 11 | [**Download for Windows**](https://github.com/romel91/ektu-dekhi/releases/latest/download/EktuDekhi-Windows-Setup.exe) |
| Mac with Apple chip (M1 or newer) | [**Download for Mac**](https://github.com/romel91/ektu-dekhi/releases/latest/download/EktuDekhi-Mac-arm64.zip) |

**Windows:** open the file and it installs by itself. The app is not code-signed, so if Windows shows a blue warning, choose **More info**, then **Run anyway**. PCs with Smart App Control turned on may block it.

**Mac:** unzip, move Ektu Dekhi to Applications and open it. If macOS blocks it, go to System Settings > Privacy & Security and choose **Open Anyway**. To let others see and control the Mac, allow Ektu Dekhi under Screen Recording and Accessibility, then reopen it. The Mac version is new and less tested.

## Use

1. Open Ektu Dekhi on both computers.
2. On one, type the ID and password shown on the other.

Only give your ID and password to people you trust. They can control your computer until you disconnect.

## Good to know

- Screen, sound and files go directly between the two computers, encrypted. The free PeerJS server is only used to find the other computer.
- There is no relay server, so two very strict networks may not connect.

## Build

```
npm ci
npm test
npm run dist
```

The Mac version is built on Linux or WSL with `bash build/mac.sh --arm64`.
