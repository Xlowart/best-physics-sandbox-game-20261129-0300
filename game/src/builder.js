/* builder.js — one job: the player's hands. Toolbar selection, ghost
   preview, click-to-place with snap-to-grid, auto-welding of overlapping
   parts with breakable joints, move/delete/detonate, and the run controls. */
(function () {
  'use strict';
  var M = window.Matter;
  var Body = M.Body, Query = M.Query;

  var GRID = 20;

  function Builder(game, canvas) {
    this.game = game; // the Game instance (main.js)
    this.cv = canvas;
    this.selectedPart = 'beamWood';
    this.tool = 'select'; // select | delete | bomb
    this.angle = 0;
    this.snap = true;
    this.mouse = { x: -999, y: -999, inside: false };
    this.dragBody = null;
    this.dragOffset = { x: 0, y: 0 };
    this._bindPointer();
    this._bindToolbar();
  }

  Builder.prototype._canvasPos = function (ev) {
    var r = this.cv.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) * (this.cv.width / r.width),
      y: (ev.clientY - r.top) * (this.cv.height / r.height)
    };
  };

  Builder.prototype._bindPointer = function () {
    var self = this;
    this.cv.addEventListener('pointermove', function (ev) {
      var p = self._canvasPos(ev);
      self.mouse.x = p.x; self.mouse.y = p.y; self.mouse.inside = true;
      if (self.dragBody) {
        var nx = p.x - self.dragOffset.x, ny = p.y - self.dragOffset.y;
        if (self.snap) { nx = Math.round(nx / GRID) * GRID; ny = Math.round(ny / GRID) * GRID; }
        Body.setPosition(self.dragBody, { x: nx, y: ny });
        Body.setVelocity(self.dragBody, { x: 0, y: 0 });
      }
    });
    this.cv.addEventListener('pointerleave', function () { self.mouse.inside = false; });
    this.cv.addEventListener('pointerdown', function (ev) {
      self.game.audio.unlock();
      var p = self._canvasPos(ev);
      if (ev.button === 2) { self._deleteAt(p.x, p.y); return; }
      if (self.game.status !== 'build') return; // placing only in build mode
      if (self.tool === 'delete') { self._deleteAt(p.x, p.y); return; }
      if (self.tool === 'bomb') { self._detonateAt(p.x, p.y); return; }
      // Select tool on an existing player part = drag it.
      if (self.tool === 'select') {
        var hit = self._partAt(p.x, p.y);
        if (hit) {
          self.dragBody = hit;
          self.dragOffset = { x: p.x - hit.position.x, y: p.y - hit.position.y };
          return;
        }
      }
      self.placePart(self.selectedPart, p.x, p.y);
    });
    this.cv.addEventListener('pointerup', function () { self.dragBody = null; });
    this.cv.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  };

  Builder.prototype._partAt = function (x, y) {
    var point = { x: x, y: y };
    var parts = this.game.playerParts;
    var hits = Query.point(parts, point);
    return hits.length ? hits[0] : null;
  };

  Builder.prototype._deleteAt = function (x, y) {
    var hit = this._partAt(x, y);
    if (!hit) return;
    this.game.removePlayerPart(hit);
    this.game.audio.click();
  };

  Builder.prototype._detonateAt = function (x, y) {
    var hit = this._partAt(x, y);
    if (hit && hit.plugin && hit.plugin.isTnt) this.game.detonate(hit);
    else {
      // Detonate the nearest TNT within 60px, else nothing.
      var best = null, bestD = 60;
      for (var i = 0; i < this.game.playerParts.length; i++) {
        var p = this.game.playerParts[i];
        if (!p.plugin || !p.plugin.isTnt) continue;
        var d = Math.hypot(p.position.x - x, p.position.y - y);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) this.game.detonate(best);
    }
  };

  // Place a part, snap it, freeze it (build mode), and weld it to every
  // player part it overlaps — those welds are the breakable joints.
  Builder.prototype.placePart = function (partId, x, y) {
    var game = this.game;
    var def = window.TY.PARTS[partId];
    if (!def) return null;
    if (game.playerCost() + def.cost > game.mission.budget) {
      game.toast('Budget reached — ' + game.mission.budget + ' parts max for this mission.');
      return null;
    }
    if (this.snap) { x = Math.round(x / GRID) * GRID; y = Math.round(y / GRID) * GRID; }
    if (y > 700 || x < 20 || x > 1260) { game.toast('Too close to the edge — place it inside the yard.'); return null; }
    var body = window.TY.createPart(partId, x, y, this.angle);
    // De-penetrate: a snapped beam that slightly overlaps a ground body
    // would get shoved by the solver at PLAY and snap its welds. Nudge it
    // out so it rests flush on top. Ground only — rotated scenery (ledge,
    // pad) has a big AABB, and nudging against it would shift ramps.
    var scen0 = game.scenery;
    for (var s0 = 0; s0 < scen0.length; s0++) {
      var sc0 = scen0[s0];
      if (!sc0.isStatic || sc0.label !== 'scenery:ground') continue;
      var ox = Math.min(body.bounds.max.x, sc0.bounds.max.x) - Math.max(body.bounds.min.x, sc0.bounds.min.x);
      var oy = Math.min(body.bounds.max.y, sc0.bounds.max.y) - Math.max(body.bounds.min.y, sc0.bounds.min.y);
      if (ox > 0 && oy > 0 && oy < 20) {
        var dy = body.position.y < sc0.position.y ? -(oy + 0.5) : (oy + 0.5);
        M.Body.setPosition(body, { x: body.position.x, y: body.position.y + dy });
      }
    }
    // Freeze it for build mode via setStatic(true) — this records _original
    // (finite mass), so unfreezing at PLAY restores real physics.
    M.Body.setStatic(body, true);
    game.physics.add(body);
    game.playerParts.push(body);
    game.freeze(body);
    // Weld to overlapping player parts (overlap = touching or intersecting).
    var others = game.playerParts.slice(0, -1);
    // Also weld when the new body's bounds intersect another's.
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      var overlap = !(body.bounds.max.x < o.bounds.min.x || body.bounds.min.x > o.bounds.max.x ||
        body.bounds.max.y < o.bounds.min.y || body.bounds.min.y > o.bounds.max.y);
      if (overlap) {
        var wx = (Math.max(body.bounds.min.x, o.bounds.min.x) + Math.min(body.bounds.max.x, o.bounds.max.x)) / 2;
        var wy = (Math.max(body.bounds.min.y, o.bounds.min.y) + Math.min(body.bounds.max.y, o.bounds.max.y)) / 2;
        var strength = Math.min(
          body.plugin.jointStrength, o.plugin.jointStrength);
        game.physics.weld(body, o, wx, wy, strength);
      }
    }
    // Beams can be nailed to static scenery (posts, platforms, ground) — the
    // anchor that makes ramps and bridges stand. Only beams: a ball or crate
    // resting on the ground must stay free to roll or be knocked over.
    if (partId === 'beamWood' || partId === 'beamSteel') {
      var scen = game.scenery;
      for (var s = 0; s < scen.length; s++) {
        var sc = scen[s];
        if (!sc.isStatic) continue;
        var so = !(body.bounds.max.x < sc.bounds.min.x || body.bounds.min.x > sc.bounds.max.x ||
          body.bounds.max.y < sc.bounds.min.y || body.bounds.min.y > sc.bounds.max.y);
        if (so) {
          var ax = (Math.max(body.bounds.min.x, sc.bounds.min.x) + Math.min(body.bounds.max.x, sc.bounds.max.x)) / 2;
          var ay = (Math.max(body.bounds.min.y, sc.bounds.min.y) + Math.min(body.bounds.max.y, sc.bounds.max.y)) / 2;
          game.physics.weld(body, sc, ax, ay, body.plugin.jointStrength);
        }
      }
    }
    game.audio.place();
    game.refreshCounts();
    return body;
  };

  Builder.prototype.rotate = function () {
    this.angle += Math.PI / 4;
    if (this.angle >= Math.PI * 2) this.angle -= Math.PI * 2;
  };

  Builder.prototype.selectPart = function (partId) {
    this.selectedPart = partId;
    this.tool = 'place';
    this._syncButtons();
  };

  Builder.prototype.selectTool = function (tool) {
    this.tool = tool;
    this._syncButtons();
  };

  Builder.prototype._syncButtons = function () {
    var self = this;
    document.querySelectorAll('.part-btn').forEach(function (b) {
      b.classList.toggle('active', self.tool === 'place' && b.dataset.part === self.selectedPart);
    });
    document.querySelectorAll('.tool-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tool === self.tool);
    });
  };

  Builder.prototype._bindToolbar = function () {
    var self = this;
    document.querySelectorAll('.part-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        self.game.audio.unlock();
        self.selectPart(b.dataset.part);
        self.game.audio.click();
      });
    });
    document.querySelectorAll('.tool-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        self.game.audio.unlock();
        self.selectTool(b.dataset.tool);
        self.game.audio.click();
      });
    });
    document.getElementById('rotate-btn').addEventListener('click', function () {
      self.rotate(); self.game.audio.click();
    });
    document.getElementById('snap-toggle').addEventListener('change', function (ev) {
      self.snap = ev.target.checked;
    });
    document.getElementById('vectors-toggle').addEventListener('change', function (ev) {
      self.game.renderer.showVectors = ev.target.checked;
    });
    document.getElementById('play-btn').addEventListener('click', function () { self.game.togglePlay(); });
    document.getElementById('reset-btn').addEventListener('click', function () { self.game.resetTest(); });
    document.getElementById('clear-btn').addEventListener('click', function () { self.game.clearParts(); });
    document.getElementById('sound-toggle').addEventListener('click', function (ev) {
      var on = !self.game.audio.enabled;
      self.game.audio.setEnabled(on);
      ev.target.textContent = on ? 'SOUND: ON' : 'SOUND: OFF';
      if (on) self.game.audio.click();
    });
    document.getElementById('gravity-slider').addEventListener('input', function (ev) {
      var v = parseInt(ev.target.value, 10) / 100;
      self.game.physics.setGravity(v);
      document.getElementById('gravity-val').textContent = v.toFixed(1) + '×';
    });
    document.getElementById('wind-slider').addEventListener('input', function (ev) {
      var v = parseInt(ev.target.value, 10) / 100;
      self.game.physics.wind = v;
      document.getElementById('wind-val').textContent = (v > 0 ? '+' : '') + v.toFixed(2);
    });
    document.querySelectorAll('.mission-tab').forEach(function (b) {
      b.addEventListener('click', function () { self.game.setMission(b.dataset.mission); });
    });
    document.getElementById('help-btn').addEventListener('click', function () {
      document.getElementById('help').hidden = false;
    });
    document.getElementById('help-close').addEventListener('click', function () {
      document.getElementById('help').hidden = true;
    });
    document.getElementById('banner-next').addEventListener('click', function () {
      self.game.nextMission();
    });
    document.getElementById('banner-replay').addEventListener('click', function () {
      document.getElementById('banner').hidden = true;
      self.game.resetTest();
    });
    window.addEventListener('keydown', function (ev) {
      if (ev.target && (ev.target.tagName === 'INPUT')) return;
      if (ev.code === 'Space') { ev.preventDefault(); self.game.togglePlay(); }
      else if (ev.key === 'r' || ev.key === 'R') self.rotate();
      else if (ev.key === 'v' || ev.key === 'V') self.selectTool('select');
      else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (self.mouse.inside) self._deleteAt(self.mouse.x, self.mouse.y);
      }
    });
    this._syncButtons();
  };

  // Ghost preview descriptor for the renderer, or null.
  Builder.prototype.ghost = function () {
    if (this.game.status !== 'build') return null;
    if (this.tool !== 'place' || !this.mouse.inside) return null;
    var def = window.TY.PARTS[this.selectedPart];
    var mat = window.TY.MATERIALS[def.material];
    var x = this.mouse.x, y = this.mouse.y;
    if (this.snap) { x = Math.round(x / GRID) * GRID; y = Math.round(y / GRID) * GRID; }
    var valid = y < 700 && x > 20 && x < 1260 &&
      (this.game.playerCost() + def.cost <= this.game.mission.budget);
    return {
      x: x, y: y, angle: this.angle,
      w: def.w || 0, h: def.h || 0, r: def.r || 0,
      material: def.material, valid: valid
    };
  };

  window.TY = window.TY || {};
  window.TY.Builder = Builder;
})();
