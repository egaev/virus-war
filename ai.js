/* ============================================================
   ВОЙНА ВИРУСОВ — компьютерный противник
   Чистая логика (без DOM), тестируется в Node.
   Играет через тот же VirusWar-движок, что и человек: без
   поблажек и «читерских» правил.

   Подход: альфа-бета поиск по «ходикам» с итеративным
   углублением, временным бюджетом и эвристической оценкой
   позиции (материал, мобильность, угрозы, мёртвые цепи,
   территория). См. README.md — трактовки правил те же.
   ============================================================ */

/* В браузере game.js уже объявил X/O/MINI_PER_TURN глобалами.
   В Node модульные константы не глобальны — подтягиваем их. */
if (typeof module !== 'undefined' && typeof globalThis.X === 'undefined') {
  const _gw = require('./game.js');
  globalThis.X = _gw.X;
  globalThis.O = _gw.O;
  globalThis.MINI_PER_TURN = _gw.MINI_PER_TURN;
}

const WIN_SCORE = 1e6;      // победа/поражение — почти бесконечность
const MATE_MARGIN = 1e5;    // запас, чтобы отдавать предпочтение более быстрым победам

/* Пресеты сложности. depth считается в «ходиках» (плиях):
   один полный ход ≈ 3 ходика. */
const DIFFICULTY = {
  easy:   { maxDepth: 2,  timeMs: 200,  nodeCap: 20000,  noise: 60 },
  medium: { maxDepth: 6,  timeMs: 600,  nodeCap: 60000,  noise: 0 },
  hard:   { maxDepth: 12, timeMs: 1500, nodeCap: 200000, noise: 0 },
};

/* ---------- клонирование состояния для поиска ---------- */

function cloneGame(g) {
  const c = Object.create(Object.getPrototypeOf(g));
  c.board = g.board.map(cell => (cell ? { p: cell.p, dead: cell.dead } : null));
  c.turn = g.turn;
  c.miniDone = g.miniDone;
  c.passStreak = g.passStreak;
  c.over = g.over;
  c.winner = g.winner;
  c.everPlaced = { [X]: g.everPlaced[X], [O]: g.everPlaced[O] };
  c.moveNum = g.moveNum;
  c.undoStack = [];
  c.log = [];
  return c;
}

/* ---------- генерация ходов ---------- */

/* Все легальные «ходики» для стороны, чей ход (g.turn).
   Убийства первыми (они форсируют игру). Если ходов нет и
   ход только начинается — предлагается пропуск. */
function generateMoves(g) {
  if (g.over) return [];
  const moves = [];
  for (const idx of g.legalKills()) moves.push({ kind: 'kill', idx });
  for (const idx of g.legalPlacements()) moves.push({ kind: 'place', idx });
  if (moves.length === 0 && g.miniDone === 0) moves.push({ pass: true });
  return moves;
}

/* Выполнить один ходик в состоянии. Возвращает результат мини-хода;
   при необходимости сам переводит ход сопернику. */
function applyMove(g, move) {
  if (move.pass) {
    if (g.miniDone > 0) { g.endTurn(); return { pass: true, forced: true }; }
    return g.passTurn();
  }
  const r = g.miniMove(move.kind, move.idx);
  if (r.ok && !r.win && (g.miniDone >= MINI_PER_TURN || r.turnEnded)) g.endTurn();
  return r;
}

/* ---------- оценка позиции (с точки зрения игрока ai) ---------- */

/* Итог игрока p: база доступа, сколько пустых клеток (размножение)
   и живых чужих фишек (убийства) в ней. Один вызов _accessBase. */
function playerOutlook(g, p) {
  const enemy = p === X ? O : X;
  const base = g._accessBase(p);
  let placements = 0, kills = 0;
  for (const i of base) {
    const c = g.board[i];
    if (!c) placements++;
    else if (c.p === enemy && !c.dead) kills++;
  }
  return { placements, kills, baseSize: base.size };
}

const W = {
  material: 100,   // живые фишки
  dead: 8,         // мёртвые чужие цепи = моя территория (строгие цепи)
  mobility: 3,     // больше мест для размножения — лучше
  threat: 10,      // могу бить больше, чем меня — лучше
  base: 1,         // размер зоны доступа
  closeWin: 60,    // противник на последнем дыхании / я на последнем дыхании
};

function evaluate(g, ai) {
  if (g.over) {
    if (g.winner === ai) return WIN_SCORE;
    if (g.winner === 3) return 0;             // ничья
    return -WIN_SCORE;                         // победил соперник
  }
  const enemy = ai === X ? O : X;
  const myL = g.livingCount(ai), theirL = g.livingCount(enemy);
  const my = playerOutlook(g, ai), their = playerOutlook(g, enemy);

  let score = 0;
  score += W.material * (myL - theirL);
  score += W.dead * (g.deadCount(enemy) - g.deadCount(ai));
  score += W.mobility * (my.placements - their.placements);
  score += W.threat * (my.kills - their.kills);
  score += W.base * (my.baseSize - their.baseSize);
  if (theirL === 1) score += W.closeWin;      // я рядом с победой
  if (myL === 1) score -= W.closeWin;         // я на последнем дыхании
  return score;
}

/* ---------- поиск ---------- */

function makeCtx(cfg) {
  return {
    nodes: 0,
    nodeCap: cfg.nodeCap,
    deadline: Date.now() + cfg.timeMs,
    noise: cfg.noise || 0,
    aborted: false,
  };
}

function outOfBudget(ctx) {
  if (ctx.aborted) return true;
  if (ctx.nodes >= ctx.nodeCap || Date.now() >= ctx.deadline) {
    ctx.aborted = true;
    return true;
  }
  return false;
}

/* Минимакс с альфа-бета отсечением. maximizing = ходит ли сторона ai. */
function minimax(g, depth, alpha, beta, ai, ctx, ply) {
  if (g.over) {
    // более быстрые победы предпочтительнее
    return g.winner === ai ? WIN_SCORE - ply : (g.winner === 3 ? 0 : -WIN_SCORE + ply);
  }
  if (depth <= 0 || outOfBudget(ctx)) return evaluate(g, ai);

  ctx.nodes++;
  const p = g.turn;
  const moves = generateMoves(g);
  if (moves.length === 0) return evaluate(g, ai); // ходов нет — оцениваем как есть
  const maximizing = (p === ai);
  let best = maximizing ? -Infinity : Infinity;
  const noise = ctx.noise;

  for (const move of moves) {
    const child = cloneGame(g);
    applyMove(child, move);
    let val = minimax(child, depth - 1, alpha, beta, ai, ctx, ply + 1);
    if (noise) val += (Math.random() - 0.5) * noise;
    if (maximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }
  return best;
}

/* Перебрать ходики текущего хода (корень) на заданной глубине. */
function searchRoot(game, depth, ai, ctx) {
  const moves = generateMoves(game);
  let bestMove = null, bestVal = -Infinity;
  let alpha = -Infinity, beta = Infinity;
  for (const move of moves) {
    const child = cloneGame(game);
    applyMove(child, move);
    const val = minimax(child, depth - 1, alpha, beta, ai, ctx, 1);
    if (val > bestVal) { bestVal = val; bestMove = move; }
    if (bestVal > alpha) alpha = bestVal;
    if (outOfBudget(ctx)) break;
  }
  return { move: bestMove, value: bestVal };
}

/* ---------- публичный вход ---------- */

/* Выбрать ходик для стороны `ai`. opts: { player, difficulty, timeMs, maxDepth, noise }.
   Возвращает {kind, idx} или {pass:true}. */
function chooseMove(game, opts = {}) {
  const ai = opts.player != null ? opts.player : game.turn;
  const diff = DIFFICULTY[opts.difficulty] || DIFFICULTY.medium;
  const cfg = {
    maxDepth: opts.maxDepth != null ? opts.maxDepth : (diff ? diff.maxDepth : 6),
    timeMs: opts.timeMs != null ? opts.timeMs : (diff ? diff.timeMs : 600),
    nodeCap: opts.nodeCap != null ? opts.nodeCap : (diff ? diff.nodeCap : 60000),
    noise: opts.noise != null ? opts.noise : (diff ? diff.noise : 0),
  };
  const moves = generateMoves(game);
  if (moves.length === 0) return { pass: true };
  if (moves.length === 1) return moves[0];

  const ctx = makeCtx(cfg);
  let bestMove = null;
  // итеративное углубление: используем результат последней ПОЛНОЙ глубины
  for (let depth = 1; depth <= cfg.maxDepth; depth++) {
    ctx.aborted = false;
    const res = searchRoot(game, depth, ai, ctx);
    if (!ctx.aborted && res.move) {
      bestMove = res.move;
      if (Math.abs(res.value) >= WIN_SCORE - MATE_MARGIN) break; // найдена форсированная победа
    }
    if (ctx.nodes >= ctx.nodeCap || Date.now() >= ctx.deadline) break;
  }
  if (!bestMove) bestMove = moves[0];
  return bestMove;
}

/* Экспорт: Node (тесты) и браузер (глобалы). */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { chooseMove, evaluate, generateMoves, cloneGame, applyMove, playerOutlook, DIFFICULTY, WIN_SCORE };
}