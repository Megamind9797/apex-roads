# Apex Roads

A realistic driving game for your PC browser. Your phone is the steering wheel, pedals and gearbox.

## Play

1. Double-click `Start Game.bat`. The game opens in your browser. Keep the black window open while you play.
2. Put your phone on the same Wi-Fi as the PC and scan the QR code.
3. The phone shows a connection warning once. Tap **Advanced**, then **Proceed**. The page comes from your own PC.
4. Tap **Start** on the phone, hold it sideways, pick a car and route, and press **Drive**.

If the phone page does not open, Windows Firewall is probably blocking it. Allow **Node.js** for private *and* public networks (your antivirus may ask too).

**Several players on one screen:** up to four phones can scan the same QR code. Each phone gets its own car and its own part of the screen.

## Phone controls

- **Tilt / Wheel**: turn the phone, or turn the wheel on the screen.
- **Auto / Paddles / Clutch**: automatic, + and - shifting, or a 6-speed lever with a clutch.
- Manual start: hold the clutch, pick 1st, add gas, release the clutch slowly. If it stalls, hold the clutch and tap **Engine**.
- The phone vibrates with the gas, gear changes and crashes. iPhones do not let web pages vibrate, so they flash red on a crash instead.

## Keyboard

Arrows or WASD drive, Space handbrake, Q/E shift, Shift clutch, C camera, R reset, Esc menu. A gamepad works too.

## Best graphics

- Set **Graphics** to High or Ultra in the menu. If it is not smooth, pick Medium.
- On a laptop with two graphics chips: Windows Settings > System > Display > Graphics, add your browser, and choose **High performance**.

## Use your own car models

Put a `.glb` file in `public/models/` named after the car id in `public/js/cars.js`, for example `911gts.glb`.

## Put it online

It needs a host that runs Node.js with WebSockets; a static file host will not link the phone. `Dockerfile` and `render.yaml` are ready. Behind a web host the QR code uses the public address by itself, and there is no phone warning.

## Credits

Scanned ground, rocks, plants and skies: [Poly Haven](https://polyhaven.com) (CC0). Engine: [three.js](https://threejs.org).

Car brand names belong to their owners. This is a personal project with no link to them; publishing it with real brand names may need permission.

Back mirror: turn it on or off from the menu, the pause screen, the phone's Mirror button or the M key.
