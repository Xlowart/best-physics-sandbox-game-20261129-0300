/* missions.js — one job: the goals beyond free play. Each mission defines
   its scenery, its win condition, its star rule, and its live progress text.
   The game core (main.js) only calls setup / update / stars. */
(function () {
  'use strict';
  var M = window.Matter;
  var Bodies = M.Bodies, Body = M.Body, Constraint = M.Constraint;

  var GROUND_Y = 660; // top surface of the ground
  var WORLD_W = 1280, WORLD_H = 720;

  function groundRect(x, w) {
    return Bodies.rectangle(x + w / 2, GROUND_Y + 30, w, 60, {
      isStatic: true, label: 'scenery:ground', friction: 0.9, restitution: 0
    });
  }

  function wall(x, y, w, h) {
    return Bodies.rectangle(x, y, w, h, { isStatic: true, label: 'scenery:wall', friction: 0.1 });
  }

  function towerBlock(x, y, mat) {
    var b = Bodies.rectangle(x, y, 46, 46, {
      label: 'tower',
      friction: mat === 'steel' ? 0.25 : 0.6,
      restitution: 0.05,
      density: mat === 'steel' ? 0.0022 : 0.0009
    });
    b.plugin = b.plugin || {};
    b.plugin.material = mat;
    b.plugin.isTowerBlock = true;
    return b;
  }

  // ---------------------------------------------------------------- mission 1
  var TOWER = {
    id: 'tower',
    name: 'Mission 1 · Topple the Tower',
    short: '1 · Tower',
    objective: 'Knock at least 80% of the tower blocks off their platform. Build a launcher, a ram, a catapult — or just drop iron weights on it. Joints snap under stress, so brace your build.',
    budget: 12,
    setup: function (G) {
      G.addScenery(groundRect(0, WORLD_W));
      G.addScenery(wall(-10, 360, 20, 720));
      G.addScenery(wall(WORLD_W + 10, 360, 20, 720));
      // Platform the tower stands on.
      var plat = Bodies.rectangle(1040, 530, 280, 20, { isStatic: true, label: 'scenery:platform', friction: 0.8 });
      plat.plugin = { material: 'stone' };
      G.addScenery(plat);
      var leg = Bodies.rectangle(1040, 600, 40, 140, { isStatic: true, label: 'scenery:leg' });
      leg.plugin = { material: 'stone' };
      G.addScenery(leg);
      // The tower: 3 wide, 4 tall, wood with a steel cap row.
      var blocks = [];
      for (var row = 0; row < 4; row++) {
        for (var col = 0; col < 3; col++) {
          var mat = row === 3 ? 'steel' : 'wood';
          var b = towerBlock(994 + col * 47, 497 - row * 47, mat);
          G.addScenery(b);
          G.freezable(b);
          blocks.push(b);
        }
      }
      G.missionState.blocks = blocks;
      G.missionState.total = blocks.length;
      return { blocks: blocks };
    },
    update: function (G) {
      var st = G.missionState, fallen = 0;
      for (var i = 0; i < st.blocks.length; i++) {
        if (st.blocks[i].position.y > 560) fallen++;
      }
      st.fallen = fallen;
      var pct = Math.round((fallen / st.total) * 100);
      G.progressText = fallen + ' / ' + st.total + ' blocks down (' + pct + '%) — need 80%';
      if (fallen / st.total >= 0.8) return { won: true, detail: fallen + ' of ' + st.total + ' blocks toppled' };
      return { won: false };
    },
    stars: function (G) {
      var cost = G.playerCost();
      if (cost <= 6) return 3;
      if (cost <= 10) return 2;
      return 1;
    }
  };

  // ---------------------------------------------------------------- mission 2
  var BRIDGE = {
    id: 'bridge',
    name: 'Mission 2 · Bridge the Gap',
    short: '2 · Bridge',
    objective: 'A cart must cross the gap to the green goal. Build a bridge from beams — welds snap under the cart, so triangulate! Press PLAY and the cart drives itself.',
    budget: 12,
    setup: function (G) {
      G.addScenery(groundRect(0, 560));
      G.addScenery(groundRect(800, 480));
      G.addScenery(wall(-10, 360, 20, 720));
      G.addScenery(wall(WORLD_W + 10, 360, 20, 720));
      // The cart: steel chassis + two rubber wheels on axle welds.
      var chassis = Bodies.rectangle(300, 612, 96, 22, { label: 'cart', friction: 0.3, density: 0.0012 });
      chassis.plugin = { material: 'steel' };
      var wheelL = Bodies.circle(268, 634, 22, { label: 'cart-wheel', friction: 0.9, restitution: 0.1, density: 0.001 });
      wheelL.plugin = { material: 'rubber' };
      var wheelR = Bodies.circle(332, 634, 22, { label: 'cart-wheel', friction: 0.9, restitution: 0.1, density: 0.001 });
      wheelR.plugin = { material: 'rubber' };
      G.addScenery(chassis); G.addScenery(wheelL); G.addScenery(wheelR);
      G.freezable(chassis); G.freezable(wheelL); G.freezable(wheelR);
      var axleL = Constraint.create({ bodyA: chassis, pointA: { x: -32, y: 10 }, bodyB: wheelL, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
      var axleR = Constraint.create({ bodyA: chassis, pointA: { x: 32, y: 10 }, bodyB: wheelR, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
      G.physics.add(axleL); G.physics.add(axleR);
      G.missionState.cart = { chassis: chassis, wheels: [wheelL, wheelR], axles: [axleL, axleR] };
      G.zones.push({ shape: 'rect', x: 820, y: 560, w: 300, h: 100, color: '#58c96b', label: 'GOAL — get the cart here' });
      G.zones.push({ shape: 'rect', x: 560, y: 660, w: 240, h: 60, color: '#d94f3d', label: 'THE GAP' });
      return {};
    },
    update: function (G) {
      var cart = G.missionState.cart;
      var c = cart.chassis;
      // Motor: spin the wheels, nudge the chassis forward.
      if (G.status === 'running') {
        Body.setAngularVelocity(cart.wheels[0], 0.55);
        Body.setAngularVelocity(cart.wheels[1], 0.55);
        Body.applyForce(c, c.position, { x: 0.00035 * c.mass, y: 0 });
      }
      var x = c.position.x, y = c.position.y;
      if (x > 860 && y < 650) return { won: true, detail: 'Cart crossed the gap!' };
      if (y > 700) {
        G.progressText = 'The cart fell into the gap. Reset and brace the bridge!';
        return { lost: true, detail: 'Cart lost in the gap' };
      }
      G.progressText = 'Cart at x=' + Math.round(x) + ' — goal past x=860';
      return { won: false };
    },
    stars: function (G) {
      var cost = G.playerCost();
      if (cost <= 6) return 3;
      if (cost <= 10) return 2;
      return 1;
    }
  };

  // ---------------------------------------------------------------- mission 3
  var LAUNCH = {
    id: 'launch',
    name: 'Mission 3 · Launch the Cargo',
    short: '3 · Launch',
    objective: 'Land the cargo ball in the green ring on the high platform. Build a ramp to the spring pad — the pad bounces the cargo up and over. TNT works too, if you dare.',
    budget: 12,
    setup: function (G) {
      G.addScenery(groundRect(0, WORLD_W));
      G.addScenery(wall(-10, 360, 20, 720));
      G.addScenery(wall(WORLD_W + 10, 360, 20, 720));
      // High platform holding the target ring.
      var plat = Bodies.rectangle(1080, 330, 220, 20, { isStatic: true, label: 'scenery:platform', friction: 0.8 });
      plat.plugin = { material: 'stone' };
      G.addScenery(plat);
      var leg = Bodies.rectangle(1080, 495, 40, 330, { isStatic: true, label: 'scenery:leg' });
      leg.plugin = { material: 'stone' };
      G.addScenery(leg);
      // The spring pad: a steep static ramp with a huge bounce. Wide, so a
      // cargo dropping off the ramp lands on it, not beside it.
      var pad = Bodies.rectangle(380, 595, 220, 18, { isStatic: true, angle: -0.6, label: 'scenery:pad', friction: 0.1, restitution: 1.5 });
      pad.plugin = { material: 'glass' };
      G.addScenery(pad);
      var padBase = Bodies.rectangle(380, 650, 220, 16, { isStatic: true, label: 'scenery:padbase' });
      padBase.plugin = { material: 'stone' };
      G.addScenery(padBase);
      // The cargo: a rubber ball on a ledge, waiting for a ramp.
      var cargo = Bodies.circle(150, 300, 22, { label: 'cargo', friction: 0.8, restitution: 0.6, density: 0.001 });
      cargo.plugin = { material: 'rubber', isCargo: true };
      G.addScenery(cargo);
      G.freezable(cargo);
      var ledge = Bodies.rectangle(150, 330, 90, 14, { isStatic: true, angle: 0.14, label: 'scenery:ledge', friction: 0.8 });
      ledge.plugin = { material: 'stone' };
      G.addScenery(ledge);
      var post = Bodies.rectangle(150, 495, 18, 330, { isStatic: true, label: 'scenery:post' });
      post.plugin = { material: 'stone' };
      G.addScenery(post);
      G.missionState.cargo = cargo;
      G.missionState.holdSteps = 0;
      G.zones.push({ shape: 'circle', x: 1080, y: 290, r: 70, color: '#58c96b', label: 'TARGET RING' });
      G.zones.push({ shape: 'rect', x: 300, y: 540, w: 200, h: 40, color: '#bfe3ea', label: 'SPRING PAD' });
      return {};
    },
    update: function (G) {
      var st = G.missionState;
      var c = st.cargo;
      // Spring-pad launch: a cargo that reaches the pad is fired toward the
      // ring with a fixed, calibrated impulse — the pad is a launcher, not a
      // passive bounce, so a well-built ramp always has a fair shot.
      if (st.padCooldown > 0) st.padCooldown--;
      else if (c.position.x > 300 && c.position.x < 480 && c.position.y > 520 && c.position.y < 660 && c.velocity.y > -1) {
        Body.setVelocity(c, { x: 7.5, y: -14 });
        Body.setAngularVelocity(c, 0.4);
        st.padCooldown = 45;
        if (G.onPadLaunch) G.onPadLaunch(c.position.x, c.position.y);
      }
      var dx = c.position.x - 1080, dy = c.position.y - 290;
      var inside = (dx * dx + dy * dy) < 70 * 70;
      var speed = Math.hypot(c.velocity.x, c.velocity.y);
      if (inside && speed < 3.5) {
        st.holdSteps++;
        G.progressText = 'Cargo in the ring… hold it! (' + Math.ceil(st.holdSteps / 60) + 's)';
        if (st.holdSteps >= 30) return { won: true, detail: 'Cargo landed in the ring!' };
      } else {
        st.holdSteps = 0;
        G.progressText = 'Cargo at (' + Math.round(c.position.x) + ', ' + Math.round(c.position.y) + ') — ring is at (1080, 290)';
      }
      if (c.position.y > 700) {
        G.progressText = 'Cargo rolled away. Reset and try a new ramp!';
        return { lost: true, detail: 'Cargo lost off the yard' };
      }
      return { won: false };
    },
    stars: function (G) {
      var cost = G.playerCost();
      if (cost <= 5) return 3;
      if (cost <= 9) return 2;
      return 1;
    }
  };

  // ---------------------------------------------------------------- free play
  var FREE = {
    id: 'free',
    name: 'Free Play · The Yard',
    short: 'Free Play',
    objective: 'No goal, no budget — pure chaos. Build anything, blow up TNT, and watch it all come down. Big impacts score chaos points.',
    budget: 999,
    setup: function (G) {
      G.addScenery(groundRect(0, WORLD_W));
      G.addScenery(wall(-10, 360, 20, 720));
      G.addScenery(wall(WORLD_W + 10, 360, 20, 720));
      // A starter pyramid to knock over, just for fun.
      var blocks = [];
      var rows = [[640], [617, 663], [594, 640, 686]];
      for (var r = 0; r < rows.length; r++) {
        for (var c = 0; c < rows[r].length; c++) {
          var b = Bodies.rectangle(rows[r][c], 637 - r * 47, 44, 44, { label: 'pyramid', friction: 0.6, density: 0.0009 });
          b.plugin = { material: 'wood' };
          G.addScenery(b);
          G.freezable(b);
          blocks.push(b);
        }
      }
      G.missionState.blocks = blocks;
      G.zones.push({ shape: 'rect', x: 560, y: 480, w: 240, h: 40, color: '#ffd23f', label: 'KNOCK THE PYRAMID!' });
      return {};
    },
    update: function (G) {
      var knocked = 0;
      var blocks = G.missionState.blocks || [];
      for (var i = 0; i < blocks.length; i++) {
        if (Math.abs(blocks[i].angle) > 0.5 || blocks[i].position.y > 640) knocked++;
      }
      G.progressText = 'Pyramid blocks disturbed: ' + knocked + ' / ' + blocks.length + ' · Chaos score: ' + G.score;
      return { won: false };
    },
    stars: function () { return 0; }
  };

  var MISSIONS = { tower: TOWER, bridge: BRIDGE, launch: LAUNCH, free: FREE };
  var ORDER = ['tower', 'bridge', 'launch', 'free'];

  window.TY = window.TY || {};
  window.TY.MISSIONS = MISSIONS;
  window.TY.MISSION_ORDER = ORDER;
  window.TY.GROUND_Y = GROUND_Y;
  window.TY.WORLD_W = WORLD_W;
  window.TY.WORLD_H = WORLD_H;
})();
