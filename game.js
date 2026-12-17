(() => {
  "use strict";

  // === CONFIG & CONSTANTS ===
  const VIRTUAL_WIDTH = 960;
  const VIRTUAL_HEIGHT = 540;
  const CEILING_Y = 74;
  const FLOOR_Y = 466;
  const TUNNEL_HEIGHT = FLOOR_Y - CEILING_Y;

  const FIXED_DT = 1 / 60;
  const BASE_SPEED = 360; // px/sec
  const MAX_SPEED = 780;
  const SPEED_ACCEL = 8.5; // px/sec^2 gradual ramp

  const GRAVITY_ACCEL = 4200; // px/sec^2
  const FLIP_IMPULSE = 230; // initial boost toward target surface
  const SHIELD_DURATION = 5.0; // seconds

  const HIGH_SCORE_KEY = "gravityFlipRunner_highScore";
  const MUTE_KEY = "gravityFlipRunner_muted";

  const COLORS = {
    bgNavy: "#050814",
    cyan: "#00f5ff",
    magenta: "#ff2e97",
    yellow: "#ffd447",
    white: "#eef8ff",
    railGlow: "#1592ff",
  };

  function safeStorageGet(key, fallback) {
    try {
      const val = window.localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  // === AUDIO ===
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = safeStorageGet(MUTE_KEY, "false") === "true";
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      safeStorageSet(MUTE_KEY, this.muted);
      return this.muted;
    }

    playFlip(goingUp) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      const startFreq = goingUp ? 280 : 540;
      const endFreq = goingUp ? 640 : 240;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    playCollect(isShield) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const freqs = isShield ? [523.25, 659.25, 783.99, 1046.5] : [660, 990];

      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + idx * 0.045;
        osc.type = isShield ? "sine" : "triangle";
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(isShield ? 0.14 : 0.11, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.17);
      });
    }

    playShieldDeflect() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.16);

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    }

    playDeath() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;

      // Low sub drop
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.38);
      oscGain.gain.setValueAtTime(0.22, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.42);

      // Filtered noise burst
      const bufferSize = Math.floor(ctx.sampleRate * 0.28);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1200, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.28);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.24, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);
    }
  }

  // === PARTICLE SYSTEM ===
  class ParticleSystem {
    constructor() {
      this.particles = [];
      this.popups = [];
    }

    reset() {
      this.particles.length = 0;
      this.popups.length = 0;
    }

    spawn(x, y, vx, vy, color, size, life, glow = true) {
      if (this.particles.length > 260) {
        this.particles.shift();
      }
      this.particles.push({
        x,
        y,
        vx,
        vy,
        color,
        size,
        life,
        maxLife: life,
        glow,
      });
    }

    emitTrail(x, y, worldSpeed, color) {
      this.spawn(
        x - 10 + (Math.random() - 0.5) * 6,
        y + (Math.random() - 0.5) * 12,
        -worldSpeed * (0.45 + Math.random() * 0.25),
        (Math.random() - 0.5) * 45,
        color,
        2.5 + Math.random() * 3.2,
        0.22 + Math.random() * 0.16
      );
    }

    emitBurst(x, y, color, count = 14, speed = 200) {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const mag = speed * (0.35 + Math.random() * 0.85);
        this.spawn(
          x,
          y,
          Math.cos(angle) * mag,
          Math.sin(angle) * mag,
          color,
          2.5 + Math.random() * 4,
          0.28 + Math.random() * 0.32
        );
      }
    }

    emitFlipSparks(x, y, gravityDir) {
      for (let i = 0; i < 10; i++) {
        this.spawn(
          x + (Math.random() - 0.5) * 16,
          y,
          -90 - Math.random() * 140,
          -gravityDir * (60 + Math.random() * 140),
          COLORS.cyan,
          2 + Math.random() * 3,
          0.22 + Math.random() * 0.16
        );
      }
    }

    addPopup(x, y, text, color) {
      this.popups.push({
        x,
        y,
        text,
        color,
        life: 0.75,
        maxLife: 0.75,
      });
    }

    update(dt, worldSpeed) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
        }
      }

      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.y -= 42 * dt;
        pop.x -= worldSpeed * 0.18 * dt;
        pop.life -= dt;
        if (pop.life <= 0) {
          this.popups.splice(i, 1);
        }
      }
    }

    draw(ctx) {
      ctx.save();
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.glow) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
        } else {
          ctx.shadowBlur = 0;
        }
        const r = p.size * (0.4 + 0.6 * alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.shadowBlur = 0;
      ctx.font = "800 15px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      for (let i = 0; i < this.popups.length; i++) {
        const pop = this.popups[i];
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.restore();
    }
  }

  // === PLAYER ===
  class Player {
    constructor() {
      this.x = 180;
      this.size = 30;
      this.reset();
    }

    reset() {
      this.y = FLOOR_Y - this.size / 2;
      this.vy = 0;
      // gravityDir: +1 pulls player down to the floor, -1 pulls player up to the ceiling
      this.gravityDir = 1;
      this.grounded = true;

      // Visual squash & stretch and flip rotation progress
      this.scaleX = 1;
      this.scaleY = 1;
      this.visualFlip = 1; // +1 upright on floor, -1 inverted on ceiling
      this.runCycle = 0;
      this.shieldTime = 0;
      this.trailTimer = 0;
      this.alive = true;
    }

    flip(particles, audio) {
      if (!this.alive) return;

      // Invert gravity direction and apply an immediate impulse toward the opposite surface
      this.gravityDir *= -1;
      this.grounded = false;
      this.vy = this.gravityDir * FLIP_IMPULSE;

      // Squash horizontally and stretch vertically at the moment of launch
      this.scaleX = 0.7;
      this.scaleY = 1.36;

      particles.emitFlipSparks(this.x, this.y, this.gravityDir);
      audio.playFlip(this.gravityDir < 0);
    }

    activateShield() {
      this.shieldTime = SHIELD_DURATION;
    }

    getBounds() {
      // Slightly forgiving hitbox inset for fair near-misses
      const half = this.size * 0.41;
      return {
        left: this.x - half,
        right: this.x + half,
        top: this.y - half,
        bottom: this.y + half,
      };
    }

    update(dt, worldSpeed, particles) {
      if (!this.alive) return;

      if (this.shieldTime > 0) {
        this.shieldTime = Math.max(0, this.shieldTime - dt);
      }

      // Integrate vertical velocity under current gravity direction (+1 down, -1 up)
      this.vy += this.gravityDir * GRAVITY_ACCEL * dt;
      this.y += this.vy * dt;

      const halfSize = this.size / 2;
      const minY = CEILING_Y + halfSize;
      const maxY = FLOOR_Y - halfSize;

      // Clamp to ceiling or floor and trigger landing squash when impact occurs
      if (this.gravityDir > 0 && this.y >= maxY) {
        if (!this.grounded && Math.abs(this.vy) > 120) {
          this.scaleX = 1.34;
          this.scaleY = 0.68;
          particles.emitBurst(this.x, FLOOR_Y - 2, COLORS.cyan, 6, 95);
        }
        this.y = maxY;
        this.vy = 0;
        this.grounded = true;
      } else if (this.gravityDir < 0 && this.y <= minY) {
        if (!this.grounded && Math.abs(this.vy) > 120) {
          this.scaleX = 1.34;
          this.scaleY = 0.68;
          particles.emitBurst(this.x, CEILING_Y + 2, COLORS.cyan, 6, 95);
        }
        this.y = minY;
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }

      // Smoothly relax squash & stretch back to (1, 1) and interpolate flip orientation
      this.scaleX += (1 - this.scaleX) * 0.22;
      this.scaleY += (1 - this.scaleY) * 0.22;
      this.visualFlip += (this.gravityDir - this.visualFlip) * 0.26;
      this.runCycle += dt * (worldSpeed * 0.032);

      // Emit glowing trail behind the runner
      this.trailTimer += dt;
      if (this.trailTimer >= 0.02) {
        this.trailTimer = 0;
        const trailColor = this.shieldTime > 0 ? COLORS.yellow : COLORS.cyan;
        particles.emitTrail(this.x - halfSize, this.y, worldSpeed, trailColor);
      }
    }

    draw(ctx, time) {
      if (!this.alive) return;

      ctx.save();
      ctx.translate(this.x, this.y);

      // Shield aura when active (flashes below 1.2s remaining)
      if (this.shieldTime > 0) {
        const blink = this.shieldTime > 1.2 || Math.floor(time * 14) % 2 === 0;
        if (blink) {
          ctx.save();
          ctx.strokeStyle = COLORS.yellow;
          ctx.lineWidth = 2.5;
          ctx.shadowColor = COLORS.yellow;
          ctx.shadowBlur = 16;
          ctx.beginPath();
          ctx.arc(0, 0, this.size * 0.88 + Math.sin(time * 10) * 1.5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.globalAlpha = 0.14;
          ctx.fillStyle = COLORS.yellow;
          ctx.fill();
          ctx.restore();
        }
      }

      // Slight forward lean while running + squash/stretch + vertical flip
      const bob = this.grounded ? Math.sin(this.runCycle) * 1.4 : 0;
      ctx.translate(0, bob);
      ctx.scale(this.scaleX, this.scaleY * (Math.abs(this.visualFlip) < 0.15 ? 0.15 : this.visualFlip));

      const s = this.size;
      const half = s / 2;

      // Outer neon chassis
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 18;
      ctx.fillStyle = "#0b2242";
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2.5;

      this.roundRect(ctx, -half, -half, s, s, 7);
      ctx.fill();
      ctx.stroke();

      // Inner glowing core
      ctx.shadowBlur = 10;
      ctx.fillStyle = COLORS.cyan;
      this.roundRect(ctx, -half + 6, -half + 6, s - 12, s - 12, 4);
      ctx.fill();

      // Forward cyber visor
      ctx.shadowColor = COLORS.magenta;
      ctx.fillStyle = COLORS.magenta;
      ctx.fillRect(2, -4, 9, 5);

      // Animated thruster feet indicator on bottom edge
      const stride = Math.sin(this.runCycle) * 4;
      ctx.fillStyle = COLORS.white;
      ctx.fillRect(-7 + stride, half - 3, 6, 3);
      ctx.fillRect(2 - stride, half - 3, 6, 3);

      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  // === OBSTACLE MANAGER ===
  class ObstacleManager {
    constructor() {
      this.obstacles = [];
      this.orbs = [];
      this.nextSpawnX = VIRTUAL_WIDTH + 120;
      this.lastSafeSide = "floor";
      this.patternCount = 0;
    }

    reset() {
      this.obstacles.length = 0;
      this.orbs.length = 0;
      this.nextSpawnX = VIRTUAL_WIDTH + 140;
      this.lastSafeSide = "floor";
      this.patternCount = 0;
    }

    // Approximate time required to cross the tunnel during one gravity flip (~0.36s)
    getMinFlipDistance(worldSpeed) {
      const flipTime = 0.36;
      return worldSpeed * flipTime * 1.48 + 75;
    }

    spawnPattern(worldSpeed) {
      this.patternCount += 1;
      const x = this.nextSpawnX;
      const minGap = this.getMinFlipDistance(worldSpeed);
      const difficulty = Math.min(1, (worldSpeed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED));

      // Unlock obstacle variety smoothly as speed increases
      const choices = ["singleSpike", "alternatingSpikes", "orbArc"];
      if (this.patternCount >= 2) choices.push("laserHalf");
      if (this.patternCount >= 3) choices.push("movingBlock");
      if (difficulty > 0.25) choices.push("doubleWave", "laserPair");

      const pattern = choices[Math.floor(Math.random() * choices.length)];
      let consumedWidth = 0;

      if (pattern === "singleSpike") {
        const side = Math.random() < 0.5 ? "floor" : "ceiling";
        const count = Math.random() < 0.45 + difficulty * 0.35 ? 2 : 1;
        const w = count * 30;
        this.addSpike(x, side, count);
        this.spawnOrbLine(x + w * 0.5, side === "floor" ? CEILING_Y + 48 : FLOOR_Y - 48, 2, 34);
        this.lastSafeSide = side === "floor" ? "ceiling" : "floor";
        consumedWidth = w + minGap;
      } else if (pattern === "alternatingSpikes") {
        const firstSide = this.lastSafeSide === "floor" ? "floor" : "ceiling";
        const secondSide = firstSide === "floor" ? "ceiling" : "floor";
        const c1 = 2;
        const c2 = difficulty > 0.4 ? 3 : 2;
        const stepGap = minGap * 1.05;

        this.addSpike(x, firstSide, c1);
        this.addOrb(x + c1 * 15, firstSide === "floor" ? CEILING_Y + 54 : FLOOR_Y - 54);
        this.addSpike(x + c1 * 30 + stepGap, secondSide, c2);
        this.addOrb(x + c1 * 30 + stepGap + c2 * 15, secondSide === "floor" ? CEILING_Y + 54 : FLOOR_Y - 54);

        this.lastSafeSide = firstSide;
        consumedWidth = c1 * 30 + stepGap + c2 * 30 + minGap;
      } else if (pattern === "movingBlock") {
        const w = 36;
        const h = 58;
        const amp = (TUNNEL_HEIGHT - h - 96) * 0.5;
        const centerY = (CEILING_Y + FLOOR_Y) * 0.5;
        this.obstacles.push({
          type: "movingBlock",
          x,
          y: centerY - h / 2,
          baseY: centerY - h / 2,
          w,
          h,
          amp,
          freq: 2.2 + difficulty * 1.3,
          phase: Math.random() * Math.PI * 2,
        });
        // Safe reward orbs above or below the oscillation extremes
        const orbY = Math.random() < 0.5 ? CEILING_Y + 36 : FLOOR_Y - 36;
        this.spawnOrbLine(x + w / 2 - 20, orbY, 2, 40);
        consumedWidth = w + minGap * 1.15;
      } else if (pattern === "laserHalf") {
        // Partial laser gate leaving at least half the tunnel open
        const side = Math.random() < 0.5 ? "floor" : "ceiling";
        const beamHeight = TUNNEL_HEIGHT * (0.48 + difficulty * 0.08);
        const w = 22;
        this.obstacles.push({
          type: "laserGate",
          x,
          y: side === "floor" ? FLOOR_Y - beamHeight : CEILING_Y,
          w,
          h: beamHeight,
          side,
          pulsing: false,
          phase: Math.random() * Math.PI * 2,
        });
        const safeY = side === "floor" ? CEILING_Y + 46 : FLOOR_Y - 46;
        this.spawnOrbLine(x - 10, safeY, 2, 32);
        this.lastSafeSide = side === "floor" ? "ceiling" : "floor";
        consumedWidth = w + minGap;
      } else if (pattern === "laserPair") {
        // Two staggered laser gates forcing a crisp flip-back
        const firstSide = this.lastSafeSide === "floor" ? "floor" : "ceiling";
        const secondSide = firstSide === "floor" ? "ceiling" : "floor";
        const beamH = TUNNEL_HEIGHT * 0.5;
        const w = 22;
        const step = minGap * 1.12;

        this.obstacles.push({
          type: "laserGate",
          x,
          y: firstSide === "floor" ? FLOOR_Y - beamH : CEILING_Y,
          w,
          h: beamH,
          side: firstSide,
          phase: 0,
        });
        this.addOrb(x + w / 2, firstSide === "floor" ? CEILING_Y + 48 : FLOOR_Y - 48);

        this.obstacles.push({
          type: "laserGate",
          x: x + w + step,
          y: secondSide === "floor" ? FLOOR_Y - beamH : CEILING_Y,
          w,
          h: beamH,
          side: secondSide,
          phase: 1.4,
        });
        this.addOrb(x + w + step + w / 2, secondSide === "floor" ? CEILING_Y + 48 : FLOOR_Y - 48);

        this.lastSafeSide = firstSide;
        consumedWidth = w * 2 + step + minGap;
      } else if (pattern === "doubleWave") {
        // Spike followed by a moving block with full reaction gap
        const side = Math.random() < 0.5 ? "floor" : "ceiling";
        this.addSpike(x, side, 2);
        const gap = minGap * 1.08;
        const bx = x + 60 + gap;
        const bh = 54;
        const centerY = (CEILING_Y + FLOOR_Y) * 0.5;
        this.obstacles.push({
          type: "movingBlock",
          x: bx,
          y: centerY - bh / 2,
          baseY: centerY - bh / 2,
          w: 36,
          h: bh,
          amp: (TUNNEL_HEIGHT - bh - 104) * 0.5,
          freq: 2.4 + difficulty * 1.2,
          phase: Math.random() * Math.PI * 2,
        });
        consumedWidth = 60 + gap + 36 + minGap;
      } else {
        // Orb arc corridor with a small safe floor/ceiling spike
        const side = Math.random() < 0.5 ? "floor" : "ceiling";
        this.addSpike(x + 90, side, 1);
        const safeY = side === "floor" ? CEILING_Y + 52 : FLOOR_Y - 52;
        this.spawnOrbLine(x + 30, safeY, 4, 34);
        consumedWidth = 120 + minGap;
      }

      // Guarantee extra breathing room at start
      this.nextSpawnX = x + consumedWidth + (40 + Math.random() * 55);
    }

    addSpike(x, side, count) {
      const unitW = 30;
      const h = 34;
      this.obstacles.push({
        type: "spike",
        x,
        y: side === "floor" ? FLOOR_Y - h : CEILING_Y,
        w: unitW * count,
        h,
        side,
        count,
      });
    }

    addOrb(x, y, forceShield = false) {
      const isShield = forceShield || Math.random() < 0.085;
      this.orbs.push({
        x,
        y,
        r: isShield ? 13 : 10,
        isShield,
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    spawnOrbLine(startX, y, count, spacing) {
      for (let i = 0; i < count; i++) {
        this.addOrb(startX + i * spacing, y, false);
      }
    }

    update(dt, worldSpeed, time) {
      this.nextSpawnX -= worldSpeed * dt;
      while (this.nextSpawnX < VIRTUAL_WIDTH + 220) {
        this.spawnPattern(worldSpeed);
      }

      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        obs.x -= worldSpeed * dt;

        if (obs.type === "movingBlock") {
          obs.y = obs.baseY + Math.sin(time * obs.freq + obs.phase) * obs.amp;
        }

        if (obs.x + obs.w < -80 || obs.destroyed) {
          this.obstacles.splice(i, 1);
        }
      }

      for (let i = this.orbs.length - 1; i >= 0; i--) {
        const orb = this.orbs[i];
        orb.x -= worldSpeed * dt;
        if (orb.collected || orb.x + orb.r < -40) {
          this.orbs.splice(i, 1);
        }
      }
    }

    checkCollisions(player, particles, audio, onOrbCollected, onShieldDeflect, onDeath) {
      const pb = player.getBounds();

      // Check collectible orbs
      for (let i = 0; i < this.orbs.length; i++) {
        const orb = this.orbs[i];
        if (orb.collected) continue;
        const dx = player.x - orb.x;
        const dy = player.y - orb.y;
        const hitDist = player.size * 0.55 + orb.r;
        if (dx * dx + dy * dy <= hitDist * hitDist) {
          orb.collected = true;
          if (orb.isShield) {
            player.activateShield();
            particles.emitBurst(orb.x, orb.y, COLORS.yellow, 18, 220);
            particles.addPopup(orb.x, orb.y - 12, "SHIELD 5s!", COLORS.yellow);
            audio.playCollect(true);
            onOrbCollected(50);
          } else {
            particles.emitBurst(orb.x, orb.y, COLORS.cyan, 10, 150);
            particles.addPopup(orb.x, orb.y - 10, "+25", COLORS.cyan);
            audio.playCollect(false);
            onOrbCollected(25);
          }
        }
      }

      // Check hazard obstacles
      for (let i = 0; i < this.obstacles.length; i++) {
        const obs = this.obstacles[i];
        if (obs.destroyed) continue;

        let hb;
        if (obs.type === "spike") {
          hb = {
            left: obs.x + 6,
            right: obs.x + obs.w - 6,
            top: obs.side === "floor" ? obs.y + 8 : obs.y,
            bottom: obs.side === "floor" ? obs.y + obs.h : obs.y + obs.h - 8,
          };
        } else if (obs.type === "laserGate") {
          hb = {
            left: obs.x + 5,
            right: obs.x + obs.w - 5,
            top: obs.y + 4,
            bottom: obs.y + obs.h - 4,
          };
        } else {
          hb = {
            left: obs.x + 3,
            right: obs.x + obs.w - 3,
            top: obs.y + 3,
            bottom: obs.y + obs.h - 3,
          };
        }

        const overlaps =
          pb.left < hb.right &&
          pb.right > hb.left &&
          pb.top < hb.bottom &&
          pb.bottom > hb.top;

        if (overlaps) {
          if (player.shieldTime > 0) {
            obs.destroyed = true;
            particles.emitBurst(obs.x + obs.w * 0.5, obs.y + obs.h * 0.5, COLORS.yellow, 20, 250);
            particles.addPopup(player.x, player.y - 24, "DEFLECTED!", COLORS.yellow);
            audio.playShieldDeflect();
            onShieldDeflect();
          } else {
            onDeath();
            return;
          }
        }
      }
    }

    draw(ctx, time) {
      // Draw orbs
      for (let i = 0; i < this.orbs.length; i++) {
        const orb = this.orbs[i];
        const bobY = orb.y + Math.sin(time * 4.5 + orb.phase) * 4;
        ctx.save();
        ctx.translate(orb.x, bobY);

        if (orb.isShield) {
          ctx.shadowColor = COLORS.yellow;
          ctx.shadowBlur = 18;
          ctx.strokeStyle = COLORS.yellow;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, orb.r, 0, Math.PI * 2);
          ctx.stroke();

          ctx.rotate(time * 2.8);
          ctx.fillStyle = COLORS.yellow;
          ctx.fillRect(-5, -5, 10, 10);
        } else {
          ctx.shadowColor = COLORS.cyan;
          ctx.shadowBlur = 14;
          ctx.fillStyle = COLORS.cyan;
          ctx.beginPath();
          ctx.arc(0, 0, orb.r * 0.68, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = COLORS.white;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, orb.r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Draw obstacles
      for (let i = 0; i < this.obstacles.length; i++) {
        const obs = this.obstacles[i];
        ctx.save();

        if (obs.type === "spike") {
          const unitW = obs.w / obs.count;
          ctx.shadowColor = COLORS.magenta;
          ctx.shadowBlur = 14;
          ctx.fillStyle = "#48092c";
          ctx.strokeStyle = COLORS.magenta;
          ctx.lineWidth = 2;

          for (let k = 0; k < obs.count; k++) {
            const sx = obs.x + k * unitW;
            ctx.beginPath();
            if (obs.side === "floor") {
              ctx.moveTo(sx + 2, obs.y + obs.h);
              ctx.lineTo(sx + unitW * 0.5, obs.y);
              ctx.lineTo(sx + unitW - 2, obs.y + obs.h);
            } else {
              ctx.moveTo(sx + 2, obs.y);
              ctx.lineTo(sx + unitW * 0.5, obs.y + obs.h);
              ctx.lineTo(sx + unitW - 2, obs.y);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        } else if (obs.type === "movingBlock") {
          // Track rail hint
          ctx.strokeStyle = "rgba(255, 212, 71, 0.22)";
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 6]);
          ctx.beginPath();
          ctx.moveTo(obs.x + obs.w * 0.5, CEILING_Y + 8);
          ctx.lineTo(obs.x + obs.w * 0.5, FLOOR_Y - 8);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.shadowColor = COLORS.yellow;
          ctx.shadowBlur = 16;
          ctx.fillStyle = "#2b1d07";
          ctx.strokeStyle = COLORS.yellow;
          ctx.lineWidth = 2.5;
          ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
          ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);

          // Inner hazard core
          ctx.fillStyle = COLORS.magenta;
          ctx.fillRect(obs.x + 8, obs.y + 8, obs.w - 16, obs.h - 16);
        } else if (obs.type === "laserGate") {
          const pulse = 0.72 + Math.sin(time * 12 + obs.phase) * 0.28;

          // Outer glow beam
          ctx.shadowColor = COLORS.magenta;
          ctx.shadowBlur = 20;
          ctx.fillStyle = `rgba(255, 46, 151, ${0.42 * pulse})`;
          ctx.fillRect(obs.x, obs.y, obs.w, obs.h);

          // Hot white-pink core
          ctx.fillStyle = "#ffd6ec";
          ctx.fillRect(obs.x + obs.w * 0.32, obs.y, obs.w * 0.36, obs.h);

          // Emitter cap anchored to surface
          ctx.shadowBlur = 10;
          ctx.fillStyle = "#172347";
          ctx.strokeStyle = COLORS.cyan;
          ctx.lineWidth = 2;
          const capY = obs.side === "floor" ? FLOOR_Y - 12 : CEILING_Y;
          ctx.fillRect(obs.x - 4, capY, obs.w + 8, 12);
          ctx.strokeRect(obs.x - 4, capY, obs.w + 8, 12);
        }

        ctx.restore();
      }
    }
  }

  // === PARALLAX BACKGROUND ===
  class ParallaxBackground {
    constructor() {
      // Layer 1: Stars
      this.stars = Array.from({ length: 75 }, () => ({
        x: Math.random() * VIRTUAL_WIDTH,
        y: Math.random() * VIRTUAL_HEIGHT,
        r: 0.8 + Math.random() * 1.9,
        alpha: 0.3 + Math.random() * 0.7,
        twinkle: Math.random() * Math.PI * 2,
      }));

      // Layer 2: Distant neon structures
      this.structures = [];
      let sx = 0;
      while (sx < VIRTUAL_WIDTH + 220) {
        const w = 55 + Math.random() * 80;
        const h = 45 + Math.random() * 95;
        this.structures.push({
          x: sx,
          w,
          h,
          top: Math.random() < 0.5,
          hue: Math.random() < 0.5 ? COLORS.cyan : COLORS.magenta,
        });
        sx += w + 28 + Math.random() * 45;
      }

      // Layer 3: Grid line scroll offset
      this.gridOffset = 0;
    }

    update(dt, worldSpeed) {
      // Layer 1: Slow starfield
      const starSpeed = worldSpeed * 0.1;
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        s.x -= starSpeed * dt;
        if (s.x < -4) {
          s.x = VIRTUAL_WIDTH + 4;
          s.y = Math.random() * VIRTUAL_HEIGHT;
        }
      }

      // Layer 2: Mid-distance structures
      const structSpeed = worldSpeed * 0.28;
      let maxRight = 0;
      for (let i = 0; i < this.structures.length; i++) {
        const st = this.structures[i];
        st.x -= structSpeed * dt;
        if (st.x + st.w > maxRight) maxRight = st.x + st.w;
      }
      for (let i = 0; i < this.structures.length; i++) {
        const st = this.structures[i];
        if (st.x + st.w < -20) {
          st.x = maxRight + 30 + Math.random() * 45;
          maxRight = st.x + st.w;
        }
      }

      // Layer 3: Foreground tunnel grid
      this.gridOffset = (this.gridOffset + worldSpeed * 0.65 * dt) % 64;
    }

    draw(ctx, time) {
      // Deep space backdrop
      ctx.fillStyle = COLORS.bgNavy;
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

      // Layer 1: Twinkling stars
      ctx.save();
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        ctx.globalAlpha = s.alpha * (0.65 + 0.35 * Math.sin(time * 2.5 + s.twinkle));
        ctx.fillStyle = "#c8f4ff";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Layer 2: Distant sci-fi silhouettes
      ctx.save();
      for (let i = 0; i < this.structures.length; i++) {
        const st = this.structures[i];
        const y = st.top ? CEILING_Y : FLOOR_Y - st.h;
        ctx.fillStyle = "rgba(13, 24, 58, 0.58)";
        ctx.fillRect(st.x, y, st.w, st.h);

        ctx.strokeStyle = st.hue;
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(st.x, y, st.w, st.h);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // Layer 3: Tunnel grid lines
      ctx.save();
      ctx.strokeStyle = "rgba(0, 245, 255, 0.1)";
      ctx.lineWidth = 1;

      for (let gx = -this.gridOffset; gx <= VIRTUAL_WIDTH; gx += 64) {
        ctx.beginPath();
        ctx.moveTo(gx, CEILING_Y);
        ctx.lineTo(gx, FLOOR_Y);
        ctx.stroke();
      }

      const rows = 5;
      for (let r = 1; r < rows; r++) {
        const gy = CEILING_Y + (TUNNEL_HEIGHT * r) / rows;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(VIRTUAL_WIDTH, gy);
        ctx.stroke();
      }

      // Outer tunnel ceiling & floor glowing rails
      ctx.fillStyle = "#030612";
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, CEILING_Y);
      ctx.fillRect(0, FLOOR_Y, VIRTUAL_WIDTH, VIRTUAL_HEIGHT - FLOOR_Y);

      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 3;

      ctx.beginPath();
      ctx.moveTo(0, CEILING_Y);
      ctx.lineTo(VIRTUAL_WIDTH, CEILING_Y);
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(VIRTUAL_WIDTH, FLOOR_Y);
      ctx.stroke();

      ctx.restore();
    }
  }

  // === UI ===
  class UIManager {
    constructor() {
      this.scoreValue = document.getElementById("scoreValue");
      this.highScoreValue = document.getElementById("highScoreValue");
      this.speedValue = document.getElementById("speedValue");
      this.shieldIndicator = document.getElementById("shieldIndicator");
      this.shieldTimerValue = document.getElementById("shieldTimerValue");
      this.muteBtn = document.getElementById("muteBtn");
      this.muteIcon = document.getElementById("muteIcon");
      this.pauseBtn = document.getElementById("pauseBtn");

      this.startScreen = document.getElementById("startScreen");
      this.pauseScreen = document.getElementById("pauseScreen");
      this.gameOverScreen = document.getElementById("gameOverScreen");

      this.startHighScore = document.getElementById("startHighScore");
      this.newHighScoreBadge = document.getElementById("newHighScoreBadge");
      this.finalScoreValue = document.getElementById("finalScoreValue");
      this.finalDistanceValue = document.getElementById("finalDistanceValue");
      this.finalOrbsValue = document.getElementById("finalOrbsValue");
      this.finalBestValue = document.getElementById("finalBestValue");

      this.startBtn = document.getElementById("startBtn");
      this.resumeBtn = document.getElementById("resumeBtn");
      this.pauseRestartBtn = document.getElementById("pauseRestartBtn");
      this.restartBtn = document.getElementById("restartBtn");
    }

    syncMute(muted) {
      this.muteIcon.textContent = muted ? "SFX OFF" : "SFX ON";
    }

    updateHUD(score, highScore, speedMultiplier, shieldTime) {
      this.scoreValue.textContent = String(score);
      this.highScoreValue.textContent = String(highScore);
      this.speedValue.textContent = `${speedMultiplier.toFixed(1)}x`;

      if (shieldTime > 0) {
        this.shieldIndicator.classList.remove("hidden");
        this.shieldTimerValue.textContent = `${shieldTime.toFixed(1)}s`;
      } else {
        this.shieldIndicator.classList.add("hidden");
      }
    }

    showStart(highScore) {
      this.startHighScore.textContent = String(highScore);
      this.highScoreValue.textContent = String(highScore);
      this.startScreen.classList.remove("hidden");
      this.pauseScreen.classList.add("hidden");
      this.gameOverScreen.classList.add("hidden");
      this.pauseBtn.classList.add("hidden");
      this.shieldIndicator.classList.add("hidden");
    }

    showPlaying() {
      this.startScreen.classList.add("hidden");
      this.pauseScreen.classList.add("hidden");
      this.gameOverScreen.classList.add("hidden");
      this.pauseBtn.classList.remove("hidden");
    }

    showPaused() {
      this.pauseScreen.classList.remove("hidden");
    }

    showGameOver(score, distanceMeters, orbsCollected, highScore, isNewBest) {
      this.finalScoreValue.textContent = String(score);
      this.finalDistanceValue.textContent = `${distanceMeters}m`;
      this.finalOrbsValue.textContent = String(orbsCollected);
      this.finalBestValue.textContent = String(highScore);
      this.newHighScoreBadge.classList.toggle("hidden", !isNewBest);

      this.pauseBtn.classList.add("hidden");
      this.shieldIndicator.classList.add("hidden");
      this.gameOverScreen.classList.remove("hidden");
    }
  }

  // === GAME LOOP & ENGINE ===
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const audio = new SoundEngine();
  const particles = new ParticleSystem();
  const player = new Player();
  const obstacles = new ObstacleManager();
  const background = new ParallaxBackground();
  const ui = new UIManager();

  let state = "start"; // "start" | "playing" | "paused" | "gameover"
  let worldSpeed = BASE_SPEED;
  let distancePx = 0;
  let orbScore = 0;
  let orbsCollected = 0;
  let highScore = Number.parseInt(safeStorageGet(HIGH_SCORE_KEY, "0"), 10) || 0;
  let elapsedTime = 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let gameOverLockout = 0;

  let canvasWidth = 0;
  let canvasHeight = 0;
  let viewScale = 1;
  let viewOffsetX = 0;
  let viewOffsetY = 0;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasWidth = window.innerWidth;
    canvasHeight = window.innerHeight;

    canvas.width = Math.floor(canvasWidth * dpr);
    canvas.height = Math.floor(canvasHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Uniform scale preserving the 960x540 playfield cleanly on any screen
    viewScale = Math.min(canvasWidth / VIRTUAL_WIDTH, canvasHeight / VIRTUAL_HEIGHT);
    viewOffsetX = (canvasWidth - VIRTUAL_WIDTH * viewScale) * 0.5;
    viewOffsetY = (canvasHeight - VIRTUAL_HEIGHT * viewScale) * 0.5;
  }

  function getTotalScore() {
    const distanceMeters = Math.floor(distancePx / 32);
    return distanceMeters * 2 + orbScore;
  }

  function startRun() {
    audio.ensureContext();
    state = "playing";
    worldSpeed = BASE_SPEED;
    distancePx = 0;
    orbScore = 0;
    orbsCollected = 0;
    shakeTime = 0;
    shakeIntensity = 0;

    player.reset();
    obstacles.reset();
    particles.reset();
    ui.showPlaying();
    ui.updateHUD(0, highScore, 1.0, 0);
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      ui.showPaused();
    } else if (state === "paused") {
      state = "playing";
      ui.showPlaying();
    }
  }

  function triggerDeath() {
    if (!player.alive) return;
    player.alive = false;
    state = "gameover";
    gameOverLockout = 0.35;

    shakeTime = 0.42;
    shakeIntensity = 15;
    particles.emitBurst(player.x, player.y, COLORS.magenta, 30, 310);
    particles.emitBurst(player.x, player.y, COLORS.cyan, 18, 220);
    audio.playDeath();

    const finalScore = getTotalScore();
    const distanceMeters = Math.floor(distancePx / 32);
    const isNewBest = finalScore > highScore;
    if (isNewBest) {
      highScore = finalScore;
      safeStorageSet(HIGH_SCORE_KEY, highScore);
    }

    ui.updateHUD(finalScore, highScore, worldSpeed / BASE_SPEED, 0);
    ui.showGameOver(finalScore, distanceMeters, orbsCollected, highScore, isNewBest);
  }

  function handleFlipAction() {
    if (state === "playing") {
      player.flip(particles, audio);
    }
  }

  // Input listeners
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      if (e.repeat) return;
      if (state === "playing") {
        handleFlipAction();
      } else if (state === "start") {
        startRun();
      } else if (state === "gameover" && gameOverLockout <= 0) {
        startRun();
      }
    } else if (e.code === "Enter") {
      if (state === "start") {
        startRun();
      } else if (state === "gameover" && gameOverLockout <= 0) {
        startRun();
      }
    } else if (e.code === "KeyP" && !e.repeat) {
      if (state === "playing" || state === "paused") {
        togglePause();
      }
    } else if (e.code === "KeyM" && !e.repeat) {
      ui.syncMute(audio.toggleMute());
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (state === "playing") {
      handleFlipAction();
    }
  });

  ui.startBtn.addEventListener("click", startRun);
  ui.resumeBtn.addEventListener("click", togglePause);
  ui.pauseRestartBtn.addEventListener("click", startRun);
  ui.restartBtn.addEventListener("click", startRun);
  ui.pauseBtn.addEventListener("click", togglePause);
  ui.muteBtn.addEventListener("click", () => {
    ui.syncMute(audio.toggleMute());
  });

  window.addEventListener("resize", resizeCanvas);

  // Fixed-timestep update
  function fixedUpdate(dt) {
    elapsedTime += dt;

    if (gameOverLockout > 0) {
      gameOverLockout = Math.max(0, gameOverLockout - dt);
    }

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }

    if (state === "start") {
      background.update(dt, BASE_SPEED * 0.55);
      return;
    }

    if (state === "paused") {
      return;
    }

    if (state === "gameover") {
      particles.update(dt, 0);
      return;
    }

    // Playing state
    worldSpeed = Math.min(MAX_SPEED, worldSpeed + SPEED_ACCEL * dt);
    distancePx += worldSpeed * dt;

    background.update(dt, worldSpeed);
    player.update(dt, worldSpeed, particles);
    obstacles.update(dt, worldSpeed, elapsedTime);
    particles.update(dt, worldSpeed);

    obstacles.checkCollisions(
      player,
      particles,
      audio,
      (points) => {
        orbScore += points;
        orbsCollected += 1;
      },
      () => {
        shakeTime = 0.16;
        shakeIntensity = 6;
      },
      triggerDeath
    );

    const score = getTotalScore();
    const displayBest = Math.max(highScore, score);
    ui.updateHUD(score, displayBest, worldSpeed / BASE_SPEED, player.shieldTime);
  }

  function render() {
    ctx.fillStyle = COLORS.bgNavy;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    ctx.save();
    ctx.translate(viewOffsetX, viewOffsetY);
    ctx.scale(viewScale, viewScale);

    // Apply decaying screen shake on impact/death
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.42);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    // Clip to logical viewport
    ctx.beginPath();
    ctx.rect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    ctx.clip();

    background.draw(ctx, elapsedTime);
    obstacles.draw(ctx, elapsedTime);
    player.draw(ctx, elapsedTime);
    particles.draw(ctx);

    ctx.restore();
  }

  // Initialize & start fixed-timestep loop
  resizeCanvas();
  ui.syncMute(audio.muted);
  ui.showStart(highScore);

  let lastFrameTime = performance.now();
  let accumulator = 0;

  function loop(now) {
    const frameDt = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    accumulator += frameDt;

    while (accumulator >= FIXED_DT) {
      fixedUpdate(FIXED_DT);
      accumulator -= FIXED_DT;
    }

    render();
    window.requestAnimationFrame(loop);
  }

  window.requestAnimationFrame(loop);
})();
