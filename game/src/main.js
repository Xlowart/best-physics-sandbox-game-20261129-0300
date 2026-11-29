/* main.js — one job: the game core. State machine (build / running / won /
   lost), mission switching, freeze/unfreeze, reset, detonation, scoring,
   HUD wiring, and the deterministic ?shot= director that stages the four
   screenshots. Everything else lives in the module files. */
(function () {
  'use strict';
  var M = window.Matter;
  var Body = M.Body;

  var STEP = window.TY.STEP_MS;

  function Game() {
    this.cv = document.getElementById('game');
    this.physics = new window.TY.Physics(1280, 720);
    this.renderer = new window.TY.Renderer(this.cv);
    this.audio = new window.TY.AudioKit();
    this.mission = window.TY.MISSIONS.tower;
    this.missionState = {};
    this.zones = [];
    this.scenery = [];
    this.playerParts = [];
    this.freezables = []; // { body, x, y, angle } — initial transforms
    this.snapshot = null; // transforms captured when a run starts
    this.status = 'build';
    this.score = 0;
    this.stars = { tower: 0, bridge: 0, launch: 0 };
    this.progressText = '';
    this.runTimeMs = 0;
    this.lastTs = 0;
    this.shot = null;
    this.shotStep = 0;
    this.shotDone = false;
    this._wirePhysicsEvents();
    var self = this;
    this.onPadLaunch = function (x, y) {
      self.renderer.sparks(x, y, 18);
      self.renderer.floater(x, y - 24, 'BOING!', '#bfe3ea');
      self.audio.pop();
    };
    this.builder = new window.TY.Builder(this, this.cv);
    this._parseShot();
    this.setMission(this.shot ? this.shot.mission : 'tower', true);
    if (this.shot) this._armShot();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
    window.__game = this;
  }

  // ------------------------------------------------------------ wiring
  Game.prototype._wirePhysicsEvents = function () {
    var self = this;
    this.physics.onImpact = function (a, b, energy, x, y) {
      if (self.status !== 'running') return;
      self.audio.thud(Math.min(1, energy / 25));
      self.renderer.dust(x, y, energy > 12 ? 10 : 4);
      if (self.mission.id === 'free' && energy > 12) {
        self.score += 5;
        self.renderer.floater(x, y - 20, '+5', '#ffd23f');
        self._refreshHud();
      }
    };
    this.physics.onJointBreak = function (x, y) {
      self.audio.crack();
      self.renderer.chips(x, y, 12, '#b07a3e');
      self.renderer.floater(x, y - 16, 'SNAP!', '#ff9a3d');
    };
  };

  Game.prototype._parseShot = function () {
    var q = new URLSearchParams(window.location.search);
    var shot = q.get('shot');
    if (!shot) return;
    var seed = parseInt(q.get('seed') || '7', 10) || 7;
    var map = { cover: 'tower', fly: 'launch', done: 'bridge', chaos: 'free' };
    this.shot = { name: shot, mission: map[shot] || 'tower', seed: seed, stage: 0 };
    this.renderer.setSeed(seed);
    this.audio.setEnabled(false);
  };

  // ------------------------------------------------------------ missions
  Game.prototype.addScenery = function (body) {
    this.physics.add(body);
    this.scenery.push(body);
  };

  Game.prototype.freezable = function (body) {
    this.freezables.push({ body: body, x: body.position.x, y: body.position.y, angle: body.angle });
    // Guard: setStatic(true) on an already-static body overwrites _original
    // with Infinity mass — never freeze twice.
    if (!body.isStatic) Body.setStatic(body, true);
  };

  Game.prototype.freeze = function (body) {
    this.freezables.push({ body: body, x: body.position.x, y: body.position.y, angle: body.angle });
  };

  Game.prototype.setMission = function (id, first) {
    var m = window.TY.MISSIONS[id];
    if (!m) return;
    // Tear down the old world completely.
    var all = this.physics.allBodies();
    for (var i = 0; i < all.length; i++) this.physics.remove(all[i]);
    this.physics.clearJoints();
    this.scenery = [];
    this.playerParts = [];
    this.freezables = [];
    this.zones = [];
    this.missionState = {};
    this.mission = m;
    this.status = 'build';
    this.runTimeMs = 0;
    m.setup(this);
    // Snapshot the pristine build-mode layout for Reset.
    this.initialSnapshot = this._captureSnapshot();
    document.getElementById('objective-text').textContent = m.objective;
    document.getElementById('banner').hidden = true;
    this._refreshTabs();
    this._refreshHud();
    this._setStatusLine('Build mode — place parts, then press PLAY.');
    if (!first) this.audio.click();
  };

  Game.prototype.nextMission = function () {
    var order = window.TY.MISSION_ORDER;
    var i = order.indexOf(this.mission.id);
    var next = order[Math.min(i + 1, order.length - 1)];
    document.getElementById('banner').hidden = true;
    this.setMission(next);
  };

  Game.prototype._refreshTabs = function () {
    var self = this;
    document.querySelectorAll('.mission-tab').forEach(function (b) {
      var id = b.dataset.mission;
      b.classList.toggle('active', id === self.mission.id);
      b.classList.toggle('done', !!self.stars[id]);
    });
  };

  // ------------------------------------------------------------ run control
  Game.prototype._captureSnapshot = function () {
    return this.freezables.map(function (f) {
      return { body: f.body, x: f.body.position.x, y: f.body.position.y, angle: f.body.angle };
    });
  };

  Game.prototype._restoreSnapshot = function (snap) {
    for (var i = 0; i < snap.length; i++) {
      var s = snap[i];
      Body.setPosition(s.body, { x: s.x, y: s.y });
      Body.setAngle(s.body, s.angle);
      Body.setVelocity(s.body, { x: 0, y: 0 });
      Body.setAngularVelocity(s.body, 0);
      // Guard: freezing an already-static body would corrupt _original.
      if (!s.body.isStatic) Body.setStatic(s.body, true);
    }
  };

  Game.prototype.togglePlay = function () {
    if (this.status === 'running') {
      this.status = 'build';
      // Freeze everything mid-air so build mode can edit the frozen scene.
      for (var i = 0; i < this.freezables.length; i++) {
        var b = this.freezables[i].body;
        if (!b.isStatic) Body.setStatic(b, true);
      }
      this._setStatusLine('Paused — back in build mode. Press PLAY to resume.');
      this._syncPlayButton();
      return;
    }
    if (this.status === 'won' || this.status === 'lost') { this.resetTest(); return; }
    this.startRun();
  };

  Game.prototype.startRun = function () {
    this.snapshot = this._captureSnapshot();
    for (var i = 0; i < this.freezables.length; i++) {
      var b = this.freezables[i].body;
      if (b.isStatic) Body.setStatic(b, false);
    }
    this.status = 'running';
    this.runTimeMs = 0;
    this.audio.unlock();
    this.audio.pop();
    this._setStatusLine('Running! Watch your build hold… or fall apart.');
    this._syncPlayButton();
  };

  Game.prototype.resetTest = function () {
    var snap = this.snapshot || this.initialSnapshot;
    if (snap) this._restoreSnapshot(snap);
    // Joints that broke stay broken; rebuild the welds between player parts.
    this.status = 'build';
    this.runTimeMs = 0;
    this.missionState.holdSteps = 0;
    document.getElementById('banner').hidden = true;
    this._setStatusLine('Build mode — place parts, then press PLAY.');
    this._syncPlayButton();
    this.audio.click();
  };

  Game.prototype.clearParts = function () {
    for (var i = this.playerParts.length - 1; i >= 0; i--) this.removePlayerPart(this.playerParts[i]);
    this._setStatusLine('Yard cleared. Build something new!');
  };

  Game.prototype.removePlayerPart = function (body) {
    var i = this.playerParts.indexOf(body);
    if (i >= 0) this.playerParts.splice(i, 1);
    var j = this.freezables.findIndex(function (f) { return f.body === body; });
    if (j >= 0) this.freezables.splice(j, 1);
    this.physics.remove(body);
    this.refreshCounts();
  };

  Game.prototype.playerCost = function () {
    var cost = 0;
    for (var i = 0; i < this.playerParts.length; i++) {
      cost += window.TY.PARTS[this.playerParts[i].plugin.partId].cost;
    }
    return cost;
  };

  Game.prototype.detonate = function (tntBody) {
    var x = tntBody.position.x, y = tntBody.position.y;
    this.removePlayerPart(tntBody);
    this.physics.explode(x, y, 280, 0.075);
    this.renderer.sparks(x, y, 26);
    this.renderer.burst(x, y, 30, ['#ff9a3d', '#ffd23f', '#8a8a8a'], 6, 1.0, 0.3, 6);
    this.audio.boom();
    // Chain: nearby TNT goes off a beat later.
    var self = this;
    var near = this.playerParts.filter(function (p) {
      return p.plugin && p.plugin.isTnt && Math.hypot(p.position.x - x, p.position.y - y) < 280;
    });
    near.forEach(function (p, idx) {
      setTimeout(function () { if (self.playerParts.indexOf(p) >= 0) self.detonate(p); }, 160 * (idx + 1));
    });
  };

  // ------------------------------------------------------------ HUD
  Game.prototype._refreshHud = function () {
    document.getElementById('score').textContent = String(this.score);
    var s = '';
    ['tower', 'bridge', 'launch'].forEach(function (id) {
      var n = this.stars[id] || 0;
      s += '★'.repeat(n) + '☆'.repeat(3 - n) + ' ';
    }, this);
    document.getElementById('stars-box').textContent = s.trim();
    this.refreshCounts();
    this._refreshTabs();
  };

  Game.prototype.refreshCounts = function () {
    document.getElementById('parts-count').textContent =
      'Parts: ' + this.playerParts.length + ' (cost ' + this.playerCost() + ' / ' + this.mission.budget + ')';
  };

  Game.prototype._setStatusLine = function (text) {
    document.getElementById('status-line').textContent = text;
  };

  Game.prototype._syncPlayButton = function () {
    var b = document.getElementById('play-btn');
    if (this.status === 'running') { b.textContent = '❚❚ PAUSE'; b.classList.add('running'); }
    else { b.textContent = '▶ PLAY'; b.classList.remove('running'); }
  };

  Game.prototype.toast = function (text) {
    var t = document.getElementById('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(this._toastTimer);
    var self = this;
    this._toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  };

  Game.prototype._showBanner = function (title, stars, detail, showNext) {
    document.getElementById('banner-title').textContent = title;
    document.getElementById('banner-stars').textContent = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '— no stars —';
    document.getElementById('banner-detail').textContent = detail;
    document.getElementById('banner-next').style.display = showNext ? '' : 'none';
    document.getElementById('banner').hidden = false;
  };

  // ------------------------------------------------------------ win / lose
  Game.prototype._checkMission = function () {
    if (this.status !== 'running') return;
    var res = this.mission.update(this);
    document.getElementById('progress-text').textContent = this.progressText || '';
    if (res.won) {
      this.status = 'won';
      var stars = this.mission.stars(this);
      var bonus = (this.mission.budget - this.playerCost()) * 25;
      var gained = 1000 + stars * 250 + Math.max(0, bonus);
      this.score += gained;
      this.stars[this.mission.id] = Math.max(this.stars[this.mission.id] || 0, stars);
      this.audio.fanfare(stars);
      this._refreshHud();
      this._setStatusLine('Mission complete! +' + gained + ' points.');
      this._showBanner('MISSION COMPLETE', stars,
        res.detail + '  ·  +' + gained + ' pts  ·  ' + this.playerCost() + ' cost vs budget ' + this.mission.budget + '.',
        this.mission.id !== 'free');
      this._syncPlayButton();
    } else if (res.lost) {
      this.status = 'lost';
      this.audio.thud(1);
      this._setStatusLine(res.detail + ' — press Reset test to try again.');
      this._showBanner('MISSION FAILED', 0, res.detail + ' Your parts are still on the yard — fix the build and retry.', false);
      document.getElementById('banner-replay').textContent = 'Try again';
      this._syncPlayButton();
    }
  };

  // ------------------------------------------------------------ shot director
  // Deterministic staged scenes for the four screenshots. Each shot runs the
  // sim in fixed steps, then freezes the world at the decisive frame.
  Game.prototype._armShot = function () {
    var shot = this.shot;
    var self = this;
    var B = this.builder;
    if (shot.name === 'cover') {
      // Tower mission: an A-frame the player built on the left, iron weights
      // dropped on the tower, and a TNT crate on the platform — detonated
      // mid-flight so the tower is caught mid-collapse.
      B.angle = 0.6;
      B.placePart('beamWood', 580, 600);
      B.angle = -0.6;
      B.placePart('beamWood', 640, 600);
      B.angle = 0;
      B.placePart('weight', 960, 120);
      B.placePart('weight', 1040, 80);
      B.placePart('tnt', 1040, 300);
      this.startRun();
      shot.detonateAt = 45;
      shot.freezeAt = 75;
    } else if (shot.name === 'fly') {
      // Launch mission: a 3-beam chute nailed to the ledge post at the top
      // and resting on the spring pad at the bottom. The cargo rolls off the
      // ledge, down the chute, drops onto the pad and launches — freeze it
      // mid-flight, past the pad.
      B.angle = 0.7;
      B.placePart('beamWood', 200, 380);
      B.placePart('beamWood', 246, 419);
      B.placePart('beamWood', 292, 457);
      B.placePart('beamWood', 338, 496);
      this.startRun();
      shot.freezeWhen = function (g) {
        var c = g.missionState.cargo;
        return c && c.position.x > 550 && c.position.y < 560 && Math.hypot(c.velocity.x, c.velocity.y) > 2;
      };
      shot.freezeTimeout = 320;
    } else if (shot.name === 'done') {
      // Bridge mission: a steel-beam bridge welded across the gap and nailed
      // to both ground edges — the cart drives over it, the mission completes,
      // and the banner with stars shows.
      B.angle = 0;
      B.placePart('beamSteel', 620, 655);
      B.placePart('beamSteel', 700, 655);
      B.placePart('beamSteel', 780, 655);
      this.startRun();
      shot.waitForWin = true;
    } else if (shot.name === 'chaos') {
      // Free play: TNT + weights over the pyramid, detonate mid-flight.
      B.placePart('tnt', 640, 420);
      B.placePart('weight', 560, 200);
      B.placePart('weight', 720, 160);
      B.placePart('ball', 500, 300);
      this.startRun();
      shot.detonateAt = 70;
      shot.freezeAt = 100;
    }
  };

  Game.prototype._shotStep = function () {
    var shot = this.shot;
    if (!shot || this.shotDone) return;
    this.shotStep++;
    if (shot.detonateAt && this.shotStep === shot.detonateAt) {
      var tnts = this.playerParts.filter(function (p) { return p.plugin && p.plugin.isTnt; });
      if (tnts.length) this.detonate(tnts[0]);
    }
    if (shot.waitForWin) {
      if (this.status === 'won' && this.shotStep > 40) {
        // Let the banner settle, then freeze.
        if (!shot.winAt) shot.winAt = this.shotStep;
        if (this.shotStep - shot.winAt > 25) { this.shotDone = true; window.__shotReady = true; }
      } else if (this.shotStep > 600) { this.shotDone = true; window.__shotReady = true; }
      return;
    }
    if (shot.freezeWhen) {
      if (shot.freezeWhen(this)) { this.shotDone = true; window.__shotReady = true; }
      else if (this.shotStep >= (shot.freezeTimeout || 300)) { this.shotDone = true; window.__shotReady = true; }
      return;
    }
    if (shot.freezeAt && this.shotStep >= shot.freezeAt) {
      this.shotDone = true;
      window.__shotReady = true;
    }
  };

  // ------------------------------------------------------------ main loop
  Game.prototype._loop = function (ts) {
    requestAnimationFrame(this._loop);
    var dt = this.lastTs ? Math.min(100, ts - this.lastTs) : 16.7;
    this.lastTs = ts;
    if (this.shot && !this.shotDone) {
      // Fixed-step deterministic advance for screenshots.
      this.physics.step(STEP);
      if (this.status === 'running') {
        this.runTimeMs += STEP;
        this._checkMission();
      }
      this._shotStep();
      this.renderer.shakeMag = this.physics.shake;
    } else if (!this.shot) {
      if (this.status === 'running') {
        this.physics.step(dt);
        this.runTimeMs += dt;
        this._checkMission();
      }
      this.renderer.shakeMag = this.physics.shake;
    }
    // In shot mode after freeze, the world stands still for the camera.
    this.renderer.draw({
      bodies: this.physics.allBodies(),
      joints: this.physics.joints,
      zones: this.zones,
      ghost: this.builder.ghost(),
      missionLabel: this.mission.name + (this.status === 'running' ? ' — RUNNING' : this.status === 'won' ? ' — COMPLETE!' : '')
    }, dt);
  };

  window.TY = window.TY || {};
  window.TY.Game = Game;

  // Boot.
  new Game();
})();
