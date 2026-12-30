# Ektu Dekhi

See and control another computer over the internet. Free, with no account, no ads and no time limit. Works between Windows and Mac.

![The Ektu Dekhi home screen, with your ID on the left and your saved computers on the right](docs/home.png)

## Download

### [Download for Windows](https://github.com/romel91/ektu-dekhi/releases/latest/download/EktuDekhi-Windows-Setup.exe)

Windows 10 or 11

### [Download for Mac](https://github.com/romel91/ektu-dekhi/releases/latest/download/EktuDekhi-Mac-arm64.zip)

Macs with an Apple chip (M1 or newer)

Install it on **both** computers: yours, and the one you want to control.

## Install on Windows

1. Open the file you downloaded. It installs and starts by itself.
2. If Windows shows a blue "Windows protected your PC" message, click **More info**, then **Run anyway**. It appears because the app does not have a paid certificate.

## Install on Mac

1. Open the downloaded ZIP and drag **Ektu Dekhi** into **Applications**.
2. Open it. If the Mac blocks it, click **Done**, go to **System Settings > Privacy & Security**, scroll down and click **Open Anyway**.
3. To let others see and control this Mac, also in **Privacy & Security**, turn on Ektu Dekhi under **Screen Recording** and **Accessibility**. Then quit the app and open it again.

## Connect to a computer

1. On the **other** computer, open Ektu Dekhi. Its **ID** and **one-time password** are on the left.
2. On **your** computer, type that ID at the top and click **Connect**.
3. Type the password and click **Connect**. You now see the other screen and can use its mouse and keyboard.

![Typing the password of the other computer](docs/password.png)

The one-time password changes after every session.

## Connect in one click next time

1. On the other computer, open **Settings** (the icon at the top right) and save a **fixed password** of at least 10 characters.
2. Connect to it once with that fixed password, with **Save this computer** turned on.
3. From then on, click its picture on your home screen to connect.

To reach that computer after it restarts, also turn on **Start with Windows** (on a Mac, **Open at login**) in its Settings.

![The settings, with the fixed password](docs/settings.png)

## If something does not work

| Problem                                 | What to do                                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| It is slow                              | Choose **Slow internet** in the bar at the top of the session. Use a network cable or sit closer to the Wi-Fi. |
| "That PC is not online"                 | Open Ektu Dekhi on the other computer and check the ID.                                                        |
| You can see the screen but not click    | On the other computer, turn on **Allow mouse and keyboard**. On a Mac, also allow **Accessibility**.           |
| You cannot click in one Windows program | That program runs as administrator. On that computer, choose **Settings > Restart as administrator**.          |
| "Could not reach that PC"               | It may be in another session, or a strict office or mobile network may be blocking it. Try another network.    |
| Windows blocks the app completely       | Smart App Control is on, and it does not allow apps without a paid certificate.                                |

## Stay safe

Anyone with your ID and password can control your computer. Share them only with people you trust, and never with someone who calls you unexpectedly. Click **Disconnect** at any time to end a session.

In **Settings** you can also:

- open **Who connected here**, a list of every connection and every wrong password
- turn off **Share copied text**, if you copy passwords or client details

Screen, sound and files travel encrypted, directly between the two computers. A free public server (PeerJS) is used only to help them find each other.

## For developers

Plain JavaScript on Electron. The two computers talk over WebRTC.

| Folder           | What is in it                                                        |
| ---------------- | -------------------------------------------------------------------- |
| `src/main`       | The app itself: windows, settings, files, mouse and keyboard control |
| `src/renderer`   | The screens, the connection, the password check, the picture         |
| `src/preload.js` | The only bridge between the two                                      |
| `tests/unit`     | Fast tests, run on every push                                        |
| `tests/e2e`      | Two copies of the app in a real session, and a delay measurement     |

```
npm ci
npm start           # run from source
npm run lint        # code style
npm test            # unit tests
npm run test:e2e    # a real session on this computer
npm run dist        # build the Windows installer
```

To release, raise the version in `package.json`, then push a tag such as `v1.3.0`. GitHub builds, checks and publishes both downloads.
