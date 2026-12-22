

PeekShot

Browser-based AR shooter where your phone camera is the game screen. Move your phone around your room to aim with motion tracking, battle incoming drone waves in Solo Drone Mode, or challenge a friend in real-time 1v1 rooms.

Play Live

Live Game Link: https://peekshot.onrender.com

Gameplay Demo

Screenshots

Target Lock & Motion Aim

Combat & Hit Feedback




Features

Camera AR + Motion Aim (MOTION ON): Real-time camera feed with gyro/motion tracking and a one-tap Calibrate button.

Solo Drone Mode: Fight escalating waves (WAVE 1, WAVE 2, WAVE 3, ...) with directional red edge indicators showing off-screen drones.

1v1 Rooms: Real-time WebSocket multiplayer duels.

Tactical HUD & Combat: 12/12 ammo cell with reload, 100 HP bar, live score/kill counter, hit/miss feedback, 25 damage popups, and explosion effects.

Controls (Phone)

Move Phone: Look around and aim using motion tracking

Calibrate: Re-center your aim anytime from the top-right button

FIRE: Shoot drones or your opponent

RELOAD: Refill your 12-round ammo cell

Run Locally

Install Node.js 18 or newer, then:

git clone https://github.com/aaditya123hi/peekshot.git
cd peekshot
npm install
npm start

Open http://localhost:3000 in Chrome and allow camera access.

Test

npm test

Deploy (Phone Play)

The camera requires HTTPS on a phone. Deploy to a host with WebSocket support (such as Render):

Setting

Value

Build Command

npm install

Start Command

npm start

Health Check Path

/health

Play Safe

Play only in a well-lit, open space. Stay aware of your surroundings, and only aim at friends who agreed to play.

Known Limitations

Hits are decided by the shooter's own phone, so a modified client can cheat.

Tests cover the server only, not the game page itself (index.html).
