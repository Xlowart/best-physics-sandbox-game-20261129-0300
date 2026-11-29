/* physics.js — one job: own the Matter.js engine, the fixed-step loop,
   breakable joints, and impact reporting. No game rules live here. */
(function () {
  'use strict';
  var M = window.Matter;
  var Engine = M.Engine, World = M.World, Bodies = M.Bodies, Body = M.Body;
  var Constraint = M.Constraint, Composite = M.Composite, Events = M.Events;

  var STEP_MS = 1000 / 60;

  function Physics(canvasW, canvasH) {
    this.w = canvasW;
    this.h = canvasH;
    this.engine = Engine.create({ enableSleeping: false });
    this.world = this.engine.world;
    this.world.gravity.y = 1;
    this.wind = 0; // -1..1, applied as a small horizontal force
    this.accumulator = 0;
    this.joints = []; // { c: Constraint, rest: number, strength: number, broken: bool }
    this.onImpact = null; // fn(bodyA, bodyB, energy, x, y)
    this.onJointBreak = null; // fn(x, y)
    this.shake = 0; // screen-shake energy, decays in renderer
    this.stepCount = 0;
    this._wireCollisions();
  }

  Physics.prototype._wireCollisions = function () {
    var self = this;
    Events.on(this.engine, 'collisionStart', function (ev) {
      for (var i = 0; i < ev.pairs.length; i++) {
        var pair = ev.pairs[i];
        var a = pair.bodyA, b = pair.bodyB;
        var rel = Math.hypot(
          (a.velocity ? a.velocity.x : 0) - (b.velocity ? b.velocity.x : 0),
          (a.velocity ? a.velocity.y : 0) - (b.velocity ? b.velocity.y : 0)
        );
        var mass = Math.min(a.mass || 1, b.mass || 1);
        var energy = 0.5 * mass * rel * rel;
        if (energy > 0.6 && self.onImpact) {
          var x = (a.position.x + b.position.x) / 2;
          var y = (a.position.y + b.position.y) / 2;
          self.onImpact(a, b, energy, x, y);
        }
        if (energy > 9) self.shake = Math.min(16, self.shake + energy * 0.35);
      }
    });
  };

  // Run the world forward by dtMs of real time, in fixed 60 Hz steps.
  Physics.prototype.step = function (dtMs) {
    var self = this;
    this.accumulator += Math.min(dtMs, 100);
    var steps = 0;
    while (this.accumulator >= STEP_MS && steps < 5) {
      this._applyWind();
      Engine.update(this.engine, STEP_MS);
      this._checkJoints();
      this.accumulator -= STEP_MS;
      this.stepCount++;
      steps++;
    }
    if (this.shake > 0.2) this.shake *= 0.86;
    else this.shake = 0;
  };

  Physics.prototype._applyWind = function () {
    if (!this.wind) return;
    var bodies = Composite.allBodies(this.world);
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.isStatic || b.isSleeping) continue;
      Body.applyForce(b, b.position, { x: this.wind * 0.00012 * b.mass, y: 0 });
    }
  };

  // A joint breaks when it is stretched far past its rest length. The stretch
  // is the honest signal: a structure under load pulls its welds apart.
  Physics.prototype._checkJoints = function () {
    for (var i = this.joints.length - 1; i >= 0; i--) {
      var j = this.joints[i];
      if (j.broken) continue;
      var dx = j.c.bodyB.position.x + j.c.pointB.x - (j.c.bodyA.position.x + j.c.pointA.x);
      var dy = j.c.bodyB.position.y + j.c.pointB.y - (j.c.bodyA.position.y + j.c.pointA.y);
      var len = Math.sqrt(dx * dx + dy * dy);
      var stretch = len - j.rest;
      if (stretch > j.strength) {
        j.broken = true;
        World.remove(this.world, j.c);
        this.joints.splice(i, 1);
        var x = (j.c.bodyA.position.x + j.c.bodyB.position.x) / 2;
        var y = (j.c.bodyA.position.y + j.c.bodyB.position.y) / 2;
        if (this.onJointBreak) this.onJointBreak(x, y);
        this.shake = Math.min(14, this.shake + 5);
      }
    }
  };

  // Weld two bodies at a world point with a breakable constraint.
  // strength = extra stretch (px) the weld tolerates before snapping.
  Physics.prototype.weld = function (bodyA, bodyB, wx, wy, strength) {
    var c = Constraint.create({
      bodyA: bodyA,
      pointA: { x: wx - bodyA.position.x, y: wy - bodyA.position.y },
      bodyB: bodyB,
      pointB: { x: wx - bodyB.position.x, y: wy - bodyB.position.y },
      stiffness: 0.9,
      damping: 0.08,
      length: 0
    });
    World.add(this.world, c);
    var j = { c: c, rest: 0, strength: strength, broken: false };
    this.joints.push(j);
    return j;
  };

  Physics.prototype.add = function (body) { World.add(this.world, body); return body; };
  Physics.prototype.remove = function (body) {
    // Drop every joint touching this body first.
    for (var i = this.joints.length - 1; i >= 0; i--) {
      if (this.joints[i].c.bodyA === body || this.joints[i].c.bodyB === body) {
        World.remove(this.world, this.joints[i].c);
        this.joints.splice(i, 1);
      }
    }
    World.remove(this.world, body);
  };
  Physics.prototype.clearJoints = function () {
    for (var i = 0; i < this.joints.length; i++) World.remove(this.world, this.joints[i].c);
    this.joints = [];
  };
  Physics.prototype.allBodies = function () { return Composite.allBodies(this.world); };
  Physics.prototype.setGravity = function (scale) { this.world.gravity.y = scale; };

  // Radial explosion: push every dynamic body away from (x, y).
  Physics.prototype.explode = function (x, y, radius, power) {
    var bodies = Composite.allBodies(this.world);
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.isStatic) continue;
      var dx = b.position.x - x, dy = b.position.y - y;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d > radius) continue;
      var fall = 1 - d / radius;
      var f = power * fall / b.mass;
      Body.applyForce(b, b.position, { x: (dx / d) * f, y: (dy / d) * f - f * 0.35 });
      Body.setAngularVelocity(b, b.angularVelocity + (Math.random() - 0.5) * 0.6 * fall);
    }
    this.shake = 18;
  };

  window.TY = window.TY || {};
  window.TY.Physics = Physics;
  window.TY.STEP_MS = STEP_MS;
})();
