const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 2;
const MAX_HP = 100;
const MATCH_LENGTH_SECONDS = 120;
const BODY_DAMAGE = 25;
const HEADSHOT_DAMAGE = 50;
// Enforce max fire rate of 4 shots per second per player.
const MIN_SHOT_INTERVAL_MS = 250;
// Exclude confusing characters (O, I) from 4-letter room codes.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve index.html and any static assets from this folder.
app.use(express.static(__dirname));
app.get("/health", (_req, res) => res.sendStatus(200));

const rooms = new Map();

function generateRoomCode() {
  let code = "";
  do {
    code = "";
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  } while (rooms.has(code));
  return code;
}

function cleanName(rawName, fallback) {
  const trimmed = String(rawName || "").trim().slice(0, 16);
  return trimmed || fallback;
}

function createPlayer(id, name) {
  return {
    id,
    name,
      color: null,
    ready: false,
    rematchReady: false,
    hp: MAX_HP,
    score: 0,
    hits: 0,
    shots: 0,
    headshots: 0,
    lastHitTime: 0
  };
}

function resetPlayerMatchStats(player) {
  player.hp = MAX_HP;
  player.score = 0;
  player.hits = 0;
  player.shots = 0;
  player.headshots = 0;
  player.lastHitTime = 0;
  player.rematchReady = false;
}

function serializeRoom(room) {
  return {
    code: room.code,
    state: room.state,
    secondsRemaining: room.secondsRemaining,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      ready: p.ready,
      rematchReady: p.rematchReady,
      hp: p.hp,
      score: p.score,
      hits: p.hits,
      shots: p.shots,
      headshots: p.headshots
    }))
  };
}

function clearTimers(room) {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }
  if (room.matchTimer) {
    clearInterval(room.matchTimer);
    room.matchTimer = null;
  }
}

function finishMatch(room) {
  if (room.state !== "playing") return;

  clearTimers(room);
  room.state = "ended";

  for (const player of room.players) {
    player.rematchReady = false;
  }

  const [p1, p2] = room.players;
  if (!p1 || !p2) return;

  const pairs = [
    [p1, p2],
    [p2, p1]
  ];

  for (const [you, rival] of pairs) {
    const outcome = you.hp === rival.hp
      ? "DRAW"
      : (you.hp > rival.hp ? "WIN" : "LOSE");
    io.to(you.id).emit("match-result", {
      outcome,
      you: {
        id: you.id,
        name: you.name,
        hp: you.hp,
        score: you.score,
        hits: you.hits,
        shots: you.shots,
        accuracy: you.shots ? Math.round(you.hits / you.shots * 100) : 0,
        headshots: you.headshots
      },
      rival: {
        id: rival.id,
        name: rival.name,
        hp: rival.hp,
        score: rival.score,
        hits: rival.hits,
        shots: rival.shots,
        accuracy: rival.shots ? Math.round(rival.hits / rival.shots * 100) : 0,
        headshots: rival.headshots
      }
    });
  }
}

function startMatchClock(room) {
  if (room.matchTimer) clearInterval(room.matchTimer);
  room.secondsRemaining = MATCH_LENGTH_SECONDS;
  io.to(room.code).emit("clock-update", { secondsRemaining: room.secondsRemaining });

  room.matchTimer = setInterval(() => {
    if (!rooms.has(room.code) || room.state !== "playing") {
      clearTimers(room);
      return;
    }

    room.secondsRemaining -= 1;
    io.to(room.code).emit("clock-update", { secondsRemaining: room.secondsRemaining });

    if (room.secondsRemaining <= 0) {
      finishMatch(room);
    }
  }, 1000);
}

function startRoomCountdown(room) {
  if (room.countdownTimer || room.state === "countdown" || room.state === "playing") return;
  clearTimers(room);
  room.state = "countdown";
  room.secondsRemaining = MATCH_LENGTH_SECONDS;
  for (const player of room.players) {
    resetPlayerMatchStats(player);
  }

  let value = 3;

  function tick() {
    if (!rooms.has(room.code) || room.players.length < MAX_PLAYERS) {
      clearTimers(room);
      return;
    }

    if (value > 0) {
      io.to(room.code).emit("countdown", { value });
      value -= 1;
      room.countdownTimer = setTimeout(tick, 1000);
      return;
    }

    io.to(room.code).emit("countdown", { value: "GO!" });
    room.countdownTimer = setTimeout(() => {
      if (!rooms.has(room.code) || room.players.length < MAX_PLAYERS) return;
      room.state = "playing";
      room.countdownTimer = null;
      io.to(room.code).emit("match-start", { room: serializeRoom(room) });
      startMatchClock(room);
    }, 500);
  }

  tick();
}

function leaveCurrentRoom(socket, disconnected = false) {
  const code = socket.data.roomCode;
  if (!code) return;

  socket.leave(code);
  socket.data.roomCode = null;

  const room = rooms.get(code);
  if (!room) return;

  const wasPlaying = room.state === "playing";
  if (wasPlaying && disconnected) {
    const remaining = room.players.find((p) => p.id !== socket.id);
    if (remaining) {
      clearTimers(room);
      room.state = "ended";
      io.to(remaining.id).emit("match-result", {
        outcome: "WIN",
        opponentLeft: true,
        you: { id: remaining.id, name: remaining.name, hp: remaining.hp, score: remaining.score,
          hits: remaining.hits, shots: remaining.shots,
          accuracy: remaining.shots ? Math.round(remaining.hits / remaining.shots * 100) : 0,
          headshots: remaining.headshots },
        rival: { id: socket.id, name: "Rival", hp: 0, score: 0, hits: 0, shots: 0, accuracy: 0, headshots: 0 }
      });
    }
  }

  clearTimers(room);
  room.players = room.players.filter((p) => p.id !== socket.id);

  if (room.players.length === 0) {
    rooms.delete(code);
    return;
  }

  if (wasPlaying && disconnected) return;

  // Send the remaining player back to the room lobby with "Opponent left".
  room.state = "lobby";
  room.secondsRemaining = MATCH_LENGTH_SECONDS;
  for (const player of room.players) {
    player.ready = false;
    resetPlayerMatchStats(player);
  }
  io.to(code).emit("opponent-left", {
    message: "Opponent left",
    room: serializeRoom(room)
  });
}

io.on("connection", (socket) => {
  socket.on("create-room", (payload, callback) => {
    const reply = typeof callback === "function" ? callback : () => {};
    leaveCurrentRoom(socket);

    const code = generateRoomCode();
    const name = cleanName(payload?.name, "Player 1");
    const room = {
      code,
      state: "lobby",
      secondsRemaining: MATCH_LENGTH_SECONDS,
      countdownTimer: null,
      matchTimer: null,
      players: [createPlayer(socket.id, name)]
    };
    room.players[0].color = "red";

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    reply({ ok: true, code, playerId: socket.id, room: serializeRoom(room) });
    io.to(code).emit("room-update", { room: serializeRoom(room) });
  });

  socket.on("join-room", (payload, callback) => {
    const reply = typeof callback === "function" ? callback : () => {};
    const code = String(payload?.code || "").trim().toUpperCase();

    if (!code || code.length !== 4) {
      reply({ ok: false, error: "Enter a 4-letter room code." });
      return;
    }

    const room = rooms.get(code);
    if (!room) {
      reply({ ok: false, error: "Room not found." });
      return;
    }
    if (room.players.length >= MAX_PLAYERS) {
      reply({ ok: false, error: "Room is full." });
      return;
    }
    if (room.state !== "lobby") {
      reply({ ok: false, error: "Match already started." });
      return;
    }

    leaveCurrentRoom(socket);

    const name = cleanName(payload?.name, "Player 2");
    room.players.push(createPlayer(socket.id, name));
    room.players[0].color = "red";
    room.players[1].color = "blue";
    socket.join(code);
    socket.data.roomCode = code;

    reply({ ok: true, code, playerId: socket.id, room: serializeRoom(room) });
    io.to(code).emit("room-update", { room: serializeRoom(room) });
  });

  socket.on("set-ready", (payload) => {
    const code = socket.data.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room || room.state !== "lobby") return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    player.ready = Boolean(payload?.ready);
    io.to(code).emit("room-update", { room: serializeRoom(room) });

    if (room.players.length === MAX_PLAYERS && room.players.every((p) => p.ready)) {
      startRoomCountdown(room);
    }
  });

  // Authoritative hit handling: client only sends HIT or HEADSHOT on a local hit.
  socket.on("hit", (payload) => {
    const code = socket.data.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room || room.state !== "playing" || room.players.length < MAX_PLAYERS) return;

    const type = payload?.type;
    if (type !== "HIT" && type !== "HEADSHOT") return;

    const shooter = room.players.find((p) => p.id === socket.id);
    const victim = room.players.find((p) => p.id !== socket.id);
    if (!shooter || !victim) return;

    // Rate-limit to max 4 shots per second per player.
    const now = Date.now();
    if (now - shooter.lastHitTime < MIN_SHOT_INTERVAL_MS) return;
    shooter.lastHitTime = now;

    const isHeadshot = type === "HEADSHOT";
    const damage = isHeadshot ? HEADSHOT_DAMAGE : BODY_DAMAGE;
    victim.hp = Math.max(0, victim.hp - damage);
    shooter.hits += 1;
    if (isHeadshot) {
      shooter.headshots += 1;
      shooter.score += 2;
    } else {
      shooter.score += 1;
    }

    io.to(code).emit("health-update", {
      shooterId: shooter.id,
      victimId: victim.id,
      type,
      damage,
      players: serializeRoom(room).players
    });

    if (victim.hp === 0) {
      finishMatch(room);
    }
  });

  socket.on("shot", () => {
    const code = socket.data.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room || room.state !== "playing") return;
    const player = room.players.find((p) => p.id === socket.id);
    if (player) player.shots += 1;
  });

  // Both players must request a rematch before restarting the countdown.
  socket.on("rematch-request", () => {
    const code = socket.data.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room || room.state !== "ended" || room.players.length < MAX_PLAYERS) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    player.rematchReady = true;
    io.to(code).emit("rematch-update", {
      readyIds: room.players.filter((p) => p.rematchReady).map((p) => p.id)
    });

    if (room.players.every((p) => p.rematchReady)) {
      startRoomCountdown(room);
    }
  });

  socket.on("leave-room", () => {
    leaveCurrentRoom(socket);
  });

  socket.on("disconnect", () => {
    leaveCurrentRoom(socket, true);
  });

  socket.on("latency-check", (callback) => {
    if (typeof callback === "function") callback();
  });
});

server.listen(PORT, () => {
  console.log(`PeekShot server running at http://localhost:${PORT}`);
});
