/* FSM Guard Chase — Tactical Heist AI
 * 5-State Finite State Machine: PATROL -> SUSPICIOUS -> CHASE -> SEARCH -> RETURN
 * Zero external dependencies (Canvas 2D + Web Audio API + Grid BFS Pathfinding)
 */

(() => {
  'use strict';

  // --- Constants & Grid Config ---
  const CANVAS_W = 800;
  const CANVAS_H = 560;
  const TILE = 40;
  const COLS = CANVAS_W / TILE; // 20
  const ROWS = CANVAS_H / TILE; // 14

  const STATES = Object.freeze({
    PATROL: 'PATROL',
    SUSPICIOUS: 'SUSPICIOUS',
    CHASE: 'CHASE',
    SEARCH: 'SEARCH',
    RETURN: 'RETURN',
  });

  const STATE_COLORS = {
    PATROL: '#38bdf8',
    SUSPICIOUS: '#facc15',
    CHASE: '#ef4444',
    SEARCH: '#fb923c',
    RETURN: '#a78bfa',
  };

  // 0 = floor, 1 = wall
  const ARENA_MAP = [
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
    [1,0,1,1,0,0,1,0,1,1,1,1,0,1,0,0,1,1,0,1],
    [1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,1],
    [1,0,0,0,1,1,0,0,1,0,0,1,0,0,1,1,0,0,0,1],
    [1,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,1],
    [1,1,0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,1,1],
    [1,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,1],
    [1,0,0,0,1,1,0,0,1,0,0,1,0,0,1,1,0,0,0,1],
    [1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,1],
    [1,0,1,1,0,0,1,0,1,1,1,1,0,1,0,0,1,1,0,1],
    [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
    [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
  ];

  const DIFFICULTIES = {
    rookie: {
      guards: 2,
      cores: 4,
      visionDist: 175,
      visionAngle: Math.PI * 0.36,
      guardSpeed: 76,
      chaseMult: 1.48,
      suspicionRate: 70,
    },
    operative: {
      guards: 3,
      cores: 6,
      visionDist: 205,
      visionAngle: Math.PI * 0.42,
      guardSpeed: 88,
      chaseMult: 1.56,
      suspicionRate: 95,
    },
    phantom: {
      guards: 4,
      cores: 8,
      visionDist: 235,
      visionAngle: Math.PI * 0.48,
      guardSpeed: 98,
      chaseMult: 1.65,
      suspicionRate: 130,
    },
  };

  const GUARD_PRESETS = [
    {
      id: 1,
      patrol: [
        { c: 4, r: 3 },
        { c: 15, r: 3 },
        { c: 15, r: 5 },
        { c: 4, r: 5 },
      ],
    },
    {
      id: 2,
      patrol: [
        { c: 15, r: 10 },
        { c: 4, r: 10 },
        { c: 4, r: 7 },
        { c: 15, r: 7 },
      ],
    },
    {
      id: 3,
      patrol: [
        { c: 9, r: 1 },
        { c: 10, r: 1 },
        { c: 10, r: 12 },
        { c: 9, r: 12 },
      ],
    },
    {
      id: 4,
      patrol: [
        { c: 1, r: 1 },
        { c: 5, r: 1 },
        { c: 5, r: 12 },
        { c: 1, r: 12 },
      ],
    },
  ];

  const CORE_CANDIDATES = [
    { c: 18, r: 1 },
    { c: 18, r: 12 },
    { c: 10, r: 6 },
    { c: 1, r: 12 },
    { c: 7, r: 1 },
    { c: 12, r: 11 },
    { c: 18, r: 5 },
    { c: 7, r: 12 },
  ];

  // --- Web Audio API Synthesizer ---
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensureCtx() {
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    playTone(freq, duration, type = 'square', gainVal = 0.08, slideTo = null) {
      if (this.muted) return;
      this.ensureCtx();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    pickup() {
      this.playTone(520, 0.09, 'triangle', 0.11, 880);
      setTimeout(() => this.playTone(880, 0.12, 'triangle', 0.1, 1180), 65);
    }

    suspicious() {
      this.playTone(340, 0.12, 'sawtooth', 0.06, 480);
    }

    chase() {
      this.playTone(640, 0.14, 'sawtooth', 0.1, 420);
      setTimeout(() => this.playTone(760, 0.18, 'sawtooth', 0.1, 520), 110);
    }

    search() {
      this.playTone(280, 0.1, 'sine', 0.06, 220);
    }

    stepNoise() {
      this.playTone(95, 0.06, 'triangle', 0.04, 55);
    }

    win() {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.18, 'triangle', 0.1), i * 85);
      });
    }

    caught() {
      this.playTone(240, 0.35, 'sawtooth', 0.12, 70);
    }
  }

  // --- Geometry & Pathfinding Helpers ---
  function tileCenter(c, r) {
    return { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 };
  }

  function isWallAtPixel(x, y) {
    const c = Math.floor(x / TILE);
    const r = Math.floor(y / TILE);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return true;
    return ARENA_MAP[r][c] === 1;
  }

  function circleCollidesWall(x, y, radius) {
    const minC = Math.floor((x - radius) / TILE);
    const maxC = Math.floor((x + radius) / TILE);
    const minR = Math.floor((y - radius) / TILE);
    const maxR = Math.floor((y + radius) / TILE);

    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (c < 0 || c >= COLS || r < 0 || r >= ROWS || ARENA_MAP[r][c] === 1) {
          const rx = Math.max(c * TILE, Math.min(x, (c + 1) * TILE));
          const ry = Math.max(r * TILE, Math.min(y, (r + 1) * TILE));
          const dx = x - rx;
          const dy = y - ry;
          if (dx * dx + dy * dy < radius * radius) return true;
        }
      }
    }
    return false;
  }

  function hasLineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const steps = Math.ceil(dist / 8);
    if (steps === 0) return true;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (isWallAtPixel(x1 + dx * t, y1 + dy * t)) return false;
    }
    return true;
  }

  function castRay(x, y, angle, maxDist) {
    const step = 5;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let d = 0; d <= maxDist; d += step) {
      const px = x + cos * d;
      const py = y + sin * d;
      if (isWallAtPixel(px, py)) {
        return { x: px, y: py, dist: d };
      }
    }
    return { x: x + cos * maxDist, y: y + sin * maxDist, dist: maxDist };
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // Grid BFS pathfinder returning list of pixel waypoints
  function findPath(startX, startY, goalX, goalY) {
    const sc = Math.max(0, Math.min(COLS - 1, Math.floor(startX / TILE)));
    const sr = Math.max(0, Math.min(ROWS - 1, Math.floor(startY / TILE)));
    const gc = Math.max(0, Math.min(COLS - 1, Math.floor(goalX / TILE)));
    const gr = Math.max(0, Math.min(ROWS - 1, Math.floor(goalY / TILE)));

    if (sc === gc && sr === gr) return [{ x: goalX, y: goalY }];
    if (ARENA_MAP[gr][gc] === 1) return [];

    const key = (c, r) => r * COLS + c;
    const visited = new Uint8Array(COLS * ROWS);
    const parent = new Int16Array(COLS * ROWS).fill(-1);
    const queue = [key(sc, sr)];
    visited[key(sc, sr)] = 1;

    const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    let found = false;

    for (let head = 0; head < queue.length; head++) {
      const curr = queue[head];
      const cc = curr % COLS;
      const cr = Math.floor(curr / COLS);
      if (cc === gc && cr === gr) {
        found = true;
        break;
      }
      for (const [dc, dr] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
        if (ARENA_MAP[nr][nc] === 1) continue;
        const nk = key(nc, nr);
        if (!visited[nk]) {
          visited[nk] = 1;
          parent[nk] = curr;
          queue.push(nk);
        }
      }
    }

    if (!found) return [];
    const path = [];
    let cur = key(gc, gr);
    const startKey = key(sc, sr);
    while (cur !== startKey && cur !== -1) {
      const c = cur % COLS;
      const r = Math.floor(cur / COLS);
      path.push(tileCenter(c, r));
      cur = parent[cur];
    }
    path.reverse();
    return path;
  }

  // --- DOM Elements ---
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const hudCores = document.getElementById('hud-cores');
  const hudAlert = document.getElementById('hud-alert');
  const hudTime = document.getElementById('hud-time');
  const hudStamina = document.getElementById('hud-stamina');
  const hudStatusPill = document.getElementById('hud-status-pill');

  const overlay = document.getElementById('canvas-overlay');
  const overlayBadge = document.getElementById('overlay-badge');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayDesc = document.getElementById('overlay-desc');

  const btnReset = document.getElementById('btn-reset');
  const btnOverlayRestart = document.getElementById('btn-overlay-restart');
  const btnPause = document.getElementById('btn-pause');
  const btnStep = document.getElementById('btn-step');
  const btnAutopilot = document.getElementById('btn-autopilot');
  const btnMute = document.getElementById('btn-mute');
  const muteIcon = document.getElementById('mute-icon');
  const muteLabel = document.getElementById('mute-label');
  const diffButtons = document.querySelectorAll('[data-difficulty]');

  const guardSelector = document.getElementById('guard-selector');
  const inspectedGuardBadge = document.getElementById('inspected-guard-badge');
  const teleState = document.getElementById('tele-state');
  const teleSuspicion = document.getElementById('tele-suspicion');
  const teleTimer = document.getElementById('tele-timer');
  const teleTrigger = document.getElementById('tele-trigger');
  const transitionLogEl = document.getElementById('transition-log');

  // --- Game State ---
  const sound = new SoundEngine();
  const keys = new Set();

  let difficulty = 'rookie';
  let paused = false;
  let autoPilot = false;
  let gameOver = false;
  let elapsed = 0;
  let inspectedGuardId = 1;
  let lastFrameTime = 0;
  let stepNoiseCooldown = 0;

  let player = null;
  let guards = [];
  let cores = [];
  let extraction = null;
  let noiseRings = [];
  let particles = [];
  let transitionLogs = [];

  // --- Initialization ---
  function initGame() {
    const cfg = DIFFICULTIES[difficulty];
    paused = false;
    gameOver = false;
    elapsed = 0;
    noiseRings = [];
    particles = [];
    transitionLogs = [];
    overlay.classList.add('d-none');

    const startPos = tileCenter(1, 1);
    player = {
      x: startPos.x,
      y: startPos.y,
      radius: 11,
      speed: 122,
      sprintMult: 1.62,
      stamina: 100,
      angle: 0,
      sprinting: false,
    };

    extraction = {
      x: startPos.x,
      y: startPos.y,
      radius: 17,
      unlocked: false,
    };

    cores = CORE_CANDIDATES.slice(0, cfg.cores).map((pt, idx) => {
      const p = tileCenter(pt.c, pt.r);
      return { id: idx + 1, x: p.x, y: p.y, collected: false, pulse: idx * 0.9 };
    });

    guards = GUARD_PRESETS.slice(0, cfg.guards).map((preset) => {
      const waypoints = preset.patrol.map((pt) => tileCenter(pt.c, pt.r));
      return {
        id: preset.id,
        x: waypoints[0].x,
        y: waypoints[0].y,
        radius: 12,
        angle: 0,
        state: STATES.PATROL,
        prevState: null,
        lastTransitionEdge: null,
        lastTrigger: 'Spawned',
        stateTimer: 0,
        suspicion: 0,
        patrolPoints: waypoints,
        patrolIndex: 1,
        targetPos: { ...waypoints[1] },
        path: [],
        pathRefreshTimer: 0,
        lostLosTimer: 0,
        searchBaseAngle: 0,
        callout: '',
        calloutTimer: 0,
      };
    });

    inspectedGuardId = 1;
    renderGuardSelector();
    renderTransitionLogs();
    updatePauseButton();
    updateHUD();
    updateFSMDiagram();
  }

  // --- Guard FSM Logic ---
  function transitionGuard(guard, nextState, reason) {
    if (guard.state === nextState) return;
    const prev = guard.state;
    guard.prevState = prev;
    guard.lastTransitionEdge = `edge-${prev}-${nextState}`;
    guard.state = nextState;
    guard.stateTimer = 0;
    guard.lastTrigger = reason;
    guard.path = [];
    guard.pathRefreshTimer = 0;

    if (nextState === STATES.SUSPICIOUS) {
      guard.callout = '?';
      guard.calloutTimer = 1.4;
      sound.suspicious();
    } else if (nextState === STATES.CHASE) {
      guard.callout = '!';
      guard.calloutTimer = 1.6;
      guard.suspicion = 100;
      sound.chase();
    } else if (nextState === STATES.SEARCH) {
      guard.callout = '??';
      guard.calloutTimer = 1.4;
      guard.searchBaseAngle = guard.angle;
      sound.search();
    } else if (nextState === STATES.RETURN) {
      guard.callout = '...';
      guard.calloutTimer = 1.0;
    } else if (nextState === STATES.PATROL) {
      guard.suspicion = 0;
      guard.callout = '';
    }

    transitionLogs.unshift({
      time: elapsed.toFixed(1),
      guardId: guard.id,
      from: prev,
      to: nextState,
      reason,
    });
    if (transitionLogs.length > 24) transitionLogs.pop();
    renderTransitionLogs();
  }

  function canGuardSeePlayer(guard, cfg) {
    const dx = player.x - guard.x;
    const dy = player.y - guard.y;
    const dist = Math.hypot(dx, dy);
    if (dist > cfg.visionDist) return { visible: false, dist };

    const angleToPlayer = Math.atan2(dy, dx);
    const diff = Math.abs(normalizeAngle(angleToPlayer - guard.angle));
    if (diff > cfg.visionAngle * 0.5) return { visible: false, dist };

    const los = hasLineOfSight(guard.x, guard.y, player.x, player.y);
    return { visible: los, dist };
  }

  function moveAlongTarget(guard, targetX, targetY, speed, dt) {
    guard.pathRefreshTimer -= dt;
    if (guard.path.length === 0 || guard.pathRefreshTimer <= 0) {
      guard.path = findPath(guard.x, guard.y, targetX, targetY);
      guard.pathRefreshTimer = 0.35;
    }

    const wp = guard.path.length > 0 ? guard.path[0] : { x: targetX, y: targetY };
    const dx = wp.x - guard.x;
    const dy = wp.y - guard.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 6 && guard.path.length > 0) {
      guard.path.shift();
      return;
    }

    if (dist > 1) {
      const targetAngle = Math.atan2(dy, dx);
      const diff = normalizeAngle(targetAngle - guard.angle);
      guard.angle += Math.sign(diff) * Math.min(Math.abs(diff), 7.5 * dt);

      const step = Math.min(dist, speed * dt);
      const nx = guard.x + (dx / dist) * step;
      const ny = guard.y + (dy / dist) * step;
      if (!circleCollidesWall(nx, guard.y, guard.radius)) guard.x = nx;
      if (!circleCollidesWall(guard.x, ny, guard.radius)) guard.y = ny;
    }
  }

  function updateGuards(dt) {
    const cfg = DIFFICULTIES[difficulty];

    for (const g of guards) {
      g.stateTimer += dt;
      if (g.calloutTimer > 0) g.calloutTimer -= dt;

      const sight = canGuardSeePlayer(g, cfg);

      // Catch check
      const playerDist = Math.hypot(player.x - g.x, player.y - g.y);
      if (playerDist < player.radius + g.radius - 2) {
        triggerGameOver(false, `Guard #${g.id} intercepted you!`);
        return;
      }

      switch (g.state) {
        case STATES.PATROL: {
          if (sight.visible) {
            if (sight.dist < cfg.visionDist * 0.72) {
              transitionGuard(g, STATES.CHASE, 'Direct LOS');
            } else {
              g.targetPos = { x: player.x, y: player.y };
              g.suspicion = Math.min(100, g.suspicion + cfg.suspicionRate * dt);
              transitionGuard(g, STATES.SUSPICIOUS, 'Distant Glimpse');
            }
            break;
          }

          g.suspicion = Math.max(0, g.suspicion - 22 * dt);
          const wp = g.patrolPoints[g.patrolIndex];
          moveAlongTarget(g, wp.x, wp.y, cfg.guardSpeed, dt);
          if (Math.hypot(wp.x - g.x, wp.y - g.y) < 10) {
            g.patrolIndex = (g.patrolIndex + 1) % g.patrolPoints.length;
          }
          break;
        }

        case STATES.SUSPICIOUS: {
          if (sight.visible) {
            g.suspicion = Math.min(100, g.suspicion + cfg.suspicionRate * 1.35 * dt);
            g.targetPos = { x: player.x, y: player.y };
            if (g.suspicion >= 80 || sight.dist < cfg.visionDist * 0.65) {
              transitionGuard(g, STATES.CHASE, 'Confirmed LOS');
            }
            break;
          }

          const distToTarget = Math.hypot(g.targetPos.x - g.x, g.targetPos.y - g.y);
          if (distToTarget > 14) {
            moveAlongTarget(g, g.targetPos.x, g.targetPos.y, cfg.guardSpeed * 0.9, dt);
          } else {
            g.angle += Math.sin(g.stateTimer * 3.5) * 1.8 * dt;
          }

          if (g.stateTimer > 3.2) {
            g.suspicion = Math.max(0, g.suspicion - 40);
            transitionGuard(g, STATES.RETURN, 'Area Clear');
          }
          break;
        }

        case STATES.CHASE: {
          if (sight.visible) {
            g.targetPos = { x: player.x, y: player.y };
            g.lostLosTimer = 0;
          } else {
            g.lostLosTimer += dt;
          }

          moveAlongTarget(g, g.targetPos.x, g.targetPos.y, cfg.guardSpeed * cfg.chaseMult, dt);

          if (g.lostLosTimer > 1.7) {
            transitionGuard(g, STATES.SEARCH, 'Lost LOS');
          }
          break;
        }

        case STATES.SEARCH: {
          if (sight.visible) {
            transitionGuard(g, STATES.CHASE, 'Re-acquired LOS');
            break;
          }

          const distToLast = Math.hypot(g.targetPos.x - g.x, g.targetPos.y - g.y);
          if (distToLast > 12) {
            moveAlongTarget(g, g.targetPos.x, g.targetPos.y, cfg.guardSpeed * 1.05, dt);
          } else {
            // Sweeping 360 look-around
            g.angle = g.searchBaseAngle + Math.sin(g.stateTimer * 3.2) * 1.9;
          }

          if (g.stateTimer > 4.2) {
            transitionGuard(g, STATES.RETURN, 'Search Timeout');
          }
          break;
        }

        case STATES.RETURN: {
          if (sight.visible) {
            transitionGuard(g, STATES.CHASE, 'Spotted on Return');
            break;
          }

          // Nearest patrol waypoint
          const wp = g.patrolPoints[g.patrolIndex];
          moveAlongTarget(g, wp.x, wp.y, cfg.guardSpeed * 0.95, dt);
          if (Math.hypot(wp.x - g.x, wp.y - g.y) < 12) {
            transitionGuard(g, STATES.PATROL, 'Reached Post');
          }
          break;
        }
      }
    }
  }

  function emitNoise(x, y, radius) {
    noiseRings.push({ x, y, r: 8, maxR: radius, alpha: 0.9 });
    for (const g of guards) {
      const dist = Math.hypot(g.x - x, g.y - y);
      if (dist <= radius) {
        if (g.state === STATES.PATROL || g.state === STATES.RETURN) {
          g.targetPos = { x, y };
          g.suspicion = Math.min(95, g.suspicion + 45);
          transitionGuard(g, STATES.SUSPICIOUS, 'Heard Sprint');
        } else if (g.state === STATES.SUSPICIOUS || g.state === STATES.SEARCH) {
          g.targetPos = { x, y };
          g.stateTimer = 0;
        }
      }
    }
  }

  // --- Player & Auto-Pilot ---
  function getAutoPilotInput() {
    let target = null;
    if (extraction.unlocked) {
      target = extraction;
    } else {
      let bestDist = Infinity;
      for (const c of cores) {
        if (c.collected) continue;
        const d = Math.hypot(c.x - player.x, c.y - player.y);
        if (d < bestDist) {
          bestDist = d;
          target = c;
        }
      }
    }
    if (!target) return { vx: 0, vy: 0, sprint: false };

    const path = findPath(player.x, player.y, target.x, target.y);
    const wp = path.length > 0 ? path[0] : target;
    let dx = wp.x - player.x;
    let dy = wp.y - player.y;

    // Repel away from nearby chasing/close guards
    let nearestGuardDist = Infinity;
    for (const g of guards) {
      const gx = player.x - g.x;
      const gy = player.y - g.y;
      const gd = Math.hypot(gx, gy);
      if (gd < nearestGuardDist) nearestGuardDist = gd;
      if (gd < 135 && gd > 1) {
        const weight = ((135 - gd) / 135) * 1.4;
        dx += (gx / gd) * TILE * weight;
        dy += (gy / gd) * TILE * weight;
      }
    }

    const len = Math.hypot(dx, dy) || 1;
    const sprint = nearestGuardDist < 120 || nearestGuardDist > 210;
    return { vx: dx / len, vy: dy / len, sprint };
  }

  function updatePlayer(dt) {
    let vx = 0;
    let vy = 0;
    let wantsSprint = false;

    if (autoPilot) {
      const ai = getAutoPilotInput();
      vx = ai.vx;
      vy = ai.vy;
      wantsSprint = ai.sprint;
    } else {
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;
      wantsSprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    }

    const moving = vx !== 0 || vy !== 0;
    if (moving) {
      const len = Math.hypot(vx, vy);
      vx /= len;
      vy /= len;
      player.angle = Math.atan2(vy, vx);
    }

    player.sprinting = moving && wantsSprint && player.stamina > 8;
    if (player.sprinting) {
      player.stamina = Math.max(0, player.stamina - 34 * dt);
      stepNoiseCooldown -= dt;
      if (stepNoiseCooldown <= 0) {
        emitNoise(player.x, player.y, 155);
        sound.stepNoise();
        stepNoiseCooldown = 0.32;
      }
    } else {
      player.stamina = Math.min(100, player.stamina + 24 * dt);
    }

    if (moving) {
      const spd = player.speed * (player.sprinting ? player.sprintMult : 1);
      const nx = player.x + vx * spd * dt;
      const ny = player.y + vy * spd * dt;
      if (!circleCollidesWall(nx, player.y, player.radius)) player.x = nx;
      if (!circleCollidesWall(player.x, ny, player.radius)) player.y = ny;
    }

    // Collect Data Cores
    for (const c of cores) {
      c.pulse += dt * 4;
      if (!c.collected && Math.hypot(c.x - player.x, c.y - player.y) < player.radius + 14) {
        c.collected = true;
        sound.pickup();
        spawnParticles(c.x, c.y, '#38bdf8', 14);
        if (cores.every((item) => item.collected)) {
          extraction.unlocked = true;
          spawnParticles(extraction.x, extraction.y, '#22c55e', 20);
        }
      }
    }

    // Check Extraction Win
    if (
      extraction.unlocked &&
      Math.hypot(extraction.x - player.x, extraction.y - player.y) < extraction.radius + 6
    ) {
      sound.win();
      triggerGameOver(true, `All ${cores.length} data cores extracted in ${elapsed.toFixed(1)}s!`);
    }
  }

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 110;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
        color,
      });
    }
  }

  function updateEffects(dt) {
    for (let i = noiseRings.length - 1; i >= 0; i--) {
      const ring = noiseRings[i];
      ring.r += 240 * dt;
      ring.alpha = Math.max(0, 1 - ring.r / ring.maxR);
      if (ring.r >= ring.maxR) noiseRings.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function triggerGameOver(won, message) {
    gameOver = true;
    if (!won) sound.caught();
    overlay.classList.remove('d-none');
    overlayBadge.textContent = won ? 'EXTRACTED!' : 'BUSTED!';
    overlayBadge.className = `comic-badge mb-2 ${won ? 'badge-yellow' : 'badge-crimson'}`;
    overlayTitle.textContent = won ? 'HEIST COMPLETE' : 'DETECTED BY SECURITY';
    overlayDesc.textContent = message;
    updateHUD();
  }

  // --- Simulation Step ---
  function stepSimulation(dt) {
    if (gameOver) return;
    elapsed += dt;
    updatePlayer(dt);
    updateGuards(dt);
    updateEffects(dt);
    updateHUD();
    updateFSMDiagram();
  }

  // --- Rendering ---
  function drawArena() {
    ctx.fillStyle = '#08090c';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle floor grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * TILE, 0);
      ctx.lineTo(c * TILE, CANVAS_H);
      ctx.stroke();
    }
    for (let r = 0; r <= ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * TILE);
      ctx.lineTo(CANVAS_W, r * TILE);
      ctx.stroke();
    }

    // Walls with comic-noir shadow & border
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (ARENA_MAP[r][c] === 1) {
          const x = c * TILE;
          const y = r * TILE;
          ctx.fillStyle = '#181a22';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = '#2c3040';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);

          // Inner comic hatch
          ctx.fillStyle = 'rgba(250, 204, 21, 0.05)';
          ctx.fillRect(x + 4, y + 4, TILE - 8, 4);
        }
      }
    }

    // Extraction Zone
    ctx.save();
    ctx.beginPath();
    ctx.arc(extraction.x, extraction.y, extraction.radius, 0, Math.PI * 2);
    ctx.fillStyle = extraction.unlocked ? 'rgba(34, 197, 94, 0.24)' : 'rgba(113, 113, 122, 0.14)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = extraction.unlocked ? '#22c55e' : '#52525b';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = extraction.unlocked ? '#4ade80' : '#71717a';
    ctx.font = 'bold 9px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(extraction.unlocked ? 'EXIT' : 'LOCK', extraction.x, extraction.y + 3);
    ctx.restore();

    // Data Cores
    for (const c of cores) {
      if (c.collected) continue;
      const glow = 8 + Math.sin(c.pulse) * 3;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.pulse * 0.35);
      ctx.fillStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = glow;
      ctx.fillRect(-7, -7, 14, 14);
      ctx.strokeStyle = '#0a0a0c';
      ctx.lineWidth = 2;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }

    // Noise Rings
    for (const ring of noiseRings) {
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(250, 204, 21, ${ring.alpha * 0.75})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Guard Vision Cones (Raycasted)
    const cfg = DIFFICULTIES[difficulty];
    for (const g of guards) {
      const rays = 26;
      const startA = g.angle - cfg.visionAngle * 0.5;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      for (let i = 0; i <= rays; i++) {
        const a = startA + (cfg.visionAngle * i) / rays;
        const hit = castRay(g.x, g.y, a, cfg.visionDist);
        ctx.lineTo(hit.x, hit.y);
      }
      ctx.closePath();
      const color = STATE_COLORS[g.state];
      ctx.fillStyle =
        g.state === STATES.CHASE
          ? 'rgba(239, 68, 68, 0.24)'
          : g.state === STATES.SUSPICIOUS
          ? 'rgba(250, 204, 21, 0.2)'
          : 'rgba(56, 189, 248, 0.13)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.38;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Guards
    for (const g of guards) {
      const color = STATE_COLORS[g.state];
      const isInspected = g.id === inspectedGuardId;

      if (isInspected) {
        ctx.beginPath();
        ctx.arc(g.x, g.y, g.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.beginPath();
      ctx.arc(0, 0, g.radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#0a0a0c';
      ctx.stroke();

      // Visor direction
      ctx.fillStyle = '#0a0a0c';
      ctx.fillRect(3, -4, 7, 8);
      ctx.restore();

      // ID & Comic Callout
      ctx.fillStyle = '#0a0a0c';
      ctx.font = 'bold 9px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`G${g.id}`, g.x, g.y + 3);

      if (g.calloutTimer > 0 && g.callout) {
        ctx.fillStyle = color;
        ctx.font = 'bold 14px "Syne", sans-serif';
        ctx.fillText(g.callout, g.x, g.y - 18);
      }
    }

    // Player
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.angle);
    ctx.beginPath();
    ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
    ctx.fillStyle = player.sprinting ? '#facc15' : '#f4f4f5';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#0a0a0c';
    ctx.stroke();
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(4, -3, 6, 6);
    ctx.restore();

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2.5, p.y - 2.5, 5, 5);
    }
    ctx.globalAlpha = 1;
  }

  // --- UI & Telemetry Updates ---
  function updateHUD() {
    const collected = cores.filter((c) => c.collected).length;
    hudCores.textContent = `${collected} / ${cores.length}`;
    hudTime.textContent = `${elapsed.toFixed(1)}s`;
    hudStamina.style.width = `${Math.round(player.stamina)}%`;

    const hasChase = guards.some((g) => g.state === STATES.CHASE);
    const hasSearch = guards.some((g) => g.state === STATES.SEARCH || g.state === STATES.SUSPICIOUS);

    if (hasChase) {
      hudAlert.textContent = 'ALARM!';
      hudAlert.className = 'hud-val text-crimson';
    } else if (hasSearch) {
      hudAlert.textContent = 'CAUTION';
      hudAlert.className = 'hud-val text-yellow';
    } else {
      hudAlert.textContent = 'CLEAR';
      hudAlert.className = 'hud-val text-green';
    }

    if (gameOver) {
      hudStatusPill.textContent = extraction.unlocked ? 'COMPLETE' : 'BUSTED';
    } else if (paused) {
      hudStatusPill.textContent = 'PAUSED (STEP READY)';
    } else if (autoPilot) {
      hudStatusPill.textContent = 'AUTO-PILOT ACTIVE';
    } else if (extraction.unlocked) {
      hudStatusPill.textContent = 'REACH EXIT PAD!';
    } else {
      hudStatusPill.textContent = 'INFILTRATING';
    }
  }

  function updateFSMDiagram() {
    const g = guards.find((item) => item.id === inspectedGuardId) || guards[0];
    if (!g) return;

    inspectedGuardBadge.textContent = `GUARD #${g.id}`;
    teleState.textContent = g.state;
    teleState.style.color = STATE_COLORS[g.state];
    teleSuspicion.textContent = `${Math.round(g.suspicion)}%`;
    teleTimer.textContent = `${g.stateTimer.toFixed(1)}s`;
    teleTrigger.textContent = g.lastTrigger;

    document.querySelectorAll('.fsm-node').forEach((node) => {
      node.classList.toggle('active-node', node.dataset.state === g.state);
    });

    document.querySelectorAll('.fsm-edge').forEach((edge) => {
      const active = edge.id === g.lastTransitionEdge;
      edge.classList.toggle('active-edge', active);
      edge.setAttribute('marker-end', active ? 'url(#arrow-active)' : 'url(#arrow-dim)');
    });
  }

  function renderGuardSelector() {
    guardSelector.innerHTML = '';
    guards.forEach((g) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-noir btn-sm ${g.id === inspectedGuardId ? 'active' : ''}`;
      btn.textContent = `G#${g.id}`;
      btn.addEventListener('click', () => {
        inspectedGuardId = g.id;
        renderGuardSelector();
        updateFSMDiagram();
      });
      guardSelector.appendChild(btn);
    });
  }

  function renderTransitionLogs() {
    transitionLogEl.innerHTML = '';
    if (transitionLogs.length === 0) {
      const li = document.createElement('li');
      li.className = 'text-muted-noir small';
      li.textContent = 'No state transitions yet. Move or Sprint (Shift) to trigger AI!';
      transitionLogEl.appendChild(li);
      return;
    }

    transitionLogs.forEach((entry) => {
      const li = document.createElement('li');
      const cls =
        entry.to === STATES.CHASE
          ? 'log-chase'
          : entry.to === STATES.SEARCH
          ? 'log-search'
          : entry.to === STATES.RETURN
          ? 'log-return'
          : entry.to === STATES.PATROL
          ? 'log-patrol'
          : '';
      li.className = `log-entry ${cls}`;
      li.textContent = `[${entry.time}s] G${entry.guardId}: ${entry.from} → ${entry.to} (${entry.reason})`;
      transitionLogEl.appendChild(li);
    });
  }

  function updatePauseButton() {
    btnPause.textContent = paused ? '▶ RESUME' : '⏸ PAUSE';
    btnPause.classList.toggle('is-toggled', paused);
  }

  // --- Event Listeners ---
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Space') {
      paused = !paused;
      updatePauseButton();
      updateHUD();
      return;
    }
    if (e.code === 'KeyM') {
      btnMute.click();
      return;
    }
    keys.add(e.code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    let clicked = null;
    let best = 36;
    for (const g of guards) {
      const d = Math.hypot(g.x - mx, g.y - my);
      if (d < best) {
        best = d;
        clicked = g;
      }
    }
    if (clicked) {
      inspectedGuardId = clicked.id;
      renderGuardSelector();
      updateFSMDiagram();
    }
  });

  btnReset.addEventListener('click', initGame);
  btnOverlayRestart.addEventListener('click', initGame);

  btnPause.addEventListener('click', () => {
    paused = !paused;
    updatePauseButton();
    updateHUD();
  });

  btnStep.addEventListener('click', () => {
    if (!paused) {
      paused = true;
      updatePauseButton();
    }
    stepSimulation(1 / 30);
    drawArena();
  });

  btnAutopilot.addEventListener('click', () => {
    autoPilot = !autoPilot;
    btnAutopilot.classList.toggle('is-toggled', autoPilot);
    btnAutopilot.textContent = autoPilot ? '🤖 AUTO: ON' : '🤖 AUTO-PILOT';
    updateHUD();
  });

  btnMute.addEventListener('click', () => {
    sound.muted = !sound.muted;
    muteIcon.textContent = sound.muted ? '🔇' : '🔊';
    muteLabel.textContent = sound.muted ? 'MUTED' : 'SFX ON';
  });

  diffButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      diffButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      difficulty = btn.dataset.difficulty;
      initGame();
    });
  });

  // --- Main Loop ---
  function gameLoop(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const dt = Math.min(0.05, (timestamp - lastFrameTime) / 1000);
    lastFrameTime = timestamp;

    if (!paused) {
      stepSimulation(dt);
    }
    drawArena();
    requestAnimationFrame(gameLoop);
  }

  initGame();
  requestAnimationFrame(gameLoop);
})();
