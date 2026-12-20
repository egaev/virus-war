// Замер времени chooseMove в реальных позициях миттельшпиля.
const { VirusWar, X, O, MINI_PER_TURN } = require('./game.js');
const { chooseMove, DIFFICULTY } = require('./ai.js');

function rndGame(nX, nO) {
  // Случайная легальная партия: жадно играем обе стороны до nX/nO фишек.
  const g = new VirusWar();
  let guard = 0;
  while ((g.livingCount(X) < nX || g.livingCount(O) < nO) && guard++ < 500 && !g.over) {
    const kills = g.legalKills(), places = g.legalPlacements();
    const moves = [];
    for (const i of kills) moves.push(['kill', i]);
    for (const i of places) moves.push(['place', i]);
    if (!moves.length) {
      if (g.miniDone === 0) { const r = g.passTurn(); if (r && r.draw) break; }
      else g.endTurn(); // ход иссяк раньше трёх
      continue;
    }
    const [k, i] = moves[Math.floor(Math.random() * moves.length)];
    const r = g.miniMove(k, i);
    if (r.win) break;
    if (r.turnEnded || g.miniDone >= MINI_PER_TURN) g.endTurn();
  }
  return g;
}

for (const diff of ['easy', 'medium', 'hard']) {
  const times = [];
  for (let s = 0; s < 8; s++) {
    const g = rndGame(8 + s, 8 + s);
    if (g.over) { console.log(`  [${diff}] позиция завершена — пропуск`); continue; }
    g.turn = O;
    const nMoves = g.legalKills().length + g.legalPlacements().length;
    const t0 = Date.now();
    const mv = chooseMove(g, { player: O, difficulty: diff });
    const dt = Date.now() - t0;
    times.push(dt);
    if (s < 3) console.log(`  [${diff}] живы X=${g.livingCount(X)} O=${g.livingCount(O)} ходов=${nMoves} выбор=${JSON.stringify(mv)} ${dt}ms`);
  }
  times.sort((a, b) => a - b);
  const med = times.length ? times[Math.floor(times.length / 2)] : 0;
  const max = times.length ? times[times.length - 1] : 0;
  console.log(`${diff.padEnd(6)} budget=${String(DIFFICULTY[diff].timeMs).padStart(4)}ms  median=${String(med).padStart(4)}ms  max=${String(max).padStart(4)}ms  (n=${times.length})`);
}