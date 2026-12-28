# Party Game

A rude 3D party game for up to 15 people. One computer runs the game on a big screen, and everyone plays from their phone's browser.

**Now playable:** a board game show of 3, 5, 8 or 12 turns. Every turn, everyone hits a block and moves at once, and then a minigame pays out cash. Reach a Golden Kidney with $1,500 and you buy it. The most kidneys wins, and cash breaks a tie.

- **The board** is a loop inside a giant body. Spaces give or take cash, start slap duels, sell nasty items or set off something in the gut.
- **Polite Company:** finish an innocent sentence at a formal dinner, then vote for the best answer. Needs three players or bots.
- **Gas Attack:** hold the button to build gas, let go to launch, and knock everyone off the shrinking plate into the toilet. Punching and jumping help.

## Play

You need [Node.js](https://nodejs.org) 22.12 or newer on the computer that runs the game.

```sh
npm install
npm start
```

The big screen opens in your browser. Phones on the same Wi-Fi scan the QR code, or open the address shown and type the game code. Click the big screen once to turn on sound. Browsers do not allow it before that.

- The **main menu** starts the main game, which is the board with a minigame after every turn, or any minigame on its own. Click a card, or use the arrow keys and Enter. If you are short of players, bots fill in, so one person can try everything. Press **R** on the final scoreboard to play the same game again.
- **M** turns the music off and on.
- **G** turns the neon glow off and on. Turn it off if the game runs choppy.
- **H** hides the menu.
- Clicking a player's name removes them.
- **Add a bot** fills empty seats, so you can try it alone. Bots leave when a full game needs their seat.
- During a show, **Skip** moves on and **Main menu** goes back to the start.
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
| `client/src/phone.ts` | The phone page: joining, face drawing, controls, menus, writing and voting |
| `client/src/host.ts`, `stage.ts`, `arena.ts`, `board.ts`, `sets.ts`, `character.ts` | The big screen: cards, physics, the board, settings and characters |
| `client/src/look.ts`, `sound.ts`, `music.ts` | Shiny materials, sound effects and music |
| `shared/` | The messages they send each other, the board's layout and the prices |

The big screen runs the physics. Phones send only stick moves and button presses. The big screen page opens only on the computer that runs the game.

```sh
npm test
npm run typecheck
```
