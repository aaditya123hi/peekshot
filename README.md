# PeekShot

A browser AR shooter where **your camera is the game screen**. Fight drone waves alone, or duel a friend in a real-time 1v1 room. In a duel, your friend is the target: the game tracks their body through the camera, and a hit on the head or torso takes health off their bar.

**Play now: https://peekshot.onrender.com**

> The live site runs on a free Render plan, so it sleeps when nobody is using it. The first load can take 30-60 seconds. After that it is fast.

## Screenshots

Solo Drone Mode on a phone (landscape):

**Aiming at a drone.** The red arrow on the left edge points to another drone off-screen.

![Aiming at a drone in Solo Drone Mode](docs/drone-aim.jpg)

**Hit feedback.** A 25 damage popup and a drone kill (+10 score).

![Hit feedback and drone down popup](docs/hit-feedback.jpg)

## Game modes

### Solo: Drones
Drones fly in around you in waves. Shoot them before they reach you.
- Every 5th wave is a boss wave (boss with 600 HP that fires orbs you can shoot down)
- Ammo pickups appear in the world, because the magazine holds only 12 shots
- Red edge markers on the screen show where off-screen drones are
- On a phone, you aim by moving the phone (motion tracking). Tap **Calibrate** to re-center

### Multiplayer: 1v1 rooms
1. Player A taps **Create Room** and gets a 4-letter code (letters only, for example `RGPV`)
2. Player B taps **Join Room** and types the code
3. Both tap **Ready**, then a 3-2-1 countdown starts
4. The match lasts **120 seconds**. Each player starts with 100 HP

| Hit | Damage |
| --- | --- |
| Body (torso) | 25 |
| Headshot | 50 |

- Reduce the other player to 0 HP to win right away
- If the timer runs out, the player with more HP wins. Equal HP is a draw
- If a player leaves mid-match, the other player wins
- After a match, both players must press **Rematch** to play again

The result screen shows hits, headshots, shots fired and accuracy.

## Controls

| | Phone | Laptop (test mode) |
| --- | --- | --- |
| Aim | Move the phone, crosshair is fixed in the center | Move the mouse |
| Fire | **FIRE** button | Click |
| Reload | **RELOAD** button | **RELOAD** button |

On a laptop, use Chrome and allow camera access. If you have more than one camera, pick one from the camera dropdown.

## How it works

- **Body tracking:** [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) runs in the browser on the camera feed. The head and torso are built from the nose and shoulder points. If the hips are out of frame, the torso is estimated below the shoulders, so body hits still count at a desk.
- **Aiming:** the crosshair position is mapped onto the video frame, and a hit is checked against the head area (an ellipse around the nose) and the torso shape.
- **Drones and gun:** drawn with [Three.js](https://threejs.org/) on top of the camera. Drones are hit-tested with raycasting.
- **Multiplayer:** the Node server (Express + Socket.IO) owns the room, the clock, the HP and the scores. It rate-limits hits to 4 per second per player.

## Run locally

You need Node.js 18 or newer.

```bash
git clone https://github.com/aaditya123hi/peekshot.git
cd peekshot
npm install
npm start
```

Open http://localhost:3000 in Chrome and allow camera access.

To test multiplayer on one computer, open the game in two windows (one normal, one incognito), create a room in the first and join with the code in the second.

## Tests

```bash
npm test
```

14 tests (Node's built-in test runner plus `socket.io-client`) start a real server and check rooms, joining, ready and countdown, damage, the hit rate limit, results, rematch and disconnects.

## Deploy

Phone cameras only work over **HTTPS**, so deploy to a host that supports WebSockets, such as Render.

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Build command | `npm install` |
| Start command | `npm start` |
| Health check path | `/health` |

## Project structure

```
index.html                   the whole game client (UI, camera, pose tracking, 3D, multiplayer client)
server.js                    Express + Socket.IO server (rooms, clock, HP, results)
tests/multiplayer.test.js    server tests
```

## Tech stack

JavaScript, HTML/CSS, MediaPipe Tasks Vision, Three.js, Node.js, Express, Socket.IO

## Known limitations

- **Hits are reported by the shooter's own browser.** The server limits the rate and counts the score, but it cannot check that a hit was real, so a modified client can cheat. Play with friends, not for ranked play.
- The tests cover the server only. The game page (`index.html`) is not covered by automated tests.
- Rooms hold 2 players. Free-for-all with 3-4 players is a planned idea, not built yet.
- The pose model and Three.js load from a CDN, so the game needs an internet connection.

## Play safe

Play in a well-lit, open space. Watch your surroundings while you move, and only aim at friends who agreed to play.
