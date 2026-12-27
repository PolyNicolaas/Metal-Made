An early version. It has only been tried with a pretend mill. It reads the mill's state and can send it a file, and it never starts a cut.

| Computer | File |
| --- | --- |
| Mac with an Apple chip (M1 or later) | the `.dmg` with `arm64` in its name |
| Mac with an Intel chip | the `.dmg` with `x64` in its name |
| Windows | the `.exe` |

The app isn't signed with a paid certificate, so your computer warns you the first time.

- **Mac:** drag the app to Applications and open it once. When the Mac refuses, go to System Settings, Privacy & Security, scroll down and choose Open Anyway. Allow the local network when asked, because that is how the USB cable to the mill works.
- **Windows:** choose More info, then Run anyway.
