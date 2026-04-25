(() => {
  'use strict';

  /** @type {HTMLCanvasElement} */
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const hudTime = document.getElementById('hudTime');
  const hudP1 = document.getElementById('hudP1');
  const hudP2 = document.getElementById('hudP2');
  const hudDiff = document.getElementById('hudDiff');

  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayDesc = document.getElementById('overlayDesc');
  const btnStart = document.getElementById('btnStart');
  const btnRestart = document.getElementById('btnRestart');

  const W = canvas.width;
  const H = canvas.height;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const irand = (a, b) => Math.floor(rand(a, b + 1));

  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    keys.add(e.key.toLowerCase());
    if (['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
    if ((state.mode === 'gameover' || state.mode === 'win') && e.key.toLowerCase() === 'r') {
      startGame();
    }
  }, { passive: false });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  const palette = {
    skyTop: '#121a3b',
    skyBot: '#0b1020',
    ground: '#1b244d',
    ground2: '#232f63',
    accent: '#7c5cff',
    p1: '#2ee59d',
    p2: '#4dc7ff',
    monster: '#ff4d6d',
    chest: '#ffd24d',
    text: '#e9ecff',
    muted: 'rgba(233,236,255,.70)',
    shadow: 'rgba(0,0,0,.25)',
  };

  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function aabb(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  const state = {
    mode: 'menu', // menu | playing | gameover | win
    startedAt: 0,
    timeLeft: 120,
    difficulty: 1,
    cameraX: 0,
    levelEndX: 8200,
    seed: Math.random(),
    platforms: [],
    monsters: [],
    chests: [],
    particles: [],
    p1: null,
    p2: null,
    lastT: 0,
  };

  function resetWorld() {
    state.timeLeft = 120;
    state.difficulty = 1;
    state.cameraX = 0;
    state.platforms = [];
    state.monsters = [];
    state.chests = [];
    state.particles = [];
    state.seed = Math.random();

    // Players
    state.p1 = makePlayer({
      name: 'P1',
      color: palette.p1,
      x: 140,
      y: 200,
      controls: { left: 'a', right: 'd', jump: 'w' },
    });
    state.p2 = makePlayer({
      name: 'P2',
      color: palette.p2,
      x: 200,
      y: 200,
      controls: { left: 'arrowleft', right: 'arrowright', jump: 'arrowup' },
    });

    // Base ground
    const groundY = H - 90;
    let x = 0;
    state.platforms.push({ x: -200, y: groundY, w: state.levelEndX + 600, h: 140, kind: 'ground' });

    // Floating platforms / gaps / monster zones
    // Designed to be fair for 2 players: not too tight, but still needs coordination.
    x = 420;
    let y = groundY - 120;
    while (x < state.levelEndX - 700) {
      const w = irand(220, 420);
      const gap = irand(120, 220) + Math.floor(state.difficulty * 4);
      y = clamp(y + irand(-120, 120), 140, groundY - 120);
      state.platforms.push({ x, y, w, h: 22, kind: 'plat' });
      if (Math.random() < 0.55) spawnChestOnPlatform(state.platforms[state.platforms.length - 1]);
      if (Math.random() < 0.45) spawnMonsterNear(x + w * rand(0.2, 0.8), y);
      x += w + gap;
    }

    // Finish pad
    state.platforms.push({ x: state.levelEndX - 220, y: groundY - 40, w: 180, h: 40, kind: 'finish' });
  }

  function makePlayer({ name, color, x, y, controls }) {
    return {
      name,
      color,
      x, y,
      w: 28, h: 34,
      vx: 0, vy: 0,
      onGround: false,
      canJump: true,
      score: 0,
      reachedFinish: false,
      controls,
      hurtFlash: 0,
    };
  }

  function spawnMonsterNear(x, platformY) {
    const groundY = H - 90;
    const y = Math.min(platformY - 26, groundY - 26);
    state.monsters.push({
      x: x + rand(-60, 60),
      y,
      w: 30,
      h: 26,
      dir: Math.random() < 0.5 ? -1 : 1,
      speed: rand(30, 70),
      homeX: x,
      range: rand(120, 220),
      bob: rand(0, Math.PI * 2),
    });
  }

  function spawnChestOnPlatform(p) {
    state.chests.push({
      x: p.x + rand(30, Math.max(40, p.w - 50)),
      y: p.y - 22,
      w: 22,
      h: 18,
      t: 0,
      collected: false,
      respawnIn: 0,
      anchorPlatform: p,
    });
  }

  function respawnChest(ch) {
    const p = ch.anchorPlatform;
    ch.collected = false;
    ch.respawnIn = 0;
    ch.x = p.x + rand(30, Math.max(40, p.w - 50));
    ch.y = p.y - 22;
    ch.t = 0;
  }

  function showOverlay(kind) {
    overlay.hidden = false;
    btnRestart.hidden = kind === 'menu';

    if (kind === 'menu') {
      overlayTitle.textContent = '跑酷小矮人們';
      overlayDesc.textContent =
        '兩位玩家都到終點才算勝利。2 分鐘內完成，碰到怪物就 Game Over。寶箱隨機刷新，撿到 +1 分。';
      btnStart.textContent = '開始遊戲';
    } else if (kind === 'gameover') {
      overlayTitle.textContent = 'Game Over';
      overlayDesc.textContent =
        '失敗：時間到 或 有玩家碰到怪物。按下「重新開始」或鍵盤 R 再試一次。';
      btnStart.textContent = '繼續看畫面';
    } else if (kind === 'win') {
      overlayTitle.textContent = '勝利！';
      overlayDesc.textContent =
        '兩位玩家都成功到達終點！按下「重新開始」或鍵盤 R 重新挑戰更高難度。';
      btnStart.textContent = '繼續看畫面';
    }
  }

  function hideOverlay() {
    overlay.hidden = true;
  }

  function startGame() {
    resetWorld();
    state.mode = 'playing';
    state.startedAt = performance.now();
    state.lastT = performance.now();
    hideOverlay();
  }

  btnStart.addEventListener('click', () => {
    if (state.mode === 'menu') startGame();
    else hideOverlay();
  });
  btnRestart.addEventListener('click', () => startGame());

  function updateDifficulty() {
    // Difficulty ramps with elapsed time and progress; capped to keep playable.
    const elapsed = 120 - state.timeLeft;
    const prog = clamp((state.cameraX + 200) / state.levelEndX, 0, 1);
    const d = 1 + elapsed / 18 + prog * 3.2;
    state.difficulty = clamp(d, 1, 10);
  }

  function applyPlayerInput(p, dt) {
    const left = keys.has(p.controls.left);
    const right = keys.has(p.controls.right);
    const jump = keys.has(p.controls.jump);

    const accel = 2200;
    const maxSpeed = 260 + (state.difficulty - 1) * 4; // slight ramp so later sections feel faster
    const friction = p.onGround ? 18 : 5;

    if (left) p.vx -= accel * dt;
    if (right) p.vx += accel * dt;
    if (!left && !right) p.vx = lerp(p.vx, 0, clamp(friction * dt, 0, 1));

    p.vx = clamp(p.vx, -maxSpeed, maxSpeed);

    if (jump && p.onGround && p.canJump) {
      p.vy = -520;
      p.onGround = false;
      p.canJump = false;
      burst(p.x + p.w / 2, p.y + p.h, p.color, 10);
    }
    if (!jump) p.canJump = true;
  }

  function stepPhysics(p, dt) {
    const gravity = 1400;
    const terminal = 980;

    p.vy = clamp(p.vy + gravity * dt, -terminal, terminal);
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Clamp to world bounds
    p.x = clamp(p.x, -80, state.levelEndX + 300);

    // Collision with platforms (simple: vertical resolve only, stable for platformers)
    p.onGround = false;
    for (const plat of state.platforms) {
      if (plat.kind === 'ground' || plat.kind === 'plat' || plat.kind === 'finish') {
        const box = { x: plat.x, y: plat.y, w: plat.w, h: plat.h };
        const prevY = p.y - p.vy * dt;
        const wasAbove = prevY + p.h <= box.y + 2;
        if (aabb(p, box)) {
          // Only land when falling from above; otherwise allow side pass to keep movement fluid.
          if (p.vy >= 0 && wasAbove) {
            p.y = box.y - p.h;
            p.vy = 0;
            p.onGround = true;
            if (plat.kind === 'finish') p.reachedFinish = true;
          } else {
            // Soft push out horizontally if deeply inside
            const push = (p.x + p.w / 2) < (box.x + box.w / 2) ? -1 : 1;
            p.x += push * 40 * dt;
          }
        }
      }
    }

    // Fall safety: allow falling but keep within view; if too low, treat as monster hit (fail)
    if (p.y > H + 140) {
      gameOver('掉落深淵');
    }
  }

  function updateMonsters(dt) {
    const speedMul = 1 + (state.difficulty - 1) * 0.06;
    for (const m of state.monsters) {
      m.bob += dt * 3.8;
      const targetSpeed = m.speed * speedMul;
      m.x += m.dir * targetSpeed * dt;
      const minX = m.homeX - m.range;
      const maxX = m.homeX + m.range;
      if (m.x < minX) { m.x = minX; m.dir = 1; }
      if (m.x > maxX) { m.x = maxX; m.dir = -1; }
    }

    // Add extra monsters over time (gradual)
    const desired = 6 + Math.floor(state.difficulty * 1.2);
    if (state.monsters.length < desired && Math.random() < 0.02 * dt * 60) {
      const px = state.cameraX + rand(600, 1100);
      const groundY = H - 90;
      spawnMonsterNear(px, groundY);
    }
  }

  function updateChests(dt) {
    // Ensure "random refresh": collected chests respawn somewhere after a short delay.
    for (const ch of state.chests) {
      ch.t += dt;
      if (ch.collected) {
        ch.respawnIn -= dt;
        if (ch.respawnIn <= 0) respawnChest(ch);
        continue;
      }
      // Little float animation
      ch.y = (ch.anchorPlatform?.y ?? ch.y + 22) - 22 - Math.sin(ch.t * 3.2) * 3;
    }

    // As difficulty increases, add a few more chests
    const desired = 10 + Math.floor(state.difficulty * 0.9);
    if (state.chests.length < desired && Math.random() < 0.03 * dt * 60) {
      // pick a random non-ground platform
      const plats = state.platforms.filter(p => p.kind === 'plat');
      if (plats.length) spawnChestOnPlatform(plats[irand(0, plats.length - 1)]);
    }
  }

  function checkInteractions() {
    const players = [state.p1, state.p2];

    // Monsters -> fail
    for (const m of state.monsters) {
      const mb = { x: m.x, y: m.y + Math.sin(m.bob) * 4, w: m.w, h: m.h };
      for (const p of players) {
        if (aabb(p, mb)) {
          p.hurtFlash = 0.5;
          gameOver('碰到怪物');
          return;
        }
      }
    }

    // Chests -> score
    for (const ch of state.chests) {
      if (ch.collected) continue;
      const cb = { x: ch.x, y: ch.y, w: ch.w, h: ch.h };
      for (const p of players) {
        if (aabb(p, cb)) {
          ch.collected = true;
          ch.respawnIn = rand(2.8, 5.5) / (1 + (state.difficulty - 1) * 0.08);
          p.score += 1;
          burst(ch.x + ch.w / 2, ch.y + ch.h / 2, palette.chest, 18);
          break;
        }
      }
    }

    // Win when both reached finish
    if (state.p1.reachedFinish && state.p2.reachedFinish) {
      win();
    }
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      state.particles.push({
        x, y,
        vx: rand(-180, 180),
        vy: rand(-220, -40),
        life: rand(0.35, 0.75),
        t: 0,
        color,
        r: rand(1.5, 3.2),
      });
    }
  }

  function updateParticles(dt) {
    for (const p of state.particles) {
      p.t += dt;
      p.vy += 720 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    state.particles = state.particles.filter(p => p.t < p.life);
  }

  function gameOver(reason) {
    if (state.mode !== 'playing') return;
    state.mode = 'gameover';
    showOverlay('gameover');
    overlayDesc.textContent = `失敗：${reason}。時間到或碰到怪物都會失敗。按下「重新開始」或鍵盤 R 再試一次。`;
    overlay.hidden = false;
  }

  function win() {
    if (state.mode !== 'playing') return;
    state.mode = 'win';
    showOverlay('win');
    const total = state.p1.score + state.p2.score;
    overlayDesc.textContent = `勝利：兩位玩家都到終點！總分 ${total}（P1 ${state.p1.score} / P2 ${state.p2.score}）。按下「重新開始」或鍵盤 R 再挑戰。`;
    overlay.hidden = false;
    burst(state.levelEndX - 120, H - 200, palette.accent, 50);
  }

  function updateCamera(dt) {
    const target = (state.p1.x + state.p2.x) / 2 - W * 0.35;
    state.cameraX = lerp(state.cameraX, clamp(target, 0, state.levelEndX - W + 50), clamp(6 * dt, 0, 1));
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, palette.skyTop);
    g.addColorStop(1, palette.skyBot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Parallax dots
    ctx.save();
    ctx.globalAlpha = 0.75;
    for (let layer = 0; layer < 2; layer++) {
      const sp = layer === 0 ? 0.18 : 0.08;
      const ox = -(state.cameraX * sp) % 240;
      ctx.fillStyle = layer === 0 ? 'rgba(255,255,255,.10)' : 'rgba(124,92,255,.12)';
      for (let x = ox - 240; x < W + 240; x += 240) {
        for (let y = 60; y < H; y += (layer === 0 ? 140 : 190)) {
          ctx.beginPath();
          ctx.arc(x + (layer ? 90 : 40), y + (layer ? 30 : 70), layer ? 2.2 : 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function drawWorld() {
    const cam = state.cameraX;
    ctx.save();
    ctx.translate(-cam, 0);

    // Platforms
    for (const p of state.platforms) {
      if (p.x + p.w < cam - 120 || p.x > cam + W + 120) continue;

      if (p.kind === 'ground') {
        ctx.fillStyle = palette.ground;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = palette.ground2;
        for (let i = 0; i < p.w; i += 56) {
          ctx.fillRect(p.x + i, p.y + 24, 28, 12);
        }
      } else if (p.kind === 'finish') {
        ctx.fillStyle = 'rgba(46,229,157,.18)';
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.strokeStyle = 'rgba(46,229,157,.70)';
        ctx.lineWidth = 2;
        ctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
        // Finish flag
        ctx.fillStyle = palette.good;
        ctx.fillRect(p.x + p.w - 22, p.y - 72, 6, 72);
        ctx.fillStyle = 'rgba(46,229,157,.9)';
        ctx.beginPath();
        ctx.moveTo(p.x + p.w - 16, p.y - 72);
        ctx.lineTo(p.x + p.w + 34, p.y - 52);
        ctx.lineTo(p.x + p.w - 16, p.y - 32);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.10)';
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = 'rgba(124,92,255,.18)';
        ctx.fillRect(p.x, p.y, p.w, 6);
      }
    }

    // Chests
    for (const ch of state.chests) {
      if (ch.collected) continue;
      if (ch.x + ch.w < cam - 80 || ch.x > cam + W + 80) continue;
      drawChest(ch);
    }

    // Monsters
    for (const m of state.monsters) {
      if (m.x + m.w < cam - 100 || m.x > cam + W + 100) continue;
      drawMonster(m);
    }

    // Players
    drawPlayer(state.p1);
    drawPlayer(state.p2);

    // Level end marker text
    ctx.fillStyle = 'rgba(233,236,255,.70)';
    ctx.font = '700 14px system-ui, Segoe UI, sans-serif';
    ctx.fillText('終點 →', state.levelEndX - 260, H - 120);

    ctx.restore();
  }

  function drawPlayer(p) {
    const t = performance.now() / 1000;
    const bob = p.onGround ? Math.sin(t * 10 + p.x * 0.02) * 1.5 : 0;
    const flash = p.hurtFlash > 0 ? 0.6 : 0;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,.20)';
    ctx.beginPath();
    ctx.ellipse(p.x + p.w / 2, p.y + p.h + 8, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, bob);
    ctx.fillStyle = p.color;
    if (flash) ctx.globalAlpha = 0.4;
    roundRect(ctx, p.x, p.y, p.w, p.h, 7);
    ctx.fill();

    // Helmet stripe
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    roundRect(ctx, p.x + 4, p.y + 6, p.w - 8, 7, 4);
    ctx.fill();

    // Face
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    ctx.fillRect(p.x + 7, p.y + 18, 4, 4);
    ctx.fillRect(p.x + p.w - 11, p.y + 18, 4, 4);
    ctx.restore();

    // Name tag
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillRect(p.x - 2, p.y - 18, p.w + 4, 14);
    ctx.fillStyle = palette.text;
    ctx.font = '800 11px system-ui, Segoe UI, sans-serif';
    ctx.fillText(p.name, p.x + 6, p.y - 7);
  }

  function drawMonster(m) {
    const y = m.y + Math.sin(m.bob) * 4;
    ctx.fillStyle = palette.monster;
    roundRect(ctx, m.x, y, m.w, m.h, 7);
    ctx.fill();

    // Eyes
    ctx.fillStyle = 'rgba(0,0,0,.40)';
    ctx.fillRect(m.x + 7, y + 8, 5, 5);
    ctx.fillRect(m.x + m.w - 12, y + 8, 5, 5);

    // Spikes
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(m.x + 6 + i * 9, y);
      ctx.lineTo(m.x + 10 + i * 9, y - 8);
      ctx.lineTo(m.x + 14 + i * 9, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawChest(ch) {
    ctx.save();
    ctx.translate(ch.x, ch.y);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath();
    ctx.ellipse(ch.w / 2, ch.h + 10, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.chest;
    roundRect(ctx, 0, 0, ch.w, ch.h, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.20)';
    ctx.fillRect(0, ch.h * 0.55, ch.w, 2);
    ctx.fillRect(ch.w * 0.46, 0, 2, ch.h);
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    ctx.translate(-state.cameraX, 0);
    for (const p of state.particles) {
      const t = p.t / p.life;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawUI() {
    // Progress bar
    const p = clamp((state.cameraX + 200) / state.levelEndX, 0, 1);
    const x = 16;
    const y = 16;
    const w = 240;
    const h = 10;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    roundRect(ctx, x, y, w, h, 999);
    ctx.fill();
    ctx.fillStyle = 'rgba(124,92,255,.85)';
    roundRect(ctx, x, y, w * p, h, 999);
    ctx.fill();
    ctx.fillStyle = 'rgba(233,236,255,.75)';
    ctx.font = '700 12px system-ui, Segoe UI, sans-serif';
    ctx.fillText(`進度 ${Math.floor(p * 100)}%`, x, y + 26);
    ctx.restore();

    // Finish reached hints
    const y0 = 44;
    ctx.fillStyle = 'rgba(233,236,255,.70)';
    ctx.font = '800 12px system-ui, Segoe UI, sans-serif';
    ctx.fillText(`P1：${state.p1.reachedFinish ? '已到終點' : '前進中'}`, 16, y0 + 24);
    ctx.fillText(`P2：${state.p2.reachedFinish ? '已到終點' : '前進中'}`, 16, y0 + 42);
  }

  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function tick(now) {
    const dt = Math.min(0.033, (now - state.lastT) / 1000 || 0);
    state.lastT = now;

    if (state.mode === 'playing') {
      state.timeLeft -= dt;
      if (state.timeLeft <= 0) gameOver('時間到（2 分鐘）');
      updateDifficulty();

      applyPlayerInput(state.p1, dt);
      applyPlayerInput(state.p2, dt);
      stepPhysics(state.p1, dt);
      stepPhysics(state.p2, dt);

      updateMonsters(dt);
      updateChests(dt);
      updateParticles(dt);
      updateCamera(dt);

      state.p1.hurtFlash = Math.max(0, state.p1.hurtFlash - dt);
      state.p2.hurtFlash = Math.max(0, state.p2.hurtFlash - dt);
      checkInteractions();
    } else {
      // Idle animations in menu/overlays
      updateParticles(dt);
    }

    render();
    requestAnimationFrame(tick);
  }

  function render() {
    drawBackground();
    drawWorld();
    drawParticles();
    drawUI();

    // HUD
    hudTime.textContent = fmtTime(state.timeLeft);
    hudP1.textContent = String(state.p1?.score ?? 0);
    hudP2.textContent = String(state.p2?.score ?? 0);
    hudDiff.textContent = String(Math.round(state.difficulty));

    // Subtle warning when time low
    if (state.mode === 'playing' && state.timeLeft <= 15) {
      hudTime.style.color = '#ff4d6d';
    } else {
      hudTime.style.color = '';
    }

    // If menu and overlay hidden somehow, ensure visible
    if (state.mode === 'menu' && overlay.hidden) showOverlay('menu');
  }

  // Boot
  resetWorld();
  showOverlay('menu');
  state.lastT = performance.now();
  requestAnimationFrame(tick);
})();
