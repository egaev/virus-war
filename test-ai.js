/* Тесты ИИ «Войны вирусов» — запуск: node test-ai.js
   Проверяем: легальность ходов, поиск победы, проход при отсутствии
   ходов, симметрию оценки и полные партии ИИ-против-ИИ (фазз). */

const { VirusWar, SIZE, X, O, MINI_PER_TURN, HOME } = require('./game.js');
const { chooseMove, evaluate, generateMoves, applyMove, WIN_SCORE } = require('./ai.js');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL:', msg); }
}

const rc = (row, col) => row * SIZE + col;
function setup(g, cells) {
  for (const [idx, p, dead] of cells) {
    g.board[idx] = { p, dead };
    g.everPlaced[p] = true;
  }
}

/* Проверка, что ход легален в данном состоянии. */
function assertLegalMove(g, move, label) {
  if (move.pass) {
    ok(g.legalPlacements().length === 0 && g.legalKills().length === 0 && g.miniDone === 0,
      `${label}: предложен пропуск, но ходы были`);
    return;
  }
  const legal = move.kind === 'kill' ? g.legalKills() : g.legalPlacements();
  ok(legal.includes(move.idx),
    `${label}: ход ${move.kind} ${move.idx} не входит в легальные`);
}

/* Быстрые пресеты для тестов (малые бюджеты, чтобы не ждать). */
const FAST = { easy: { difficulty: 'easy', timeMs: 60, nodeCap: 4000 },
               medium: { difficulty: 'medium', timeMs: 120, nodeCap: 12000 },
               hard: { difficulty: 'hard', timeMs: 250, nodeCap: 30000 } };

/* ---------- A1. Открытие: ИИ за крестиков делает forced-ход в a1 ---------- */
{
  const g = new VirusWar();
  const mv = chooseMove(g, { player: X, ...FAST.easy });
  ok(mv && mv.kind === 'place' && mv.idx === HOME[X], 'A1: первый ходик ИИ(X) — a1');
}

/* ---------- A2. ИИ находит победный удар в один ходик ---------- */
{
  const g = new VirusWar();
  // Единственный живой крестик X в rc(4,5)=45, O соседствует в 44.
  setup(g, [[45, X, false], [44, O, false]]);
  g.turn = O; g.miniDone = 0;
  const kills = g.legalKills();
  ok(kills.includes(45), 'A2: сетап — удар по 45 доступен O');
  const mv = chooseMove(g, { player: O, ...FAST.hard });
  ok(mv && mv.kind === 'kill' && mv.idx === 45, 'A2: ИИ(O) бьёт последний крестик и побеждает');
  applyMove(g, mv);
  ok(g.over && g.winner === O, 'A2: после удара партия выиграна O');
}

/* ---------- A3. ИИ не отдаёт последний живая фишка даром, когда может избежать ---------- */
{
  // O ходит. У X есть фишка, которую O может убить, и фишка O, которую X убил бы в ответ.
  // ИИ за O должен предпочесть забрать материал, а не подставиться.
  const g = new VirusWar();
  // X: живые в 45 и 46; O: живая в 44 (сосед 45) и живая в 55 (уязвим? нет).
  setup(g, [[45, X, false], [46, X, false], [44, O, false]]);
  g.turn = O; g.miniDone = 0;
  const mv = chooseMove(g, { player: O, ...FAST.medium });
  assertLegalMove(g, mv, 'A3');
  ok(mv && mv.kind === 'kill' && (mv.idx === 45 || mv.idx === 46),
    'A3: ИИ(O) забирает доступную фишку X вместо пассивного хода');
}

/* ---------- A4. Нет ходов → предлагается пропуск ---------- */
{
  const g = new VirusWar();
  // У O есть только МЁРТВАЯ фишка (свой труп зону не расширяет), живых O нет,
  // мёртвых чужих нет → база доступа пуста → ни placement, ни kill.
  g.everPlaced[X] = true; g.everPlaced[O] = true;
  g.board[50] = { p: O, dead: true };        // единственная фишка O — мёртвая
  g.board[rc(9, 0)] = { p: X, dead: false }; // живой X далеко в a1
  g.turn = O; g.miniDone = 0;
  ok(g.hasAnySymbol(O), 'A4: сетап — символ O на поле есть (правило угла не срабатывает)');
  ok(g.legalPlacements().length === 0 && g.legalKills().length === 0, 'A4: сетап — у O нет ходов');
  const mv = chooseMove(g, { player: O, ...FAST.easy });
  ok(mv && mv.pass === true, 'A4: ИИ(O) пропускает, когда ходов нет');
}

/* ---------- A5. Оценка антисимметрична: evaluate(g,X) === -evaluate(g,O) ---------- */
{
  const g = new VirusWar();
  setup(g, [[90, X, false], [81, X, false], [9, O, false], [19, O, false], [8, O, true]]);
  const ex = evaluate(g, X), eo = evaluate(g, O);
  ok(ex === -eo, `A5: антисимметрия оценки (${ex} vs ${eo})`);
}

/* ---------- A6. Терминальная оценка: победитель получает WIN_SCORE ---------- */
{
  const g = new VirusWar();
  g.over = true; g.winner = O;
  ok(evaluate(g, O) === WIN_SCORE, 'A6: evaluate(O) при победе O = WIN_SCORE');
  ok(evaluate(g, X) === -WIN_SCORE, 'A6: evaluate(X) при победе O = -WIN_SCORE');
  g.winner = 3;
  ok(evaluate(g, X) === 0 && evaluate(g, O) === 0, 'A6: ничья оценивается в 0');
}

/* ---------- A7. Фазз: партии ИИ-против-ИИ — все ходы легальны, партия завершается ---------- */
{
  let totalPlies = 0, games = 0, finished = 0;
  const diffs = [
    ['easy', 'easy'], ['medium', 'easy'], ['easy', 'medium'],
    ['medium', 'medium'], ['hard', 'easy'], ['easy', 'hard'],
  ];
  for (const [dx, do_] of diffs) {
    const g = new VirusWar();
    let plies = 0;
    const cap = 400;
    let crashed = false;
    try {
      while (!g.over && plies < cap) {
        const player = g.turn;
        const diff = player === X ? dx : do_;
        const cfg = FAST[diff];
        const mv = chooseMove(g, { player, ...cfg });
        assertLegalMove(g, mv, `A7[${dx}/${do_}] ply${plies}`);
        applyMove(g, mv);
        plies++;
      }
    } catch (e) {
      crashed = true;
      console.error('A7: исключение в партии', dx, do_, e);
    }
    ok(!crashed, `A7[${dx}/${do_}]: партия без исключений`);
    ok(g.over, `A7[${dx}/${do_}]: партия завершилась (over=${g.over}, plies=${plies})`);
    totalPlies += plies; games++;
    if (g.over) finished++;
  }
  console.log(`   фазз: ${games} партий, ${finished} завершились, всего ходиков ${totalPlies}`);
}

/* ---------- A8. Сложный бьёт лёгкого (на короткой дистанции) ---------- */
{
  // Несколько партий hard(X) vs easy(O); считаем победы X. Ожидаем доминирование.
  let hardWins = 0, rounds = 3;
  for (let r = 0; r < rounds; r++) {
    const g = new VirusWar();
    let plies = 0;
    while (!g.over && plies < 300) {
      const player = g.turn;
      const diff = player === X ? 'hard' : 'easy';
      const mv = chooseMove(g, { player, ...FAST[diff] });
      applyMove(g, mv);
      plies++;
    }
    if (g.winner === X) hardWins++;
  }
  ok(hardWins >= 2, `A8: сложный (X) выиграл ${hardWins}/${rounds} у лёгкого`);
}

/* ---------- A9. Партия ИИ-против-ИИ (medium): без нарушений правил ---------- */
{
  const g = new VirusWar();
  let plies = 0, crashed = false;
  try {
    while (!g.over && plies < 200) {
      const player = g.turn;
      const mv = chooseMove(g, { player, ...FAST.medium });
      assertLegalMove(g, mv, `A9 ply${plies}`);
      applyMove(g, mv);
      plies++;
    }
  } catch (e) { crashed = true; console.error('A9:', e); }
  ok(!crashed, 'A9: партия без исключений');
}

/* ---------- Итог ---------- */
console.log(`\nИИ-тесты: ${passed} ок, ${failed} провалов`);
process.exit(failed ? 1 : 0);