const COLS = 20;
const ROWS = 4;

const SOLID_TILES = new Set(["#", "?", "P"]);
const GRAVITY = 15.0; // tiles / s^2
const JUMP_VY = -7.3; // tiles / s
const ACTOR_W = 0.72;
const ACTOR_H = 1.0;

function isSolid(grid, r, c) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
  return SOLID_TILES.has(grid[r]?.[c]);
}

function findTile(grid, ch) {
  for (let r = ROWS - 1; r >= 0; r--) {
    for (let c = 0; c < COLS; c++) {
      if (grid[r]?.[c] === ch) return { r, c };
    }
  }
  return null;
}

function overlapsSolid(grid, x, y, w, h) {
  const c0 = Math.max(0, Math.floor(x + 0.02));
  const c1 = Math.min(COLS - 1, Math.floor(x + w - 0.02));
  const r0 = Math.max(0, Math.floor(y + 0.02));
  const r1 = Math.min(ROWS - 1, Math.floor(y + h - 0.02));
  const hits = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (isSolid(grid, r, c)) hits.push({ r, c, ch: grid[r][c] });
    }
  }
  return hits;
}

export class StageWorld {
  constructor() {
    this.actors = new Map(); // address -> actor state
    this.coins = 0;
    this.oneUps = 0;
    this.collectedCoins = new Map(); // "r,c" -> respawnAtMs
    this.bumpedBlocks = new Map(); // "r,c" -> untilMs
    this.flagCooldown = new Map(); // "addr:r,c" -> untilMs
    this.popups = []; // { x, y, text, color, untilMs }
  }

  syncActors(agentList) {
    const alive = new Set(agentList.map((a) => a.address));
    for (const addr of [...this.actors.keys()]) {
      if (!alive.has(addr)) this.actors.delete(addr);
    }
    agentList.forEach((a, idx) => {
      if (!this.actors.has(a.address)) {
        const startX = Math.min(COLS - 1.5, 1.0 + idx * 2.4);
        this.actors.set(a.address, {
          address: a.address,
          x: startX,
          y: ROWS - ACTOR_H,
          vx: idx % 2 === 0 ? 1.45 : -1.45,
          vy: 0,
          facing: idx % 2 === 0 ? 1 : -1,
          grounded: true,
          jumpCooldown: 0,
          idleTimer: 0,
          animPhase: 0,
          homeX: startX,
          status: a.status,
        });
      } else {
        this.actors.get(a.address).status = a.status;
      }
    });
  }

  step(agentList, grid, dtSec, nowMs) {
    this.syncActors(agentList);

    for (const [k, until] of this.collectedCoins) {
      if (nowMs >= until) this.collectedCoins.delete(k);
    }
    for (const [k, until] of this.bumpedBlocks) {
      if (nowMs >= until) this.bumpedBlocks.delete(k);
    }
    for (const [k, until] of this.flagCooldown) {
      if (nowMs >= until) this.flagCooldown.delete(k);
    }
    this.popups = this.popups.filter((p) => nowMs < p.untilMs);

    const goal = findTile(grid, "G");
    const qBlock = findTile(grid, "?");

    for (const actor of this.actors.values()) {
      actor.jumpCooldown = Math.max(0, actor.jumpCooldown - dtSec);
      const st = actor.status;

      // 1. Decide horizontal velocity & jump intent from agent status
      if (st === "working") {
        const speed = 1.45;
        if (Math.abs(actor.vx) < 0.3) actor.vx = actor.facing * speed;
        else actor.vx = Math.sign(actor.vx) * speed;

        // Look ahead 0.35..0.65 tiles for obstacle or overhead ?/coin to jump
        if (actor.grounded && actor.jumpCooldown <= 0) {
          const dir = Math.sign(actor.vx);
          const nearCol = Math.floor(dir > 0 ? actor.x + ACTOR_W + 0.35 : actor.x - 0.35);
          const farCol = Math.floor(dir > 0 ? actor.x + ACTOR_W + 0.65 : actor.x - 0.65);
          const footRow = Math.min(ROWS - 1, Math.floor(actor.y + ACTOR_H - 0.1));
          const aboveRow = Math.max(0, footRow - 2);
          const myCol = Math.floor(actor.x + ACTOR_W * 0.5);
          const aheadSolid = isSolid(grid, footRow, nearCol) || isSolid(grid, footRow, farCol);
          const overheadTarget =
            grid[aboveRow]?.[myCol] === "?" ||
            grid[aboveRow]?.[myCol] === "C" ||
            grid[Math.max(0, footRow - 1)]?.[myCol] === "C";
          if (aheadSolid || (overheadTarget && Math.random() < 0.35)) {
            actor.vy = JUMP_VY;
            actor.grounded = false;
            actor.jumpCooldown = 0.7;
          }
        }
      } else if (st === "blocked") {
        // Move toward nearest '?' block if present, then jump urgently
        if (qBlock) {
          const targetX = qBlock.c + 0.15;
          const dx = targetX - actor.x;
          if (Math.abs(dx) > 0.25) {
            actor.vx = Math.sign(dx) * 1.2;
            actor.facing = Math.sign(dx);
          } else {
            actor.vx = 0;
          }
        } else {
          actor.vx = 0;
        }
        if (actor.grounded && actor.jumpCooldown <= 0) {
          actor.vy = -5.6;
          actor.grounded = false;
          actor.jumpCooldown = 0.7;
        }
      } else if (st === "done") {
        const targetX = goal ? Math.max(0.4, goal.c - 0.8) : COLS - 2.2;
        const dx = targetX - actor.x;
        if (Math.abs(dx) > 0.25) {
          actor.vx = Math.sign(dx) * 1.35;
          actor.facing = Math.sign(dx);
          if (actor.grounded && actor.jumpCooldown <= 0) {
            const probeCol = Math.floor(actor.vx > 0 ? actor.x + ACTOR_W + 0.35 : actor.x - 0.35);
            const footRow = Math.min(ROWS - 1, Math.floor(actor.y + ACTOR_H - 0.1));
            if (isSolid(grid, footRow, probeCol)) {
              actor.vy = JUMP_VY;
              actor.grounded = false;
              actor.jumpCooldown = 0.7;
            }
          }
        } else {
          actor.vx = 0;
          if (actor.grounded && actor.jumpCooldown <= 0) {
            actor.vy = -4.8;
            actor.grounded = false;
            actor.jumpCooldown = 1.0;
          }
        }
      } else {
        // idle: gentle pace near homeX
        actor.idleTimer += dtSec;
        const offset = actor.x - actor.homeX;
        if (Math.abs(offset) > 1.2) {
          actor.vx = -Math.sign(offset) * 0.4;
        } else if (Math.abs(actor.vx) < 0.15) {
          actor.vx = Math.sin(actor.idleTimer) >= 0 ? 0.38 : -0.38;
        } else {
          actor.vx = Math.sign(actor.vx) * 0.38;
        }
      }

      if (actor.vx !== 0) actor.facing = actor.vx > 0 ? 1 : -1;

      // 2. Horizontal Move + X-Axis Collision
      actor.x += actor.vx * dtSec;
      if (actor.x < 0.15) {
        actor.x = 0.15;
        actor.vx = Math.abs(actor.vx) || 1.5;
      } else if (actor.x + ACTOR_W > COLS - 0.15) {
        actor.x = COLS - 0.15 - ACTOR_W;
        actor.vx = -(Math.abs(actor.vx) || 1.5);
      }

      const xHits = overlapsSolid(grid, actor.x, actor.y, ACTOR_W, ACTOR_H);
      if (xHits.length > 0) {
        for (const hit of xHits) {
          if (actor.vx > 0) {
            actor.x = hit.c - ACTOR_W;
          } else if (actor.vx < 0) {
            actor.x = hit.c + 1;
          }
        }
        const canHop = xHits.every((hit) => !isSolid(grid, hit.r - 1, hit.c));
        if (actor.grounded && actor.jumpCooldown <= 0 && canHop && (st === "working" || st === "done")) {
          actor.vy = JUMP_VY;
          actor.grounded = false;
          actor.jumpCooldown = 0.5;
        } else if (!actor.grounded && actor.vy < 0 && canHop && (st === "working" || st === "done")) {
          // Rising near obstacle lip: keep moving forward until clearing top edge.
        } else {
          actor.vx = -actor.vx;
        }
      }

      // 3. Vertical Gravity + Y-Axis Collision
      actor.vy = Math.min(14.0, actor.vy + GRAVITY * dtSec);
      actor.y += actor.vy * dtSec;
      actor.grounded = false;

      if (actor.y < 0) {
        actor.y = 0;
        if (actor.vy < 0) actor.vy = 0;
      }
      if (actor.y + ACTOR_H >= ROWS) {
        actor.y = ROWS - ACTOR_H;
        actor.vy = 0;
        actor.grounded = true;
      }

      const yHits = overlapsSolid(grid, actor.x, actor.y, ACTOR_W, ACTOR_H);
      if (yHits.length > 0) {
        for (const hit of yHits) {
          if (actor.vy >= 0) {
            // Land on top of brick / ? / pipe
            actor.y = hit.r - ACTOR_H;
            actor.vy = 0;
            actor.grounded = true;
          } else if (actor.vy < 0) {
            // Head-bump bottom of brick / ? block
            actor.y = hit.r + 1;
            actor.vy = 1.2;
            const key = `${hit.r},${hit.c}`;
            if (hit.ch === "?" && !this.bumpedBlocks.has(key)) {
              this.bumpedBlocks.set(key, nowMs + 1400);
              this.coins += 1;
              this.popups.push({
                x: hit.c + 0.25,
                y: Math.max(0, hit.r - 0.6),
                text: "+1",
                color: "#ffde59",
                untilMs: nowMs + 900,
              });
            } else if (hit.ch === "#" && !this.bumpedBlocks.has(key)) {
              this.bumpedBlocks.set(key, nowMs + 350);
            }
          }
        }
      }

      // 4. Trigger overlaps (Coins & Goal Flag)
      const c0 = Math.max(0, Math.floor(actor.x));
      const c1 = Math.min(COLS - 1, Math.floor(actor.x + ACTOR_W));
      const r0 = Math.max(0, Math.floor(actor.y));
      const r1 = Math.min(ROWS - 1, Math.floor(actor.y + ACTOR_H));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const ch = grid[r]?.[c];
          if (ch === "C") {
            const key = `${r},${c}`;
            if (!this.collectedCoins.has(key)) {
              this.collectedCoins.set(key, nowMs + 6000);
              this.coins += 1;
              this.popups.push({
                x: c + 0.25,
                y: Math.max(0, r - 0.4),
                text: "+1",
                color: "#ffde59",
                untilMs: nowMs + 850,
              });
            }
          } else if (ch === "G") {
            const fk = `${actor.address}:${r},${c}`;
            if (!this.flagCooldown.has(fk)) {
              this.flagCooldown.set(fk, nowMs + 5000);
              this.oneUps += 1;
              actor.clearUntil = nowMs + 2200;
              if (actor.grounded) {
                actor.vy = -5.8;
                actor.grounded = false;
              }
              this.popups.push({
                x: Math.max(0.2, c - 1.4),
                y: Math.max(0.1, r - 1.1),
                text: "過關 +1UP!",
                color: "#4cd964",
                untilMs: nowMs + 2000,
              });
            }
          }
        }
      }

      if (actor.grounded && Math.abs(actor.vx) > 0.05) {
        actor.animPhase = (actor.animPhase ?? 0) + Math.abs(actor.vx) * dtSec * 6.5;
      } else {
        actor.animPhase = 0;
      }
    }
  }
}
