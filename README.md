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
- **Pedals** on the right, in the order of a real car: clutch (only with the 6-speed lever), brake, gas. The higher your thumb, the harder you press.
- **Handbrake** lever on the right, between the gears and the pedals. It brakes only the rear wheels: hold it for tight turns. Pull it when the car stands and it stays on; the gas or another pull lets it go.
- The phone vibrates with the gas, gear changes and crashes. iPhones do not let web pages vibrate, so they flash red on a crash instead.

## Keyboard

Arrows or WASD drive and brake, Space handbrake, Q/E shift, Shift clutch, C camera, O opens and closes the roof of the open cars, R reset, Esc menu. A gamepad works too.

**Drift and U-turn:** brake while you steer hard. A short press on the brake starts a drift: then keep the gas down, and the steering sets how far the car slides. Keep braking at town speed and the car turns right round.

## Best graphics

- Set **Graphics** to High or Ultra in the menu. If it is not smooth, pick Medium.
- On a laptop with two graphics chips: Windows Settings > System > Display > Graphics, add your browser, and choose **High performance**.

## Put it online

It needs a host that runs Node.js with WebSockets; a static file host will not link the phone. `Dockerfile` and `render.yaml` are ready. Behind a web host the QR code uses the public address by itself, and there is no phone warning.

## Who played

Before their first drive, each player types a name (the box tells them the game's owner will see it). To see who played, open `/players/` followed by the private key, on the same address as the game. The list shows each name with the time, car and route. It stores no addresses or other details.

The key is never saved in this repository. On your own PC it is in `players.key`. On a web host, add a setting named `PLAYERS_KEY` with a secret word of your own; the page works only once it is set. Every drive is also written to the host's log as a line starting with `Player:`, so the host's log page shows who played even without the key. On a free web host the list on the page starts again whenever the server restarts or sleeps.

## Credits

Apex Roads was created by Tushar Lalit Nemade.

Every maker and licence is listed in [public/credits.html](public/credits.html), also linked from the menu.

Car brand names belong to their owners. This is a personal project with no link to them; publishing it with real brand names may need permission.

Back mirror: turn it on or off from the menu, the pause screen, the phone's Mirror button or the M key.
