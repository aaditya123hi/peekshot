# PeekShot

Browser AR shooter: the camera is the game screen. Solo Drone Mode and 1v1 rooms.

## Run
1. Install Node.js 18 or newer
2. `npm install`
3. `npm start`
4. Open http://localhost:3000 in Chrome and allow the camera

## Test
`npm test`

## Phone
The camera needs HTTPS on a phone. Deploy to a host with WebSocket support (for example Render):
build command `npm install`, start command `npm start`. Health check: `/health`.

## Known limits
- Hits are decided by the shooter's own phone, so a modified client can cheat
- Tests cover the server only, not the game page itself
