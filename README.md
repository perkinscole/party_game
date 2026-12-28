# Party Game

A rude 3D party game for up to 15 people. One computer runs the game on a big screen, and everyone plays from their phone's browser.

**Now playable:** joining and running around. Players join with a game code, draw a face, then punch, jump and fart each other into a giant toilet.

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
- To try it alone, run `npm run bots -- 14` in a second terminal.
- To use another port, set `PORT`.

### If a phone can't connect

- Put the phone on the same Wi-Fi as the computer. Guest networks often block devices from seeing each other.
- Allow Node.js through the computer's firewall when asked.
- Turn off any VPN on the computer or the phone.

## How it works

| Folder | What is in it |
| --- | --- |
| `server/` | Serves the pages and holds the game code, players and reconnects |
| `client/src/phone.ts` | The phone page: joining, face drawing, stick and button |
| `client/src/host.ts`, `arena.ts`, `character.ts` | The big screen: 3D, physics and sound |
| `shared/` | The messages they send each other |

The big screen runs the physics. Phones send only stick moves and button presses. The big screen page opens only on the computer that runs the game.

```sh
npm test
npm run typecheck
```
