/* Тесты логики «Войны вирусов» — запуск: node test.js */
const { VirusWar, SIZE, X, O, MINI_PER_TURN, HOME } = require('./game.js');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL:', msg); }
}

/* Вспомогательная: ручная расстановка для детерминированных сценариев */
function setup(g, cells) {
  for (const [idx, p, dead] of cells) {
    g.board[idx] = { p, dead };
    g.everPlaced[p] = true;
  }
}
const rc = (row, col) => row * SIZE + col;

/* ---------- T1. Открытие партии ---------- */
{
  const g = new VirusWar();
  ok(g.turn === X, 'T1: крестики начинают');
  ok(JSON.stringify(g.legalPlacements()) === JSON.stringify([HOME[X]]),
    'T1: первый ходик крестиков forced в a1 (левый нижний угол)');
  ok(g.legalKills().length === 0, 'T1: в начале нечего убивать');

  g.miniMove('place', HOME[X]);
  ok(g.board[HOME[X]] && !g.board[HOME[X]].dead, 'T1: a1 занят крестиком');

  const lp = g.legalPlacements();
  // соседи a1 (rc(9,0)): b1=rc(9,1)=91, a2=rc(8,0)=80, b2=rc(8,1)=81
  ok(lp.includes(91) && lp.includes(80) && lp.includes(81), 'T1: соседи a1 доступны');
  ok(!lp.includes(0), 'T1: дальняя клетка k10 недоступна');
  ok(lp.length === 3, 'T1: ровно 3 легальных размножения у a1');

  // нельзя поставить в занятую или недоступную
  ok(g.miniMove('place', 0).ok === false, 'T1: нельзя поставить в недоступную клетку');
  ok(g.miniMove('place', 44).ok === false, 'T1: нельзя поставить в центр поля');

  // добиваем ход из трёх ходиков
  g.miniMove('place', 91);
  g.miniMove('place', 80);
  ok(g.miniDone === 3 && g.turn === X, 'T1: три ходика сделаны, ход ещё за X');
  ok(g.miniMove('place', 81).ok === false, 'T1: четвёртый ходик запрещён');

  g.endTurn();
  ok(g.turn === O && g.miniDone === 0, 'T1: ход перешёл к ноликам');
  ok(g.legalPlacements().length === 1 && g.legalPlacements()[0] === HOME[O],
    'T1: первый ходик ноликов forced в k10');
  g.miniMove('place', HOME[O]);
  ok(g.legalPlacements().length >= 2, 'T1: нолики растут от k10');
}

/* ---------- T2. Убийство и рост через цепи убитых (строгие цепи) ---------- */
{
  const g = new VirusWar(); // ход X
  setup(g, [
    [rc(5, 4), X, false], // 54 живой X
    [rc(5, 5), X, false], // 55 живой X
    [rc(4, 4), O, false], // 44 живой O (сосед 54)
    [rc(4, 5), O, false], // 45 живой O (сосед 55)
    [rc(2, 2), O, true],  // 22 мёртвый O — ДАЛЕКО от живых X (цепь не соединена)
  ]);
  const lp = g.legalPlacements();
  ok(!lp.includes(rc(1, 2)) && !lp.includes(rc(3, 2)) && !lp.includes(rc(1, 1)),
    'T2: отсоединённая мёртвая цепь O не даёт X клеток (строгие цепи)');
  ok(g.legalKills().includes(44), 'T2: живой O рядом с живым X убиваем');
  ok(!g.legalKills().includes(22), 'T2: мёртвого нельзя убить повторно');

  // X убивает 44 — теперь 44 мёртвый O, касающийся живого X (54)
  const r = g.miniMove('kill', 44);
  ok(r.ok && g.board[44].dead === true, 'T2: убийство сработало, фишка мертва');
  ok(g.livingCount(O) === 1, 'T2: у O остался один живой');
  ok(!g.over, 'T2: пока ничьей/победы нет');

  // X растёт через мёртвую 44, которая касается живого X
  ok(g.legalPlacements().includes(rc(3, 4)) || g.legalPlacements().includes(rc(3, 3)),
    'T2: X может ставить вдоль мёртвой O, касающейся живого X');
}

/* ---------- T3. Цепь: мёртвая цепь считается, только если касается живого ---------- */
{
  const g = new VirusWar();
  setup(g, [
    [rc(5, 4), X, false], // живой X в центре
    [rc(2, 2), O, true],  // мёртвый O — не соединён с живым X
    [rc(2, 3), O, false], // живой O рядом с мёртвым 22, но далеко от X
  ]);
  ok(!g.legalKills().includes(rc(2, 3)),
    'T3: чужой живой символ через отсоединённую цепь не убивается');
  const lpBad = [rc(1, 2), rc(1, 3), rc(3, 2), rc(3, 3), rc(1, 1), rc(3, 1), rc(2, 1), rc(2, 4)];
  ok(lpBad.every(i => !g.legalPlacements().includes(i)),
    'T3: отсоединённая мёртвая цепь не даёт клеток');
  ok(g.legalPlacements().every(i => g.neighbors(rc(5, 4)).includes(i)),
    'T3: доступные клетки только вокруг живого X');

  // Но если мёртвая цепь касается живого X — работает
  const g2 = new VirusWar();
  setup(g2, [
    [rc(5, 4), X, false],
    [rc(4, 4), O, true],  // мёртвый O рядом с живым X (54)
  ]);
  ok(g2.legalPlacements().includes(rc(4, 5)) || g2.legalPlacements().includes(rc(3, 3)),
    'T3: цепь, касающаяся живого X, расширяет зону');
}

/* ---------- T4. Победа: полное уничтожение колонии ---------- */
{
  const g = new VirusWar();
  setup(g, [
    [rc(5, 4), X, false],
    [rc(4, 4), O, false], // единственный живой O
  ]);
  const r = g.miniMove('kill', rc(4, 4));
  ok(r.ok && r.win === X, 'T4: убийство последнего живого O = победа X');
  ok(g.over && g.winner === X, 'T4: игра окончена, winner=X');
  ok(g.miniMove('place', rc(6, 5)).ok === false, 'T4: после победы ходы запрещены');
}

/* ---------- T5. Пропуск хода и ничья ---------- */
{
  const g = new VirusWar();
  setup(g, [[rc(5, 4), X, false], [rc(4, 4), O, false]]);
  g.miniMove('place', rc(5, 5)); // один ходик сделан
  ok(g.passTurn().ok === false, 'T5: нельзя пропустить ход на середине (частичный пропуск запрещён)');
  ok(g.undo(), 'T5: undo работает');
  ok(g.board[rc(5, 5)] === null && g.miniDone === 0, 'T5: undo откатил ходик');

  // два пропуска подряд = ничья
  g.turn = X; g.passTurn();
  ok(g.passStreak === 1 && g.turn === O, 'T5: первый пропуск — ход уходит противнику');
  const r2 = g.passTurn();
  ok(r2.ok && r2.draw === true && g.over && g.winner === 3, 'T5: два пропуска подряд = ничья');
}

/* ---------- T6. Полная блокировка = нет легальных ходов ---------- */
{
  const g = new VirusWar();
  // X живёт в a10 (rc(0,0)=0); все соседи заняты ЕГО мёртвыми фишками
  // (свои мёртвые не расширяют зону), O далеко и не adjacent к базе.
  setup(g, [
    [0, X, false],
    [1, X, true], [10, X, true], [11, X, true],
    [rc(4, 4), O, false],
  ]);
  ok(g.turn === X, 'T6: ход X');
  ok(g.legalPlacements().length === 0, 'T6: ставить некуда');
  ok(g.legalKills().length === 0, 'T6: убивать нечего');
  ok(!g.hasLegalMove(), 'T6: у X нет легальных ходов — будет автопропуск');
}

/* ---------- T7. Координаты (столбцы a–j, строки 1–10 снизу вверх) ---------- */
{
  const g = new VirusWar();
  ok(g.idxToCoord(HOME[X]) === 'a1', 'T7: HOME[X] = a1');
  ok(g.idxToCoord(HOME[O]) === 'j10', 'T7: HOME[O] = j10');
  ok(g.idxToCoord(0) === 'a10', 'T7: idx 0 = a10 (левый верхний)');
  ok(g.idxToCoord(99) === 'j1', 'T7: idx 99 = j1 (правый нижний)');
}

/* ---------- T8. Undo в середине хода ---------- */
{
  const g = new VirusWar();
  setup(g, [
    [rc(5, 4), X, false],
    [rc(4, 4), O, false],
    [rc(4, 5), O, false], // второй живой O — чтобы убийство не закончило игру
    [rc(3, 3), X, false],
  ]);
  g.miniMove('kill', rc(4, 4));
  g.miniMove('place', rc(6, 5));
  ok(g.undo() && !g.board[rc(6, 5)], 'T8: undo отменил установку');
  ok(g.undo() && g.board[rc(4, 4)] && !g.board[rc(4, 4)].dead, 'T8: undo отменил убийство');
  ok(!g.undo(), 'T8: дальше откатывать нечего');
}

console.log(`\nИтого: ${passed} прошло, ${failed} провалено`);
process.exit(failed ? 1 : 0);