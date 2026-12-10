const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();

const CHARACTERS = [
  { name:'Закари', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Zachary' },
  { name:'Эллис', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Ellis' },
  { name:'Райан', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Ryan' },
  { name:'Куинтон', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Quinton' },
  { name:'Саймон', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Simon' },
  { name:'Тревор', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Trevor' },
  { name:'Улисс', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Ulysses' },
  { name:'Ивонн', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Yvonne' },
  { name:'Дейдра', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Deirdre' },
  { name:'Мэрион', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Marion' },
  { name:'Вильгельм', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Wilhelm' },
  { name:'Бэррин', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Barrin' },
  { name:'Клайв', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Clive' },
  { name:'Горацио', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Horatio' },
  { name:'Джулиан', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Julian' },
  { name:'Владимир', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Vladimir' },
  { name:'Франклин', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Franklin' },
  { name:'Женева', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Geneva' },
  { name:'Офелия', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Ophelia' },
  { name:'Нейл', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Neil' },
  { name:'Кристоф', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Kristoff' },
  { name:'Лайнус', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Linus' },
  { name:'Ирма', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Irma' },
  { name:'Фиби', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Phoebe' },
  { name:'Эрнест', img:'https://api.dicebear.com/7.x/avataaars/svg?seed=Ernest' }
];

const shuffle = a => { for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
const isAdjacent = (a, b, n) => {
  if (a < 0 || b < 0) return false;
  const r1 = Math.floor(a / n), c1 = a % n;
  const r2 = Math.floor(b / n), c2 = b % n;
  return (Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1) && (a !== b);
};
const makeCode = () => Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('');

function log(r, text, kind='info') {
  r.logSeq++;
  r.log.push({ id: r.logSeq, text, kind, boardSnapshot: [...r.board], deadSnapshot: Array.from(r.dead) });
  if(r.log.length > 100) r.log.shift();
}

function broadcast(r) {
  r.players.forEach(p => {
    if (p.socketId) io.to(p.socketId).emit('state', sanitize(r, p.id));
  });
}

function sanitize(r, pid) {
  const me = r.players.find(p => p.id === pid);
  return {
    code: r.code, phase: r.phase, boardSize: r.boardSize, board: r.board, dead: Array.from(r.dead),
    players: r.players.map(p => ({ 
      id:p.id, name:p.name, trophies:p.trophies, connected:p.connected, isHost:p.id===r.hostId, charIndex: p.id===pid ? p.charIndex : null 
    })),
    myId: pid, myPos: me && me.charIndex != null ? r.board.indexOf(me.charIndex) : -1,
    turnId: r.players[r.turn] ? r.players[r.turn].id : null,
    trophiesToWin: r.trophiesToWin, winnerId: r.winner, log: r.log,
    isPrivate: r.isPrivate, gameMode: r.gameMode
  };
}

function startGame(r) {
  const n = r.players.length;
  const size = n <= 4 ? 5 : n <= 6 ? 6 : 7;
  r.boardSize = size;
  const selected = shuffle([...Array(CHARACTERS.length).keys()]).slice(0, size*size);
  r.board = shuffle(selected);
  r.dead = new Set(); r.log = []; r.logSeq = 0; r.winner = null;
  r.trophiesToWin = n <= 4 ? 3 : 4;
  const assigned = shuffle(r.board.slice()).slice(0,n);
  r.players.forEach((p,i) => { p.charIndex = assigned[i]; p.trophies = []; });
  r.turn = Math.floor(Math.random()*n); 
  r.phase = 'playing';
  r.lastActionTime = 0;
  log(r, `🎬 Игра началась. Поле ${size}×${size}. Победа — ${r.trophiesToWin} трофея.`, 'info');
}

function endTurn(r) {
  const n = r.players.length;
  let next = (r.turn+1)%n, guard = 0;
  while(!r.players[next].connected && guard < n) { next=(next+1)%n; guard++; }
  r.turn = next;
}

io.on('connection', socket => {
  socket.on('createRoom', ({ name, playerId }) => {
    const code = makeCode();
    const r = { 
      code, hostId: playerId, phase: 'lobby', players: [], board: [], dead: new Set(), 
      turn: 0, log: [], logSeq: 0, trophiesToWin: 3, winner: null, boardSize: 5, 
      isPrivate: false, gameMode: 'spy', lastActionTime: 0
    };
    r.players.push({ id: playerId, name, charIndex: null, trophies: [], connected: true, socketId: socket.id });
    rooms.set(code, r);
    socket.join(code); socket.roomCode = code; socket.playerId = playerId;
    broadcast(r);
  });

  socket.on('joinRoom', ({ code, name, playerId }) => {
    const r = rooms.get(code);
    if (!r) return socket.emit('errorMsg', 'Комната не найдена');
    
    let p = r.players.find(x => x.id === playerId);
    if (p) { 
      p.connected = true; p.socketId = socket.id; p.name = name; 
    } else {
      r.players.push({ id: playerId, name, charIndex: null, trophies: [], connected: true, socketId: socket.id });
    }
    socket.join(code); socket.roomCode = code; socket.playerId = playerId;
    broadcast(r);
  });

  socket.on('leaveRoom', ({ code, playerId }) => {
    const r = rooms.get(code);
    if (!r) return;
    r.players = r.players.filter(p => p.id !== playerId);
    if (r.phase === 'lobby' && r.players.length === 0) {
      rooms.delete(code);
    } else {
      if (r.hostId === playerId && r.players.length > 0) r.hostId = r.players[0].id;
      broadcast(r);
    }
    socket.leave(code);
    socket.roomCode = null;
  });

  socket.on('action', (msg) => {
    const r = rooms.get(socket.roomCode);
    if (!r) return;
    const player = r.players.find(p => p.id === socket.playerId);

    if (msg.type === 'startGame') {
      if (player.id !== r.hostId) return;
      startGame(r); return broadcast(r);
    }

    if (msg.type === 'kick') {
      if (player.id !== r.hostId) return;
      const kickId = msg.playerId;
      r.players = r.players.filter(p => p.id !== kickId);
      if (r.phase === 'playing' && r.players[r.turn] && r.players[r.turn].id === kickId) endTurn(r);
      return broadcast(r);
    }

    if (msg.type === 'changeSettings') {
      if (player.id !== r.hostId) return;
      if (msg.isPrivate !== undefined) r.isPrivate = msg.isPrivate;
      if (msg.gameMode !== undefined) r.gameMode = msg.gameMode;
      return broadcast(r);
    }
    
    if (msg.type === 'changeName') {
      player.name = String(msg.name).slice(0,16);
      return broadcast(r);
    }

    if (r.phase !== 'playing' || r.players[r.turn].id !== player.id) return;
    
    // Защита от спама с уведомлением клиента
    if (Date.now() - r.lastActionTime < 1000) {
      return socket.emit('errorMsg', 'Слишком быстро! Подождите секунду.');
    }
    r.lastActionTime = Date.now();

    const n = r.boardSize;
    if (msg.type === 'shift') {
      const { axis, index, dir } = msg;
      if(axis === 'row') {
        const s = index*n, row = r.board.slice(s,s+n);
        if(dir===1) row.unshift(row.pop()); else row.push(row.shift());
        for(let i=0;i<n;i++) r.board[s+i] = row[i];
      } else {
        const col = []; for(let i=0;i<n;i++) col.push(r.board[i*n+index]);
        if(dir===1) col.unshift(col.pop()); else col.push(col.shift());
        for(let i=0;i<n;i++) r.board[i*n+index] = col[i];
      }
      log(r, `↔️ ${player.name} сдвинул ряд/столбец`, 'shift');
      endTurn(r); return broadcast(r);
    }

    if (msg.type === 'catch') {
      const { cell } = msg;
      const myPos = r.board.indexOf(player.charIndex);
      if (!isAdjacent(myPos, cell, n)) return socket.emit('errorMsg', 'Слишком далеко');
      const ch = r.board[cell];
      if (r.dead.has(ch)) return socket.emit('errorMsg', 'Этот подозреваемый уже мертв');
      const victim = r.players.find(x => x.id !== player.id && x.charIndex === ch);
      if (victim) {
        r.dead.add(ch); player.trophies.push(ch);
        log(r, `💀 ${player.name} убил ${victim.name}!`, 'catch');
        const held = new Set(r.players.filter(x => x !== victim).map(x => x.charIndex));
        const options = r.board.filter(c => !r.dead.has(c) && !held.has(c));
        if (options.length) victim.charIndex = options[Math.floor(Math.random()*options.length)];
        if (player.trophies.length >= r.trophiesToWin) {
          r.phase = 'over'; r.winner = player.id; log(r, `🏆 ${player.name} побеждает!`, 'win'); return broadcast(r);
        }
      } else { log(r, `❌ ${player.name} промахнулся.`, 'catchFail'); }
      endTurn(r); return broadcast(r);
    }

    if (msg.type === 'interrogate') {
      const { cell } = msg;
      const myPos = r.board.indexOf(player.charIndex);
      if (cell !== myPos && !isAdjacent(myPos, cell, n)) return socket.emit('errorMsg', 'Слишком далеко');
      const ch = r.board[cell];
      if (r.dead.has(ch)) return socket.emit('errorMsg', 'Этот подозреваемый уже мертв');
      const hands = r.players.filter(pl => {
        if (pl.charIndex === ch) return true;
        return isAdjacent(r.board.indexOf(pl.charIndex), cell, n);
      }).map(pl => pl.name);
      log(r, `🔍 ${player.name} допрашивает «${CHARACTERS[ch].name}». Руки: ${hands.join(', ') || 'никто'}`, 'interrogate');
      endTurn(r); return broadcast(r);
    }
  });

  socket.on('disconnect', () => {
    const r = rooms.get(socket.roomCode);
    if (r) {
      const p = r.players.find(x => x.id === socket.playerId);
      if (p) { p.connected = false; p.socketId = null; broadcast(r); }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
