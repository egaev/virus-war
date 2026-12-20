/* ============================================================
   ВОЙНА ВИРУСОВ — UI: рендеринг доски и обработка кликов.
   Логика — в game.js (чистая, без DOM).
   Компьютерный противник — в ai.js (альфа-бета, без DOM).
   ============================================================ */
/* global VirusWar, SIZE, X, O, MINI_PER_TURN, HOME, chooseMove */
'use strict';

const game = new VirusWar();
let hintsOn = true;
let busy = false;          // блокировка ввода на время пауз и ходов ИИ
let lastMoveIdx = -1;      // для анимации последнего ходика
let lastMoveKind = '';     // 'place' | 'kill'
let toastTimer = null;
let gameNo = 1;

/* --- режим игры --- */
let gameMode = 'human';    // 'human' — вдвоём; 'ai' — против компьютера;
                           // 'ai_vs_ai' — компьютер против компьютера
const aiPlayer = O;        // в режиме «ai» компьютер играет за нолики
let aiDiffX = 'medium';    // сложность крестиков ✕
let aiDiffO = 'medium';    // сложность ноликов ◯
let aiUndoStack = [];      // снимки в начале ходов человека (отмена круга)
let battleStarted = false; // в битве компьютеров: битва началась? (ждём кнопки старта)
let aiToken = 0;           // поколение партии: гасит старые таймеры ИИ после «Новой игры»

/* Ход ли сейчас компьютера? */
function isAiTurn() {
  if (game.over) return false;
  if (gameMode === 'ai') return game.turn === aiPlayer;
  if (gameMode === 'ai_vs_ai') return true; // в битве компьютеров ходят обе стороны
  return false;
}

/* Сложность для стороны p */
function diffFor(p) { return p === X ? aiDiffX : aiDiffO; }

/* setTimeout, гаснущий при сбросе партии: если нажать «Новая игра» во время
   паузы, старый колбэк не помешает новой игре */
function later(fn, ms) {
  const t = aiToken;
  setTimeout(() => { if (t === aiToken) fn(); }, ms);
}

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
const cells = [];

const P_NAME = { [X]: 'Крестики', [O]: 'Нолики' };
const P_GLYPH = { [X]: '✕', [O]: '◯' };
const E_GLYPH = { [X]: '◯', [O]: '✕' }; // glyph of the enemy (for kill log)

/* ---------- построение доски ---------- */
function buildBoard() {
  const cy = $('coordsY'), cx = $('coordsX');
  for (let r = 0; r < SIZE; r++) {
    const s = document.createElement('span');
    s.textContent = String(SIZE - r); // верхняя строка = 10
    cy.appendChild(s);
  }
  for (let c = 0; c < SIZE; c++) {
    const s = document.createElement('span');
    s.textContent = String.fromCharCode(97 + c); // a..j
    cx.appendChild(s);
  }
  for (let i = 0; i < SIZE * SIZE; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.setAttribute('role', 'gridcell');
    cell.title = game.idxToCoord(i);
    const sym = document.createElement('span');
    sym.className = 'sym';
    cell.appendChild(sym);
    cell.addEventListener('click', () => onCellClick(i));
    boardEl.appendChild(cell);
    cells.push(cell);
  }
}

/* ---------- рендер ---------- */
function render() {
  const p = game.turn;
  document.body.dataset.turn = p === X ? 'x' : 'o';

  const aiTurn = isAiTurn();
  const canPlace = new Set(game.over || aiTurn ? [] : game.legalPlacements());
  const canKill = new Set(game.over || aiTurn ? [] : game.legalKills());

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const c = game.board[i];
    const sym = cell.firstChild;
    cell.className = 'cell';
    if (c) {
      sym.textContent = c.p === X ? '✕' : '◯';
      cell.classList.add(c.p === X ? 'x' : 'o');
      if (c.dead) cell.classList.add('dead');
    } else {
      sym.textContent = '';
    }
    if (i === lastMoveIdx && lastMoveKind === 'place' && c && !c.dead) cell.classList.add('pop');
    if (i === lastMoveIdx && lastMoveKind === 'kill') cell.classList.add('zap');
    if (hintsOn && !game.over && !aiTurn) {
      if (canPlace.has(i)) cell.classList.add('can-place');
      if (canKill.has(i)) cell.classList.add('can-kill');
    }
  }

  // статус
  const chip = $('turnChip');
  chip.className = 'turn-chip ' + (p === X ? 'x' : 'o');
  if (!game.over && gameMode === 'ai' && p === aiPlayer) {
    chip.innerHTML = `<span class="dot ${p === X ? 'x' : 'o'}"></span> Ход: 💻 компьютер`;
  } else if (!game.over && gameMode === 'ai_vs_ai' && !battleStarted) {
    chip.innerHTML = `<span class="dot ${p === X ? 'x' : 'o'}"></span> Битва на старте — жми «Старт битвы»`;
  } else if (!game.over && gameMode === 'ai_vs_ai') {
    chip.innerHTML = `<span class="dot ${p === X ? 'x' : 'o'}"></span> Ход: 💻 ${P_NAME[p]}`;
  } else {
    chip.innerHTML = `<span class="dot ${p === X ? 'x' : 'o'}"></span> Ход: ${P_NAME[p]}`;
  }

  const dots = $('miniDots');
  dots.innerHTML = '';
  for (let k = 0; k < MINI_PER_TURN; k++) {
    const d = document.createElement('span');
    d.className = 'mdot' + (k < game.miniDone ? ' used' : '');
    dots.appendChild(d);
  }
  const left = document.createElement('span');
  left.className = 'mini-left';
  left.textContent = `осталось: ${Math.max(0, MINI_PER_TURN - game.miniDone)}`;
  dots.appendChild(left);

  // подсказка
  const hint = $('hint');
  if (game.over) hint.textContent = '';
  else if (gameMode === 'ai_vs_ai' && !battleStarted) hint.textContent = 'Выбери сложности и жми «Старт битвы»';
  else if (aiTurn) hint.textContent = 'Компьютер подбирает ходик…';
  else if (!game.hasAnySymbol(p)) hint.textContent = `Первый вирус — в угол ${game.idxToCoord(HOME[p])}`;
  else hint.textContent = 'Пустая клетка — размножение, чужой символ — убийство';

  $('countX').textContent = game.livingCount(X);
  $('deadX').textContent = game.deadCount(X);
  $('countO').textContent = game.livingCount(O);
  $('deadO').textContent = game.deadCount(O);
  $('moveNum2').textContent = game.moveNum;

  // кнопки
  const humanTurn = !aiTurn;
  $('btnStart').classList.toggle('hidden', !(gameMode === 'ai_vs_ai' && !battleStarted && !game.over));
  $('btnPass').disabled = game.over || game.miniDone > 0 || busy || !humanTurn;
  if (gameMode === 'ai_vs_ai') {
    $('btnUndo').textContent = 'Отменить ходик';
    $('btnUndo').disabled = true; // в битве компьютеров отмена не нужна
  } else if (gameMode === 'ai') {
    $('btnUndo').textContent = 'Отменить круг';
    $('btnUndo').disabled = game.over || busy || aiUndoStack.length < 2 || !humanTurn;
  } else {
    $('btnUndo').textContent = 'Отменить ходик';
    $('btnUndo').disabled = game.over || game.undoStack.length === 0;
  }

  renderLog();
}

function renderLog() {
  const ul = $('log');
  ul.innerHTML = '';
  for (const e of game.log) {
    const li = document.createElement('li');
    let cls = 'ln', txt = '';
    if (e.type === 'place') { cls = e.p === X ? 'lx' : 'lo'; txt = `№${e.mv} · ${P_GLYPH[e.p]} ${e.coord}`; }
    else if (e.type === 'kill') { cls = e.p === X ? 'lx' : 'lo'; txt = `№${e.mv} · ${P_GLYPH[e.p]} убил ${E_GLYPH[e.p]} на ${e.coord}`; }
    else if (e.type === 'pass') { cls = 'ln'; txt = `№${e.mv} · ${P_NAME[e.p]} — пропуск`; }
    else if (e.type === 'win') { cls = 'lw'; txt = `☣ ${P_NAME[e.p]} побеждают!`; }
    else if (e.type === 'draw') { cls = 'ln'; txt = 'Ничья'; }
    li.className = cls;
    li.textContent = txt;
    ul.appendChild(li);
  }
  ul.scrollTop = ul.scrollHeight;
}

/* ---------- взаимодействие ---------- */
function onCellClick(i) {
  if (busy || game.over || isAiTurn()) return;
  const c = game.board[i];
  if (!c) {
    if (game.legalPlacements().includes(i)) doMini('place', i);
    else if (hintsOn) toast('Сюда нельзя: клетка недоступна');
  } else if (c.p !== game.turn && !c.dead) {
    if (game.legalKills().includes(i)) doMini('kill', i);
    else if (hintsOn) toast('Этот символ нельзя убить: клетка недоступна');
  }
}

function doMini(kind, i) {
  const r = game.miniMove(kind, i);
  if (!r.ok) { toast(r.error || 'Недопустимый ход'); return; }
  lastMoveIdx = i;
  lastMoveKind = kind;
  render();

  if (r.win) { showEndOverlay(); return; }

  if (game.miniDone >= MINI_PER_TURN || r.turnEnded) {
    busy = true;
    if (r.turnEnded && game.miniDone < MINI_PER_TURN) toast('Ходики иссякли — ход заканчивается');
    later(() => {
      game.endTurn();
      busy = false;
      lastMoveIdx = -1;
      afterTurnEnd();
    }, r.turnEnded ? 950 : 520);
  }
}

/* ---------- центральный переход хода ---------- */
/* Вызывается после endTurn/passTurn: рендер, автопропуск при блокировке,
   запуск компьютера, если сейчас его ход. */
function afterTurnEnd() {
  // Если начался ход человека (и у него есть легальные ходики) —
  // запоминаем состояние для отмены круга. До render(), чтобы кнопка
  // «Отменить круг» сразу получила актуальный размер стека.
  if (!game.over && gameMode === 'ai' && !isAiTurn() && game.hasLegalMove()) {
    pushAiUndo();
  }

  render();
  if (game.over) return;

  if (!game.hasLegalMove()) {
    toast(`${P_NAME[game.turn]} полностью заблокированы — ход уходит`);
    busy = true;
    later(() => {
      const r = game.passTurn();
      busy = false;
      if (r && r.draw) { showEndOverlay(); return; }
      afterTurnEnd(); // противник тоже может быть заблокирован
    }, 1250);
    return;
  }

  if (isAiTurn()) {
    scheduleAiMove();
  }
}

/* ---------- компьютерный противник ---------- */
function pushAiUndo() {
  if (gameMode !== 'ai') return;
  aiUndoStack.push(game._snapshot());
}

function setThinking(on) {
  const el = $('thinking');
  if (!el) return;
  if (on) el.classList.remove('hidden');
  else el.classList.add('hidden');
}

function scheduleAiMove() {
  if (game.over || !isAiTurn()) return;
  if (gameMode === 'ai_vs_ai' && !battleStarted) return; // битва ещё не началась
  busy = true;
  setThinking(true);
  render(); // показываем состояние «думает»
  // небольшая пауза, чтобы браузер успел отрисовать индикатор до блокирующего поиска
  later(() => {
    let mv = null;
    try {
      mv = chooseMove(game, { player: game.turn, difficulty: diffFor(game.turn) });
    } catch (e) {
      console.error('Ошибка ИИ:', e);
      mv = null;
    }
    setThinking(false);
    aiPlayMini(mv);
  }, 60);
}

function aiPlayMini(mv) {
  if (game.over) return;

  // страховка: если поиск не вернул ход, берём любой легальный или пропускаем
  if (!mv) {
    const k = game.legalKills()[0], p = game.legalPlacements()[0];
    mv = k != null ? { kind: 'kill', idx: k }
       : p != null ? { kind: 'place', idx: p }
       : { pass: true };
  }

  if (mv.pass) {
    const r = game.passTurn();
    render();
    if (r && r.draw) { showEndOverlay(); return; }
    afterTurnEnd();
    return;
  }

  const r = game.miniMove(mv.kind, mv.idx);
  if (!r.ok) { toast('Ошибка компьютера: ' + (r.error || 'ход не выполнен')); afterTurnEnd(); return; }
  lastMoveIdx = mv.idx;
  lastMoveKind = mv.kind;
  render();

  if (r.win) { showEndOverlay(); return; }

  if (game.miniDone >= MINI_PER_TURN || r.turnEnded) {
    busy = true;
    const fast = gameMode === 'ai_vs_ai'; // в битве компьютеров паузы короче
    later(() => {
      game.endTurn();
      busy = false;
      lastMoveIdx = -1;
      afterTurnEnd();
    }, r.turnEnded ? (fast ? 380 : 950) : (fast ? 240 : 520));
  } else {
    later(scheduleAiMove, gameMode === 'ai_vs_ai' ? 240 : 450); // следующий ходик компьютера
  }
}

/* ---------- оверлей и тост ---------- */
function showEndOverlay() {
  const ov = $('overlay');
  ov.classList.remove('hidden');
  const icon = $('overlayIcon'), title = $('overlayTitle'), text = $('overlayText');
  title.className = '';
  if (game.winner === 3) {
    icon.textContent = '🧫';
    title.textContent = 'Ничья';
    text.textContent = 'Обе стороны связались по рукам — то есть вирусом. Ни одна колония не уничтожена.';
  } else {
    const w = game.winner;
    icon.textContent = '☣️';
    title.textContent = `${P_NAME[w]} — победа!`;
    title.classList.add(w === X ? 'wx' : 'wo');
    text.textContent = `Колония противника (${P_NAME[w === X ? O : X].toLowerCase()}) полностью уничтожена.`;
  }
}

function hideOverlay() { $('overlay').classList.add('hidden'); }

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

/* ---------- кнопки ---------- */
$('btnPass').addEventListener('click', () => {
  if (busy || game.over || game.miniDone > 0 || isAiTurn()) return;
  if (game.hasLegalMove() && !confirm('У тебя есть доступные ходы. Точно пропустить весь ход?')) return;
  const r = game.passTurn();
  if (r && r.draw) { render(); showEndOverlay(); return; }
  afterTurnEnd();
});

$('btnUndo').addEventListener('click', () => {
  if (busy || gameMode === 'ai_vs_ai') return; // в битве компьютеров отмены нет
  if (gameMode === 'ai') {
    // отмена полного круга: ход человека + ответ компьютера
    if (aiUndoStack.length < 2 || isAiTurn()) return;
    aiUndoStack.pop(); // сбрасываем снимок текущего хода
    game._restore(aiUndoStack[aiUndoStack.length - 1]);
    lastMoveIdx = -1;
    render();
    toast('Круг отменён — ходите заново');
  } else {
    if (game.undo()) {
      lastMoveIdx = -1;
      render();
    }
  }
});

function newGame() {
  busy = false; // разблокировать ввод: на пути завершения партии (победа
                // компьютера) busy мог остаться true и блокировать доску
  aiToken++;    // погасить все отложенные таймеры ИИ прежней партии
  game.reset();
  gameNo++;
  $('moveNum').textContent = gameNo;
  lastMoveIdx = -1;
  aiUndoStack = [];
  battleStarted = false; // в битве компьютеров ждём кнопки «Старт битвы»
  setThinking(false);
  hideOverlay();
  if (gameMode === 'ai') pushAiUndo(); // первый ход человека запомнен
  render();
  if (gameMode === 'ai_vs_ai') {
    toast('Битва на старте: выбери сложности и жми «Старт битвы»');
  } else {
    toast(gameMode === 'ai'
      ? 'Партия против компьютера: вы — крестики ✕, первый вирус в a1'
      : 'Новая игра: крестики начинают с a1');
  }
}
$('btnNew').addEventListener('click', newGame);
$('btnAgain').addEventListener('click', newGame);

$('btnStart').addEventListener('click', () => {
  if (gameMode !== 'ai_vs_ai' || battleStarted || game.over) return;
  battleStarted = true;
  toast('Битва началась!');
  render();
  scheduleAiMove();
});

$('chkHints').addEventListener('change', (e) => {
  hintsOn = e.target.checked;
  render();
});

/* --- выбор режима и сложности --- */
$('selMode').addEventListener('change', (e) => {
  gameMode = e.target.value;
  // в режиме «ai» компьютер играет за ◯ — видна только его сложность;
  // в битве компьютеров настраиваются обе стороны
  $('diffRowX').style.display = gameMode === 'ai_vs_ai' ? '' : 'none';
  $('diffRowO').style.display = gameMode === 'human' ? 'none' : '';
  newGame();
});

$('selDiffX').addEventListener('change', (e) => {
  aiDiffX = e.target.value;
  toast('Сложность крестиков ✕: ' + e.target.selectedOptions[0].textContent.trim());
});
$('selDiffO').addEventListener('change', (e) => {
  aiDiffO = e.target.value;
  toast('Сложность ноликов ◯: ' + e.target.selectedOptions[0].textContent.trim());
});

/* ---------- старт ---------- */
buildBoard();
render();
toast('Крестики начинают: первый вирус ставится в левый нижний угол (a1)');