/* renderer.js — one job: draw everything on the canvas. Textured materials,
   particles, screen shake, goal zones, force arrows and the build ghost.
   It never touches game rules; it only paints the state it is given. */
(function () {
  'use strict';

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function Renderer(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = canvas.width;
    this.H = canvas.height;
    this.particles = []; // {x,y,vx,vy,life,maxLife,size,color,shape,grav}
    this.floaters = []; // {x,y,text,life,color}
    this.shakeMag = 0;
    this.showVectors = false;
    this.rng = mulberry32(12345);
  }

  Renderer.prototype.setSeed = function (seed) { this.rng = mulberry32(seed); };

  // --- particles -----------------------------------------------------------
  Renderer.prototype.burst = function (x, y, n, colors, speed, life, grav, size) {
    for (var i = 0; i < n; i++) {
      var a = this.rng() * Math.PI * 2;
      var s = speed * (0.3 + this.rng() * 0.7);
      this.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.25,
        life: life * (0.6 + this.rng() * 0.6), maxLife: life,
        size: size * (0.6 + this.rng() * 0.8),
        color: colors[Math.floor(this.rng() * colors.length)],
        shape: this.rng() < 0.5 ? 'rect' : 'circle',
        rot: this.rng() * Math.PI, vr: (this.rng() - 0.5) * 0.3,
        grav: grav === undefined ? 0.35 : grav
      });
    }
  };

  Renderer.prototype.dust = function (x, y, n) {
    this.burst(x, y, n, ['#cfc4ae', '#b8ab8d', '#e6dcc4'], 1.6, 0.9, 0.12, 5);
  };

  Renderer.prototype.chips = function (x, y, n, color) {
    this.burst(x, y, n, [color, '#8a6a35', '#d9b06a'], 3.2, 1.1, 0.5, 5);
  };

  Renderer.prototype.sparks = function (x, y, n) {
    this.burst(x, y, n, ['#ffd23f', '#ff9a3d', '#fff3c4'], 5, 0.6, 0.25, 3);
  };

  Renderer.prototype.floater = function (x, y, text, color) {
    this.floaters.push({ x: x, y: y, text: text, life: 1.2, color: color || '#ffd23f' });
  };

  Renderer.prototype._stepParticles = function (dt) {
    var k = dt / 16.7;
    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.life -= dt / 1000;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.vy += p.grav * k;
      p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx * k; p.y += p.vy * k;
      p.rot += p.vr * k;
    }
    for (var j = this.floaters.length - 1; j >= 0; j--) {
      var f = this.floaters[j];
      f.life -= dt / 1000;
      f.y -= 0.6 * k;
      if (f.life <= 0) this.floaters.splice(j, 1);
    }
  };

  // --- background ----------------------------------------------------------
  Renderer.prototype._background = function () {
    var ctx = this.ctx, W = this.W, H = this.H;
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#7fb2dd');
    sky.addColorStop(0.62, '#a8cbe8');
    sky.addColorStop(0.63, '#8fae6e');
    sky.addColorStop(1, '#7da05e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // Sun + clouds.
    ctx.fillStyle = '#ffdf6b';
    ctx.beginPath(); ctx.arc(1120, 90, 42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    var clouds = [[180, 80, 90], [520, 55, 120], [880, 130, 80]];
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      ctx.beginPath();
      ctx.ellipse(c[0], c[1], c[2], 20, 0, 0, Math.PI * 2);
      ctx.ellipse(c[0] + 40, c[1] + 6, c[2] * 0.6, 15, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Distant hills.
    ctx.fillStyle = '#6f9a58';
    ctx.beginPath(); ctx.moveTo(0, 470);
    ctx.quadraticCurveTo(300, 400, 640, 465);
    ctx.quadraticCurveTo(980, 520, 1280, 440);
    ctx.lineTo(1280, 720); ctx.lineTo(0, 720); ctx.closePath(); ctx.fill();
    // Build grid dots (faint, helps precise placement).
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    for (var gx = 20; gx < W; gx += 20) {
      for (var gy = 20; gy < H - 60; gy += 20) ctx.fillRect(gx, gy, 2, 2);
    }
  };

  // --- bodies --------------------------------------------------------------
  Renderer.prototype._drawBody = function (ctx, b) {
    var mat = (b.plugin && b.plugin.material) || 'wood';
    var verts = b.vertices;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    ctx.beginPath();
    ctx.moveTo(verts[0].x - b.position.x, verts[0].y - b.position.y);
    for (var i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x - b.position.x, verts[i].y - b.position.y);
    ctx.closePath();
    var fill = '#b07a3e', edge = '#7d5527';
    if (mat === 'steel') { fill = '#9aa7b5'; edge = '#5d6b7a'; }
    else if (mat === 'rubber') { fill = '#d94f3d'; edge = '#8f2f23'; }
    else if (mat === 'iron') { fill = '#4a4a55'; edge = '#26262e'; }
    else if (mat === 'tnt') { fill = '#c22e2e'; edge = '#6e1414'; }
    else if (mat === 'stone') { fill = '#8d8578'; edge = '#5d574c'; }
    else if (mat === 'glass') { fill = '#bfe3ea'; edge = '#6fa8b5'; }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = edge;
    ctx.stroke();
    // Material texture, drawn in local space.
    var w = b.bounds.max.x - b.bounds.min.x;
    var h = b.bounds.max.y - b.bounds.min.y;
    if (b.circleRadius) {
      // Ball / wheel: hub + tread ticks.
      ctx.beginPath(); ctx.arc(0, 0, b.circleRadius * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, b.circleRadius * 0.45, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3;
      for (var t = 0; t < 8; t++) {
        var a = (t / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (b.circleRadius - 3), Math.sin(a) * (b.circleRadius - 3));
        ctx.lineTo(Math.cos(a) * (b.circleRadius - 9), Math.sin(a) * (b.circleRadius - 9));
        ctx.stroke();
      }
      if (mat === 'tnt') { /* TNT is a box, never a circle */ }
    } else {
      if (mat === 'wood') {
        ctx.strokeStyle = 'rgba(90,55,20,0.55)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 6, -h / 4); ctx.lineTo(w / 2 - 6, -h / 4);
        ctx.moveTo(-w / 2 + 6, h / 4); ctx.lineTo(w / 2 - 6, h / 4);
        ctx.stroke();
        ctx.fillStyle = 'rgba(90,55,20,0.5)';
        ctx.beginPath(); ctx.arc(-w / 2 + 10, 0, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(w / 2 - 10, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      } else if (mat === 'steel') {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(-w / 2 + 4, -h / 2 + 3, w - 8, 3);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath(); ctx.arc(-w / 2 + 9, 0, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(w / 2 - 9, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      } else if (mat === 'tnt') {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('TNT', 0, 0);
      } else if (mat === 'glass') {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-w / 2 + 5, h / 2 - 5); ctx.lineTo(w / 2 - 5, -h / 2 + 5); ctx.stroke();
      }
    }
    ctx.restore();
  };

  Renderer.prototype._drawJoint = function (ctx, j) {
    var c = j.c;
    var ax = c.bodyA.position.x + c.pointA.x, ay = c.bodyA.position.y + c.pointA.y;
    var bx = c.bodyB.position.x + c.pointB.x, by = c.bodyB.position.y + c.pointB.y;
    ctx.save();
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.fillStyle = '#f5a623';
    ctx.beginPath(); ctx.arc(ax, ay, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(bx, by, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };

  Renderer.prototype._drawVector = function (ctx, b) {
    if (!b.velocity) return;
    var sp = Math.hypot(b.velocity.x, b.velocity.y);
    if (sp < 0.4) return;
    var x = b.position.x, y = b.position.y;
    var ex = x + b.velocity.x * 6, ey = y + b.velocity.y * 6;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,210,63,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    var a = Math.atan2(ey - y, ex - x);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - 8 * Math.cos(a - 0.4), ey - 8 * Math.sin(a - 0.4));
    ctx.lineTo(ex - 8 * Math.cos(a + 0.4), ey - 8 * Math.sin(a + 0.4));
    ctx.closePath(); ctx.fillStyle = 'rgba(255,210,63,0.9)'; ctx.fill();
    ctx.restore();
  };

  // --- main draw -------------------------------------------------------------
  // state: { bodies, joints, zones, ghost, running, missionLabel }
  Renderer.prototype.draw = function (state, dtMs) {
    var ctx = this.ctx;
    this._stepParticles(dtMs || 16.7);
    ctx.save();
    if (this.shakeMag > 0.3) {
      ctx.translate((this.rng() - 0.5) * this.shakeMag, (this.rng() - 0.5) * this.shakeMag);
    }
    this._background();
    var i, z;
    // Goal / danger zones, drawn under the bodies.
    if (state.zones) {
      for (i = 0; i < state.zones.length; i++) {
        z = state.zones[i];
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = z.color || '#58c96b';
        if (z.shape === 'circle') {
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.9; ctx.lineWidth = 3;
          ctx.strokeStyle = z.color || '#58c96b';
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.55, 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.fillRect(z.x, z.y, z.w, z.h);
          ctx.globalAlpha = 0.9; ctx.lineWidth = 3;
          ctx.strokeStyle = z.color || '#58c96b';
          ctx.strokeRect(z.x, z.y, z.w, z.h);
        }
        if (z.label) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#12330f';
          ctx.font = 'bold 15px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(z.label, z.shape === 'circle' ? z.x : z.x + z.w / 2,
            z.shape === 'circle' ? z.y - z.r - 14 : z.y - 12);
        }
        ctx.restore();
      }
    }
    // Bodies: statics first (ground, scenery), then dynamics.
    var bodies = state.bodies || [];
    for (i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.isStatic && !(b.plugin && b.plugin.partId)) this._drawBody(ctx, b);
    }
    for (i = 0; i < bodies.length; i++) {
      var b2 = bodies[i];
      if (!b2.isStatic || (b2.plugin && b2.plugin.partId)) this._drawBody(ctx, b2);
    }
    // Joints on top.
    if (state.joints) {
      for (i = 0; i < state.joints.length; i++) this._drawJoint(ctx, state.joints[i]);
    }
    // Force arrows for fast bodies.
    if (this.showVectors) {
      for (i = 0; i < bodies.length; i++) this._drawVector(ctx, bodies[i]);
    }
    // Ghost preview of the part being placed.
    if (state.ghost) this._drawGhost(ctx, state.ghost);
    // Particles.
    for (i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === 'rect') ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      else { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // Floating score text.
    ctx.save();
    ctx.textAlign = 'center';
    for (i = 0; i < this.floaters.length; i++) {
      var f = this.floaters[i];
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.font = 'bold 20px sans-serif';
      ctx.fillStyle = f.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
    // Mission label, top-left inside the yard.
    if (state.missionLabel) {
      ctx.save();
      ctx.font = 'bold 17px sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(20,28,38,0.75)';
      var tw = ctx.measureText(state.missionLabel).width;
      ctx.fillRect(10, 10, tw + 20, 28);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(state.missionLabel, 20, 15);
      ctx.restore();
    }
    ctx.restore();
  };

  Renderer.prototype._drawGhost = function (ctx, g) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.translate(g.x, g.y);
    ctx.rotate(g.angle);
    var fill = '#ffffff';
    if (g.material === 'wood') fill = '#b07a3e';
    else if (g.material === 'steel') fill = '#9aa7b5';
    else if (g.material === 'rubber') fill = '#d94f3d';
    else if (g.material === 'iron') fill = '#4a4a55';
    else if (g.material === 'tnt') fill = '#c22e2e';
    ctx.fillStyle = fill;
    ctx.strokeStyle = g.valid ? '#58c96b' : '#d94f3d';
    ctx.lineWidth = 2.5;
    if (g.r) {
      ctx.beginPath(); ctx.arc(0, 0, g.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
      ctx.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h);
    }
    ctx.restore();
  };

  window.TY = window.TY || {};
  window.TY.Renderer = Renderer;
})();
