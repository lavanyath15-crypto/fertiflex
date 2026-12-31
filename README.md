# Fertiflex app

The website part of Fertiflex. It reads each plot, works out how much water and fertilizer it needs, and asks the farmer to approve. The ESP32 then does the work. A simulated ESP32 is included, so everything can be tried without hardware.

> The crop numbers that come with the app are demonstration values, not farming advice. Read "Before using real fertilizer" below.

## Start it

You need Node 24 or newer and MongoDB running as a Windows service.

The first time only:

```powershell
npm install
npm run setup
npm run build
```

`npm run setup` creates `.env`. Your sign-in password is on its `FARMER_PASSWORD` line. Keep this file private.

Every time:

```powershell
npm start
```

Open http://localhost:4000 and sign in. Then fill in the **Plots** screen: the farm location, the tank volume, and the area and planting date of each plot.

**On a phone:** use the "same Wi-Fi" address that `npm start` prints. If the phone cannot connect, allow Node.js through Windows Firewall on private networks.

## The simulated ESP32

In a second terminal, while the app is running:

```powershell
npm run device
```

It runs 20 times faster than real time. Options go after `--`, for example `npm run device -- --speed 5 --fault no-flow`.

| Option | Meaning |
|---|---|
| `--speed 20` | How much faster than real time |
| `--fault no-flow` | Cause a fault: `no-water`, `dose-pump`, `no-flow` or `e-stop` |
| `--poll 5` | Seconds between checks for a new job |
| `--url http://...` | A server on another computer |

While it runs you can type `clear` (fix a fault), `wifi off`, `wifi on`, `power` (a power cut), `fault no-flow`, `soil A 30` or `temp A 12`.

Each start begins with 28% moisture in plot A and 52% in plot B.

## How it decides

- **Every morning at 6:00** each plot is checked. If the laptop was asleep, this happens when it wakes up, but only before 18:00. After that the next check is the following morning. "Check now" does the same at any time.
- **Only correct jobs run:** a job is checked again when you approve it and when the machine collects it. If conditions changed, it is withdrawn and you may get a new one to approve.
- **Water:** `(ET0 x Kc - rain) / efficiency x area`, minus what was already delivered today. No water if the soil is wet enough.
- **Fertilizer** is only added to a watering job, and only when it is due.
- **No suggestion** is made if a reading is over 30 minutes old, or the weather is unknown.
- **Lost contact:** a job is sent to the machine once. If contact is lost, the app asks you to look at the plot and never sends the job again.

## Before using real fertilizer

1. Get crop numbers from a trusted local source, such as your agricultural university or Krishi Vigyan Kendra.
2. Enter them under Plots > Crop numbers and fill in the source. The "Demo values" label then disappears.
3. Check the numbers under Plots > Rules in the same way.
4. Calibrate both pumps and enter the stock strengths.
5. Run the whole cycle with plain water first.

## For the real ESP32

It uses three addresses and sends its key in the `X-Device-Key` header. The key is `DEVICE_KEY` in `.env`.

| Request | Body or reply |
|---|---|
| `POST /api/device/readings`, every 5 minutes | `{"state":"IDLE","fault":null,"plots":[{"plot":"A","moistureRaw":2496,"soilTempC":24.1}]}` |
| `GET /api/device/jobs/next`, every minute while idle | `{"job":null}` or `{"job":{"id":"...","plot":"A","litres":13.3,"mlA":43.2,"mlB":9.6,"expiresInSeconds":1740}}` |
| `POST /api/device/jobs/:id/report`, on each new step and every 10 seconds | `{"step":"DELIVER","litres":7.4,"mlA":43.2,"mlB":9.6,"result":null,"fault":null}` |

Send the raw sensor number, not a percentage.

`state` in the readings must be `IDLE`, `FAULT` or the current step, spelled exactly like this. Anything else is refused:

`CHECK`, `FILL`, `DOSE`, `STIR`, `DOSE CHECK`, `DELIVER`, `METER`, `FLUSH`, `COMPLETE`

Use the same names for `step` in the reports. While the state is `FAULT`, no job is suggested or handed out.

The last report has `"result":"done"`, or `"result":"fault"` with the reason in `"fault"`. After 5 minutes without a report, the job counts as lost.

The firmware must follow these rules. `simulator/src/FakeDevice.js` shows each one:

1. Save the last job ID in flash and refuse to run it twice.
2. After a power cut during a job, report a fault. Do not resume.
3. Keep sending the final report until the server answers, and only then ask for a new job.
4. Apply its own maximum litres, ml and run times, whatever the job says.
5. Turn millilitres into pump time with its own ml per second for each pump. The job does not include it, so after each calibration enter the new number in both the firmware and the app.

Fill the mixing tank to the job's litres, measured by the inlet flow meter, and not up to the high float. Otherwise the fertilizer is diluted and part of it goes to waste.

## Security

On your own Wi-Fi the app uses plain HTTP. Do not put it on the internet without HTTPS.

## Tests

```powershell
npm test
```

The tests use their own databases, named `fertiflex_test_...`, and never touch your data.

| Folder | What is in it |
|---|---|
| `server` | Formulas, decisions, job rules and the API |
| `simulator` | The simulated ESP32 |
| `web` | The screens |
