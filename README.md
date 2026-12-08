# NumClash

**Land on the target exactly. Never overshoot.**

NumClash is a turn-based number game for two or more players. Everyone adds to a
single shared score — and whoever makes it land *precisely* on the target wins.
One careless number and you push past it forever.

Simple enough to explain in a sentence, tense enough that the last few points
always come down to nerve.

> **Play it here:** `https://numclash-free.vercel.app/`
> <!-- Replace the line above with your deployed URL, e.g.
>     > **Play it here:** [numclash.vercel.app](https://numclash.vercel.app) -->

---

## The idea

Most counting games ask you to reach a score. NumClash asks you to reach one
**exact** number — which turns the whole thing into a game of position.

Early on, the moves feel harmless: any number from 1 to 10, plenty of room to
the target. But as the score creeps closer, the choices collapse. With three
points left, there is exactly one safe move, and the player who sees it coming
wins. It rewards arithmetic, forward thinking, and the ability to count your
rivals' moves as carefully as your own.

No luck. No hidden information. Every player sees the same board and the same
score, so every win is earned.

---

## How to play

### The rules

- The score starts at **0**.
- Players take turns in a fixed order.
- On your turn you pick **one whole number from 1 to 10**, and it is added to
  the shared score.
- The score may **never exceed the target**. If only 3 points remain, the
  options 4–10 become unavailable to everyone.
- The player who makes the score land **exactly** on the target **wins
  immediately**, and the game ends. There are no ties and no second place.

### Step by step

1. **Set the target.** Before play begins, the target is chosen — one of the
   presets (`50, 100, 150, 200, 250, 300, 500, 1000`) or any positive whole
   number you like.
2. **Lock the order.** Turn order is fixed when the game starts and never
   reshuffles mid-game.
3. **Take your turn.** Choose a number. The board updates for everyone at once.
4. **Watch the remaining points.** The closer the score gets to the target, the
   fewer moves are legal. Get a feel for it early.
5. **Land on it exactly.** The exact hit wins on the spot.

### A worked example

The target is **100** and the score is sitting at **97**.

| You pick | What happens |
| --- | --- |
| 1 | Score becomes 98 — play continues |
| 2 | Score becomes 99 — play continues |
| 3 | Score becomes **100** — you win |
| 4–10 | Unavailable. The score can never pass 100 |

Three points left means exactly three legal moves. That is the whole game in one
turn.

---

## Two ways to play

### Local — one device, one table

Gather round a single phone, tablet or laptop. Add each player's name, choose the
target, and start. The current player is highlighted so you always know whose
turn it is — then pass the device along. Ideal for a group in the same room.

### Online — your own room, your own code

Create a room and you get a short **six-character code**. Send it to your
friends; everyone opens the link, enters the code and a display name, and they
are in. The waiting room shows who has arrived, and the game begins once the
host starts it.

During play, only the player whose turn it is can submit a number — everyone
else watches the same board in real time, and the winner is announced on every
screen at the same moment. Works across phones, tablets and desktops.

---

## What's in it

- **Two game modes** — a shared-device mode and a real-time online mode.
- **Any target you want** — eight presets for a quick game, or any positive
  whole number, from 2 all the way up to six figures.
- **Two players or twenty** — no upper limit on how many can join a room.
- **Impossible to cheat** — the score, the turn and the winner are decided by
  the server, never by the device. A move that breaks the rules is refused, not
  quietly ignored.
- **Clear messages, never silent failures** — every rejected action tells you
  exactly why in plain language.
- **Built for phones first** — large tap targets, a thumb-friendly number pad,
  and a layout that works from the smallest screen up.
- **Drop out, come back** — if someone loses connection, their seat, score and
  turn are held for them. Returning restores the game exactly where it was.
- **No accounts, no sign-up, no tracking** — a display name is all you ever
  share.

---

## A note on disconnections

When a player disconnects, the game **waits** for them. Their turn is not
skipped and their score is untouched, because skipping would silently change who
ends up winning a game decided by an exact hit. Reopen the link at any time and
you slot straight back into your seat.

If the host drops, the room stays alive and play continues; only host actions,
such as starting a new game, wait for their return. Rooms left idle for half an
hour are closed automatically.

---

## About

NumClash was built as a small, complete multiplayer game — a single rule
stretched as far as it will go, wrapped in an interface that stays out of the
way.

Plays well on any modern browser. No installation, no account, no download.

### Developer

Built and designed by **Kata Sravan Yadav**.

- Portfolio — [sravan.inovitaz.in](https://sravan.inovitaz.in/)
- Profile — [sravanyadav-19.github.io/profile](https://sravanyadav-19.github.io/profile/)
