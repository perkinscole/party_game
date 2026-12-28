# Party Game

A rude 3D party game for up to 15 people. One computer runs the game on a big screen, and everyone plays from their phone's browser.

**Now playable:** a short show with two minigames and a final scoreboard. Every game pays cash, and the richest player wins.

- **Polite Company:** finish an innocent sentence at a formal dinner, then vote for the best answer. Needs three players or bots.
- **Gas Attack:** hold the button to build gas, let go to launch, and knock everyone off the shrinking plate into the toilet. Punching and jumping help.

## Play

You need [Node.js](https://nodejs.org) 22.12 or newer on the computer that runs the game.

```sh
npm install
npm start
```

The big screen opens in your browser. Phones on the same Wi-Fi scan the QR code, or open the address shown and type the game code. Click the big screen once to turn on sound. Browsers do not allow it before that.

- **M** turns the music off and on.
- **H** hides the join panel.
- Clicking a player's name removes them.
- **Add a bot** fills empty seats, so you can try it alone. Bots leave when a full game needs their seat.
- During a show, **Skip** moves on and **End show** goes back to the lobby.
- Add your own prompts to `content/prompts.txt` and restart the game.
- To use another port, set `PORT`.

### If a phone can't connect

- Put the phone on the same Wi-Fi as the computer. Guest networks often block devices from seeing each other.
- Allow Node.js through the computer's firewall when asked.
- Turn off any VPN on the computer or the phone.

## How it works

| Folder | What is in it |
| --- | --- |
| `server/` | Serves the pages and holds the game code, players, reconnects, rounds and scores |
| `content/` | Prompts and bot answers, one per line |
| `client/src/phone.ts` | The phone page: joining, face drawing, controls, writing and voting |
| `client/src/host.ts`, `stage.ts`, `arena.ts`, `sets.ts`, `character.ts` | The big screen: cards, settings, 3D, physics and sound |
| `shared/` | The messages they send each other |

The big screen runs the physics. Phones send only stick moves and button presses. The big screen page opens only on the computer that runs the game.

```sh
npm test
npm run typecheck
```
