/* parts.js — one job: define every buildable part and material, and the
   factory that spawns bodies for them. Materials differ in colour, friction,
   restitution and density, so the choice of part is a real decision. */
(function () {
  'use strict';
  var M = window.Matter;
  var Bodies = M.Bodies, Body = M.Body;

  // Material table: the physics soul of each part.
  var MATERIALS = {
    wood:  { label: 'Wood',  fill: '#b07a3e', edge: '#7d5527', friction: 0.6, frictionStatic: 0.9, restitution: 0.1, density: 0.0009, jointStrength: 14 },
    steel: { label: 'Steel', fill: '#9aa7b5', edge: '#5d6b7a', friction: 0.25, frictionStatic: 0.4, restitution: 0.05, density: 0.0022, jointStrength: 30 },
    rubber:{ label: 'Rubber',fill: '#d94f3d', edge: '#8f2f23', friction: 1.0, frictionStatic: 1.2, restitution: 0.75, density: 0.0006, jointStrength: 10 },
    iron:  { label: 'Iron',  fill: '#4a4a55', edge: '#26262e', friction: 0.4, frictionStatic: 0.6, restitution: 0.05, density: 0.004, jointStrength: 22 },
    tnt:   { label: 'TNT',   fill: '#c22e2e', edge: '#6e1414', friction: 0.5, frictionStatic: 0.7, restitution: 0.1, density: 0.0011, jointStrength: 8 }
  };

  // Part catalogue: id -> { name, material, shape, size, cost, blurb }.
  // cost is the build budget price (1 part = 1 cost unless noted).
  var PARTS = {
    beamWood:  { name: 'Wood Beam',   material: 'wood',   shape: 'rect',   w: 120, h: 16, cost: 1, blurb: 'Light, grippy, snaps under heavy load' },
    beamSteel: { name: 'Steel Beam',  material: 'steel',  shape: 'rect',   w: 120, h: 14, cost: 2, blurb: 'Heavy, strong welds, slippery' },
    boxWood:   { name: 'Wood Crate',  material: 'wood',   shape: 'rect',   w: 46,  h: 46, cost: 1, blurb: 'Light block, stacks well' },
    boxSteel:  { name: 'Steel Block', material: 'steel',  shape: 'rect',   w: 44,  h: 44, cost: 2, blurb: 'Heavy anchor, hard to move' },
    ball:      { name: 'Rubber Ball', material: 'rubber', shape: 'circle', r: 22, cost: 1, blurb: 'Very bouncy, rolls anywhere' },
    wheel:     { name: 'Wheel',       material: 'rubber', shape: 'circle', r: 26, cost: 1, blurb: 'Rolls — build vehicles with it' },
    weight:    { name: 'Iron Weight', material: 'iron',   shape: 'circle', r: 24, cost: 2, blurb: 'The hammer — crushes towers' },
    tnt:       { name: 'TNT Crate',   material: 'tnt',    shape: 'rect',   w: 40,  h: 40, cost: 2, blurb: 'Detonate it for a big radial blast' }
  };

  function materialOf(partId) { return MATERIALS[PARTS[partId].material]; }

  // Spawn a body for partId at (x, y) rotated by angle (radians).
  // opts: { isStatic, label, group } — extra flags the caller needs.
  function createPart(partId, x, y, angle, opts) {
    var def = PARTS[partId];
    var mat = MATERIALS[def.material];
    opts = opts || {};
    var common = {
      angle: angle || 0,
      friction: mat.friction,
      frictionStatic: mat.frictionStatic,
      restitution: mat.restitution,
      density: mat.density,
      // NOTE: never create a part with isStatic:true in the options — Matter
      // then never records _original, so a later setStatic(false) leaves the
      // mass at Infinity and the solver produces NaN on contact. Parts are
      // always born dynamic; the builder freezes them with setStatic(true).
      label: opts.label || ('part:' + partId),
      collisionFilter: { group: opts.group || 0 }
    };
    var body;
    if (def.shape === 'circle') body = Bodies.circle(x, y, def.r, common);
    else body = Bodies.rectangle(x, y, def.w, def.h, common);
    body.plugin = body.plugin || {};
    body.plugin.partId = partId;
    body.plugin.material = def.material;
    body.plugin.jointStrength = mat.jointStrength;
    body.plugin.isPlayerPart = !opts.scenery;
    body.plugin.isTnt = partId === 'tnt';
    body.plugin.spawnedAt = Date.now();
    return body;
  }

  // Footprint of a part at an angle, for the ghost preview and overlap tests.
  function partSize(partId) {
    var d = PARTS[partId];
    return d.shape === 'circle' ? { w: d.r * 2, h: d.r * 2, r: d.r } : { w: d.w, h: d.h, r: 0 };
  }

  window.TY = window.TY || {};
  window.TY.PARTS = PARTS;
  window.TY.MATERIALS = MATERIALS;
  window.TY.createPart = createPart;
  window.TY.partSize = partSize;
  window.TY.materialOf = materialOf;
})();
