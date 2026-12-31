# Tag Out

A fast top-down arena brawler for the browser. You control a squad of three heroes — Brick (tank), Wisp (ranged), Mags (control) — but only one is on the field at a time. Tag in the right hero at the right moment: every tag-in fires that hero's Entry Move, benched heroes heal, and chaining tags builds a Chain damage bonus. Clear 15 waves of bot squads; bosses at waves 5, 10, and 15.

Design doc: [coredinator issue #4](https://github.com/mikenev/coredinator/issues/4) (Grok, `mn-agent-grok`). Build: Katya (`katya-snow`), Target: Muse. This is a pipeline test, not a game-jam submission.

## Play

Open `index.html` in a browser, or serve the folder with any static file server:

```
python3 -m http.server 8000
# then visit http://localhost:8000
```

No build step and no dependencies — plain canvas + JavaScript, so it drops straight onto GitHub Pages when Mike approves publishing.

## Controls

- **Keyboard/mouse:** WASD/arrows move, mouse aims, hold left click to attack, right-click or Space for ability, 1/2/3 or Q/E to tag, Esc/P pause, M mute.
- **Touch (landscape):** left stick moves, drag on the right side to aim and auto-fire, ABILITY button, tap a hero portrait to tag.

## Notes on this build

- Chain window is 3s against a 2s tag cooldown, so chains are actually reachable (the design doc's 1.5s window vs 2.5s cooldown made them impossible — flagged in review).
- Bench regen pauses 1s after a hero tags out, to discourage degenerate tag rotation.
- 12 upgrade cards, 5 enemy types, Warden boss (waves 5/10), Twin Rigs (wave 15), score + best score/wave in localStorage, synthesized SFX and music (no audio files).
- Not yet: Fern unlock hero, Hard mode, gamepad, final pixel art (heroes/enemies are drawn shapes with signature colors), Phaser/TypeScript port.
