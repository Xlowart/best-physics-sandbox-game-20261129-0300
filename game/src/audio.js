/* audio.js — one job: every sound in the game, synthesized live with
   WebAudio. No audio files, no network. A tiny synth kit: thud, crack,
   boom, click, pop, and a success arpeggio. */
(function () {
  'use strict';

  function AudioKit() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
  }

  AudioKit.prototype._ensure = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    return true;
  };

  AudioKit.prototype.unlock = function () { this._ensure(); };

  AudioKit.prototype._noiseBuffer = function (seconds) {
    var len = Math.max(1, Math.floor(this.ctx.sampleRate * seconds));
    var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  };

  AudioKit.prototype._tone = function (freqA, freqB, dur, type, vol, when) {
    var t0 = this.ctx.currentTime + (when || 0);
    var o = this.ctx.createOscillator();
    var g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freqA, t0);
    if (freqB !== null) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  };

  AudioKit.prototype._noise = function (dur, filterFreq, type, vol, when) {
    var t0 = this.ctx.currentTime + (when || 0);
    var src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur + 0.05);
    var f = this.ctx.createBiquadFilter();
    f.type = type || 'lowpass';
    f.frequency.value = filterFreq;
    var g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  };

  // Impact thud: louder + lower with more energy (0..1).
  AudioKit.prototype.thud = function (energy) {
    if (!this.enabled || !this._ensure()) return;
    var e = Math.min(1, Math.max(0.05, energy));
    this._tone(140 - 60 * e, 45, 0.14 + 0.1 * e, 'sine', 0.25 + 0.45 * e);
    this._noise(0.08, 500, 'lowpass', 0.12 * e);
  };

  // Wood joint snapping.
  AudioKit.prototype.crack = function () {
    if (!this.enabled || !this._ensure()) return;
    this._noise(0.09, 2400, 'highpass', 0.35);
    this._noise(0.06, 900, 'bandpass', 0.25);
  };

  // TNT explosion.
  AudioKit.prototype.boom = function () {
    if (!this.enabled || !this._ensure()) return;
    this._tone(120, 28, 0.7, 'sine', 0.9);
    this._noise(0.6, 700, 'lowpass', 0.8);
    this._noise(0.25, 3000, 'highpass', 0.3);
  };

  AudioKit.prototype.click = function () {
    if (!this.enabled || !this._ensure()) return;
    this._tone(880, 660, 0.05, 'square', 0.08);
  };

  AudioKit.prototype.place = function () {
    if (!this.enabled || !this._ensure()) return;
    this._tone(520, 340, 0.07, 'triangle', 0.18);
  };

  AudioKit.prototype.pop = function () {
    if (!this.enabled || !this._ensure()) return;
    this._tone(300, 700, 0.09, 'sine', 0.2);
  };

  // Mission complete: bright little arpeggio.
  AudioKit.prototype.fanfare = function (stars) {
    if (!this.enabled || !this._ensure()) return;
    var notes = [523.25, 659.25, 783.99, 1046.5];
    for (var i = 0; i < notes.length; i++) this._tone(notes[i], null, 0.22, 'triangle', 0.22, i * 0.11);
    if (stars >= 3) this._tone(1318.5, null, 0.4, 'triangle', 0.2, 0.5);
  };

  AudioKit.prototype.setEnabled = function (on) { this.enabled = !!on; };

  window.TY = window.TY || {};
  window.TY.AudioKit = AudioKit;
})();
