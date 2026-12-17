# 🌀 Gravity Flip Runner

**Gravity is just a suggestion. Your ceiling is now your floor. Your floor is now lava (spikes, actually).**

A neon-soaked 2D browser game where a tiny glowing hero sprints through a tunnel, flipping gravity to dodge things that really want them dead. Built with **HTML5 Canvas, vanilla JavaScript, and CSS**. No libraries, no frameworks, no `node_modules` folder the size of a small moon.

> 📸 *Screenshot goes here once the game works. Right now this space is held by a placeholder and optimism.*
> `![Gameplay](docs/screenshot.png)`

---

## 🕹️ Play It

No installation. No sign-up. No "we value your privacy" popup. Just:

```bash
git clone https://github.com/shyam-prasad101/Game-R.git
cd Game-R
```

Then open `index.html` in any modern browser (Chrome, Firefox, Edge, Safari). That's it. If it doesn't work, try turning your browser off and on again. 🙃

---

## 🎯 How to Play

Your character runs to the right automatically, because they have commitment issues with stopping. Your only job:

1. **Flip gravity** to hop between the floor and the ceiling.
2. **Avoid** spikes, moving blocks, and laser gates, all of which have personal grudges against you.
3. **Grab orbs** for points.
4. **Find a rare orb** for a 5-second shield, which is 5 seconds of feeling invincible before reality returns.
5. **Survive** as the speed keeps climbing, like your rent.

Your score is distance plus orbs, and your high score is saved in your browser so you can look at it and feel things.

---

## ⌨️ Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Flip gravity | `Space` or `↑` | Tap the screen like you mean it |
| Pause / resume | `P` (for "I need a snack") | n/a |
| Mute / unmute | Mute button in the UI | Mute button in the UI |
| Start / restart | Click the button | Tap the button |

*Note: spamming the flip button will not make you better. It will make you dead. Faster.*

---

## ✨ Features

- 🔄 Gravity flip with a smooth animation and a little squash and stretch, because even pixels deserve flair
- 🧠 Procedural obstacle generation with fair spacing, so every pattern is survivable (if you die, it's a skill issue, sorry)
- 🚀 Speed that keeps increasing, because the game believes in you
- 🟡 Collectible orbs and a timed shield power-up
- ✨ A particle trail behind you, and screen shake when you die, so even your failures look cinematic
- 🌌 3-layer parallax background (stars, distant structures, grid lines) that makes the tunnel feel expensive
- 🔊 Sound effects made with the Web Audio API. No audio files, just math making beeps
- 🏆 High score saved with `localStorage`
- ⏸️ Start, pause, and game over screens
- 📱 Responsive canvas that works on desktop and mobile

---

## 📁 Project Structure

```
Game-R/
├── index.html   # The skeleton
├── style.css    # The makeup
├── game.js      # The brain (and the source of all bugs)
└── README.md    # You are here 📍
```

Inside `game.js`, things are neatly organized, which is more than can be said for most of our lives:

- **Player**: movement, gravity flip, squash and stretch, shield
- **ObstacleManager**: spawns things that want to hurt you, fairly
- **ParticleSystem**: sparkles and dramatic death effects
- **Audio**: beeps and boops (with a mute button, you're welcome)
- **UI**: screens, score, and buttons

It runs on a fixed-timestep loop with `requestAnimationFrame`, so the game feels the same on a 60Hz laptop and a 144Hz gaming monitor. Fair for everyone.

---

## 🛠️ Tech Stack

- HTML5 Canvas
- Vanilla JavaScript (ES6+)
- CSS3
- Web Audio API
- `localStorage`
- Mild caffeine dependency

---

## 🌐 Browser Support

Works in current Chrome, Firefox, Edge, and Safari on desktop and mobile. Sound only starts after your first click or tap, because browsers block autoplay audio. Blame the internet, not us.

---

## 🔮 Future Ideas

- More obstacle types (what if the spikes had feelings?)
- Difficulty modes, from "Chill" to "Why Did I Do This"
- Online leaderboard, so you can be humbled globally
- Character skins and unlockable trails
- Gamepad support for the sophisticated gamer

---

## 🤝 Contributing

Found a bug? Have an idea? Pull requests are welcome. Fork the repo, create a branch, and open a PR. Please be kind in code reviews. We're all just a few `undefined` errors away from tears.

---

## 📄 License

Released under the [MIT License](LICENSE). (Add a `LICENSE` file to the repo for this to be official. Legal stuff works better when it exists.)

---

Made with ❤️, ☕, and a questionable number of restarts by [shyam-prasad101](https://github.com/shyam-prasad101)
