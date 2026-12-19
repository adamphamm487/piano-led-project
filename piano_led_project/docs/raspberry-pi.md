# Connect to the piano (Raspberry Pi + LEDs)

The app works with [Piano LED Visualizer](https://github.com/onlaj/Piano-LED-Visualizer)
on your Raspberry Pi. No SSH and no changes on the Pi: everything is set in the
Pi's web interface.

When connected:

- **LEDs follow the song:** the keys to play light up in your hand colours,
  whatever is driving playback (a song, a recording, a loop, slowed down).
- **Your playing shows on screen:** keys you press get a marker. While the song
  plays it's green when you hit a note that's due, red when you don't.

## How it works

The Pi's web interface has a **Practice** page that shows another web app
inside it and relays notes between that app and the Pi:

```
piano keys ─► Pi ─► Practice page ─► this app      (your playing)
this app ─► Practice page ─► Pi ─► LEDs            (the song's notes)
```

So you open the Practice page, on any device (a tablet on the music stand, a
laptop, a phone), and this app appears in it, connected.

## Try it without a Pi

```
npm run sim
```

This opens `pi-simulator.html`, a stand-in for the Pi's Practice page. It runs
the app inside it exactly like the Pi does and shows:

- a **virtual LED strip** under the app's keyboard, lit with the Pi's rules
  (hand colours, the default white for unknown hands, optional velocity brightness)
- a **clickable piano strip** that sends key presses to the app the way the Pi does
  (click it, or click it and then type: Z–/ and Q–] are piano keys, ← → octave)
- the **R/L colour pickers** changing the LED colours, through a fake settings API
- **Messages**: every note passed each way, to see what the Pi would receive

## Setup

1. **Check the Pi has a Practice page.** Open the Pi's web interface in a
   browser. If there's no Practice page, or no **Practice tool URL** setting,
   update Piano LED Visualizer.

2. **Run the app on your PC so the Pi can reach it:**
   ```
   npm run dev:pi
   ```
   Vite prints a **Network** address such as `http://192.168.1.20:5173/`.
   (Windows may ask whether to allow Node.js on private networks: allow it.)

3. **Point the Pi at it.** In the Pi's web interface settings, set
   **Practice tool URL** to that Network address.

4. **Open the Practice page.** The app loads inside it, and a green **Pi**
   badge appears in the toolbar.

Your PC needs to be on and running the app. For an always-available setup,
see Hosting below.

## Controls

- **LEDs** (in the Pi badge): turn the song's lights on or off.
- **R / L:** the right- and left-hand colours. They change the screen and the
  LEDs together. The choices are the 8 colours the Pi has for hands.

The LED style (normal, fading, velocity brightness, ...) is still set on the
Pi. Choose **Velocity** mode there to see the song's dynamics and voicing in
LED brightness.

## Things to know

- **While the Practice page is open, the LEDs show the app's notes, not your
  playing.** Your playing still shows on screen.
- **Your piano might sound the song too.** The Pi also sends the app's notes to
  the piano's MIDI input. If your piano plays along and you don't want that,
  turn the app's notes off with the **LEDs** checkbox, or disable MIDI input on
  the piano.
- **Notes with no known hand** use the Pi's normal LED colour instead of a hand
  colour (only for files where the app can't tell or guess hands).
- **If you changed the Pi's list of hand colours** (`hand_colorList`), the R/L
  names in the app won't match the LEDs. The app assumes the default list.

## Hosting

| Where the app runs | LEDs + your playing | R/L sets the LED colours |
|---|---|---|
| Your PC (`npm run dev:pi`) | ✓ | ✓ |
| A static host with https (Vercel, GitHub Pages, ...) | ✓ | ✗ set the same colours in the Pi's settings instead |

The https limitation is the browser's: an https page isn't allowed to call
the Pi's plain-http settings API. Notes still flow because they go through the
Practice page, not the API.

To host on Vercel or similar: `npm run build`, deploy the `dist` folder, and
set **Practice tool URL** to the deployed address.
