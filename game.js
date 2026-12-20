/* ============================================================
   ВОЙНА ВИРУСОВ — чистая логика игры (без DOM)
   Классические правила: 10×10, крестики vs нолики,
   ход = 3 «ходика» (размножение или убийство),
   рост через цепи убитых фишек.
   Источники правил: smart-kids.su, table-games.ru (Мусихин, 1990).
   См. README.md — там зафиксированы трактовки спорных мест.
   ============================================================ */

const SIZE = 10;
const X = 1, O = 2;            // игроки
const MINI_PER_TURN = 3;       // «ходиков» в ходу

/* Индексация: idx = row * SIZE + col, где row 0 — ВЕРХНЯЯ строка.
   Метки как в книге Мусихина: столбцы a–k слева направо,
   строки 1–10 снизу вверх. a1 = левый нижний угол, k10 = правый верхний. */
const HOME = {
  [X]: (SIZE - 1) * SIZE + 0,          // a1 — левый нижний угол
  [O]: 0 * SIZE + (SIZE - 1),          // k10 — правый верхний угол
};

class VirusWar {
  constructor() {
    this.reset();
  }

  reset() {
    this.board = new Array(SIZE * SIZE).fill(null); // null | {p, dead}
    this.turn = X;                 // крестики начинают
    this.miniDone = 0;             // сколько «ходиков» сделано в текущем ходу
    this.moveNum = 1;              // номер полного хода
    this.passStreak = 0;           // подряд пропущенных ходов
    this.over = false;
    this.winner = 0;               // 0 — игра идёт, 1/2 — победитель, 3 — ничья
    this.undoStack = [];
    this.everPlaced = { [X]: false, [O]: false };
    this.log = [];                 // записи вида {type, p, coord}
  }

  idxToCoord(idx) {
    const row = Math.floor(idx / SIZE), col = idx % SIZE;
    return String.fromCharCode(97 + col) + (SIZE - row);
  }

  neighbors(idx) {
    const row = Math.floor(idx / SIZE), col = idx % SIZE;
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const r = row + dr, c = col + dc;
        if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) out.push(r * SIZE + c);
      }
    }
    return out;
  }

  livingCount(p) { return this.board.filter(c => c && c.p === p && !c.dead).length; }
  deadCount(p)   { return this.board.filter(c => c && c.p === p && c.dead).length; }
  hasAnySymbol(p){ return this.board.some(c => c && c.p === p); }

  /* «Доступная база» игрока p — множество клеток, откуда p может действовать:
     - соседи (8 окрестностей) живых символов p;
     - плюс соседи мёртвых ЧУЖИХ символов, соединённых с живыми символами p
       цепью мёртвых чужих (строгие цепи). Своя убитая фишка зону не
       расширяет — только цепи убитого врага, и только связные с живым. */
  _accessBase(p) {
    const base = new Set();
    // старт обхода: все живые символы p
    const seen = new Set();
    const queue = [];
    for (let i = 0; i < this.board.length; i++) {
      const c = this.board[i];
      if (c && c.p === p && !c.dead) { seen.add(i); queue.push(i); }
    }
    // расползаемся по мёртвым чужим клеткам (цепи убитого врага)
    while (queue.length) {
      const cur = queue.shift();
      for (const n of this.neighbors(cur)) {
        const c = this.board[n];
        if (c && c.p !== p && c.dead && !seen.has(n)) { seen.add(n); queue.push(n); }
      }
    }
    for (const s of seen) this.neighbors(s).forEach(n => base.add(n));
    return base;
  }

  /* Легальные размножения: пустые клетки из доступной базы.
     Особый случай: игрок без единого символа на поле ставит первый
     вирус только в свой угол (a1 для крестиков, k10 для ноликов). */
  legalPlacements() {
    const p = this.turn;
    if (!this.hasAnySymbol(p)) {
      const h = HOME[p];
      return this.board[h] ? [] : [h];
    }
    const base = this._accessBase(p);
    const out = [];
    for (const i of base) if (!this.board[i]) out.push(i);
    return out;
  }

  /* Легальные убийства: живые чужие символы на клетках из доступной базы. */
  legalKills() {
    const p = this.turn;
    if (!this.hasAnySymbol(p)) return [];
    const base = this._accessBase(p);
    const out = [];
    for (const i of base) {
      const c = this.board[i];
      if (c && c.p !== p && !c.dead) out.push(i);
    }
    return out;
  }

  hasLegalMove() {
    return this.legalPlacements().length > 0 || this.legalKills().length > 0;
  }

  _snapshot() {
    return {
      board: this.board.map(c => (c ? { ...c } : null)),
      turn: this.turn,
      miniDone: this.miniDone,
      passStreak: this.passStreak,
      moveNum: this.moveNum,
      everPlaced: { ...this.everPlaced },
      logLen: this.log.length,
    };
  }

  _restore(s) {
    this.board = s.board.map(c => (c ? { ...c } : null));
    this.turn = s.turn;
    this.miniDone = s.miniDone;
    this.passStreak = s.passStreak;
    this.moveNum = s.moveNum;
    this.everPlaced = { ...s.everPlaced };
    this.log.length = s.logLen;
  }

  undo() {
    if (this.over || !this.undoStack.length) return false;
    this._restore(this.undoStack.pop());
    return true;
  }

  /* Один «ходик». kind: 'place' | 'kill'.
     Возвращает {ok, error?} или {ok, win} / {ok, turnEnded}. */
  miniMove(kind, idx) {
    if (this.over) return { ok: false, error: 'Игра окончена' };
    if (this.miniDone >= MINI_PER_TURN) return { ok: false, error: 'Ходики закончились' };

    if (kind === 'place') {
      if (!this.legalPlacements().includes(idx)) return { ok: false, error: 'Клетка недоступна' };
    } else if (kind === 'kill') {
      if (!this.legalKills().includes(idx)) return { ok: false, error: 'Этот символ нельзя убить' };
    } else {
      return { ok: false, error: 'Неизвестное действие' };
    }

    this.undoStack.push(this._snapshot());
    const p = this.turn;

    if (kind === 'place') {
      this.board[idx] = { p, dead: false };
      this.everPlaced[p] = true;
      this.log.push({ type: 'place', p, coord: this.idxToCoord(idx), mv: this.moveNum });
    } else {
      this.board[idx].dead = true;
      this.log.push({ type: 'kill', p, coord: this.idxToCoord(idx), mv: this.moveNum });
    }

    this.miniDone++;
    this.passStreak = 0;

    // Победа: колония противника полностью уничтожена
    // (живых символов противника не осталось; проверяем только после убийства)
    const enemy = p === X ? O : X;
    if (kind === 'kill' && this.everPlaced[enemy] && this.livingCount(enemy) === 0) {
      this.over = true;
      this.winner = p;
      this.log.push({ type: 'win', p, mv: this.moveNum });
      return { ok: true, win: p };
    }

    // Ходик иссяк раньше трёх — ход автоматически заканчивается
    if (!this.hasLegalMove()) return { ok: true, turnEnded: true };
    return { ok: true };
  }

  /* Переход хода противнику (после трёх ходиков). */
  endTurn() {
    this.turn = this.turn === X ? O : X;
    this.miniDone = 0;
    this.undoStack = [];
    if (this.turn === X) this.moveNum++;
  }

  /* Пропуск хода целиком. Разрешён только в начале хода
     («либо все три ходика, либо ничего»). */
  passTurn() {
    if (this.over) return { ok: false, error: 'Игра окончена' };
    if (this.miniDone > 0) {
      return { ok: false, error: 'Нельзя пропустить часть ходиков — только весь ход или ничего' };
    }
    this.passStreak++;
    this.log.push({ type: 'pass', p: this.turn, mv: this.moveNum });
    if (this.passStreak >= 2) {
      this.over = true;
      this.winner = 3; // ничья
      this.log.push({ type: 'draw', mv: this.moveNum });
      return { ok: true, draw: true };
    }
    this.endTurn();
    return { ok: true };
  }
}

/* Экспорт для тестов в Node (в браузере просто глобалы) */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VirusWar, SIZE, X, O, MINI_PER_TURN, HOME };
}