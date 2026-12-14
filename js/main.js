(function(){
"use strict";
var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- MONEY marquee fill ---------- */
document.querySelectorAll("[data-money]").forEach(function(el){
  var half = "MONEY ✦ ".repeat(16);
  el.textContent = half + half;
});
document.querySelectorAll("[data-topics]").forEach(function(el){
  var half = "CREDIT SCORE ✦ SIP ✦ MUTUAL FUNDS ✦ PAPER TRADING ✦ GOAL POTS ✦ SQUAD STREAKS ✦ ";
  el.textContent = half + half;
});

/* =====================================================================
   MUSIC SOURCE — SWAP YOUR SONG HERE
   Drop the song file into the assets/ folder, then set the path below,
   e.g.  var LUMIO_AUDIO_SRC = "assets/lumio-theme.mp3";
   While it is empty (""), the page plays the built-in synthesized
   "money money money" chant placeholder instead. The toggle button,
   reveal timing and coin burst work the same either way.
   ===================================================================== */
var LUMIO_AUDIO_SRC = (window.LUMIO_SOUND&&window.LUMIO_SOUND.audioSrc)||"";
var LUMIO_AUDIO_LOOP = !!(window.LUMIO_SOUND&&window.LUMIO_SOUND.loop);
var LUMIO_AUDIO_VOLUME = (window.LUMIO_SOUND&&window.LUMIO_SOUND.volume!=null)?window.LUMIO_SOUND.volume:0.85;

/* ---------- Original WebAudio money-funk groove (no copyrighted music/samples) ----------
   Entrance-style original composition in E minor, 106 BPM with swing:
   layered kick/snare/clap, metallic hats, saturated funk bass, brass stabs,
   Rhodes comping, muted guitar chicks, a lead hook in the second half,
   coin/cash-register sparkle, generated-impulse reverb, dotted-8th delay,
   sidechain ducking, a build-up -> drop intro on reveal, and an original
   formant-synthesized 'money money money money money' chant hook that
   plays ONCE (half a line, a few seconds) and then stops. No looping. */
var Music = {
  ctx:null, master:null, drumBus:null, musicBus:null, duck:null,
  verbIn:null, delayIn:null, noiseBuf:null, voices:[],
  playing:false, step:0, timer:null, nextTime:0, endTime:0, bpm:106, totalSteps:24,
  audioEl:null, fileFailed:false,

  /* ----- user-supplied song file (see LUMIO_AUDIO_SRC above) ----- */
  useFile:function(){ return !!LUMIO_AUDIO_SRC && !this.fileFailed; },
  startFile:function(withIntro){
    var self = this;
    if(!this.audioEl){
      this.audioEl = new Audio(LUMIO_AUDIO_SRC);
      this.audioEl.preload = "auto";
      this.audioEl.loop = LUMIO_AUDIO_LOOP;
      this.audioEl.volume = LUMIO_AUDIO_VOLUME;
      this.audioEl.addEventListener("ended", function(){
        self.playing = false; updateSoundBtn();
      });
      this.audioEl.addEventListener("error", function(){
        /* file missing/unplayable -> fall back to the chant placeholder */
        if(self.playing && self.useFile()){
          self.fileFailed = true; self.playing = false; self.start(false);
        }
      });
    }
    try{ this.audioEl.currentTime = 0; }catch(e){}
    this.playing = true;
    var p = this.audioEl.play();
    if(p && p.catch) p.catch(function(){
      if(self.useFile()){ self.fileFailed = true; self.playing = false; self.start(false); }
    });
    updateSoundBtn();
    return withIntro ? 0.4 : 0.1;
  },

  init:function(){
    if(this.ctx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return false;
    var ctx = this.ctx = new AC();

    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 5;
    comp.attack.value = 0.003; comp.release.value = 0.18;
    comp.connect(ctx.destination);

    this.master = ctx.createGain(); this.master.gain.value = 0.0001;
    this.master.connect(comp);

    this.drumBus = ctx.createGain(); this.drumBus.gain.value = 0.92;
    this.drumBus.connect(this.master);

    /* sidechain duck sits between the musical parts and the master */
    this.duck = ctx.createGain(); this.duck.gain.value = 1;
    this.duck.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.9;
    this.musicBus.connect(this.duck);

    /* generated stereo impulse reverb */
    var len = Math.floor(ctx.sampleRate * 1.9);
    var imp = ctx.createBuffer(2, len, ctx.sampleRate);
    for(var ch=0; ch<2; ch++){
      var d = imp.getChannelData(ch);
      for(var i=0; i<len; i++) d[i] = (Math.random()*2-1) * Math.pow(1 - i/len, 2.7);
    }
    var verb = ctx.createConvolver(); verb.buffer = imp;
    var verbOut = ctx.createGain(); verbOut.gain.value = 0.5;
    var verbLP = ctx.createBiquadFilter(); verbLP.type = "lowpass"; verbLP.frequency.value = 5200;
    verb.connect(verbLP); verbLP.connect(verbOut); verbOut.connect(this.master);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 1; this.verbIn.connect(verb);

    /* dotted-8th echo for lead / brass / coins */
    var delay = ctx.createDelay(1); delay.delayTime.value = (60/this.bpm/4) * 3;
    var fb = ctx.createGain(); fb.gain.value = 0.32;
    var dLP = ctx.createBiquadFilter(); dLP.type = "lowpass"; dLP.frequency.value = 2800;
    var dOut = ctx.createGain(); dOut.gain.value = 0.34;
    delay.connect(dLP); dLP.connect(fb); fb.connect(delay);
    delay.connect(dOut); dOut.connect(this.master);
    this.delayIn = ctx.createGain(); this.delayIn.gain.value = 1; this.delayIn.connect(delay);

    /* shared white-noise buffer */
    var nlen = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
    var nd = this.noiseBuf.getChannelData(0);
    for(var j=0; j<nlen; j++) nd[j] = Math.random()*2-1;
    return true;
  },

  mtof:function(m){ return 440 * Math.pow(2, (m-69)/12); },
  stepDur:function(){ return 60/this.bpm/4; },
  track:function(src,end){ src._end = end; this.voices.push(src); },

  /* gain envelope: attack -> optional sustain -> release. Returns the node. */
  env:function(time,peak,attack,dur,sustain){
    var g = this.ctx.createGain(), a = Math.min(attack, dur*0.5);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(peak,0.0002), time+a);
    if(sustain){
      g.gain.exponentialRampToValueAtTime(Math.max(peak*sustain,0.0002), time + dur*0.65);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, time+dur);
    return g;
  },
  send:function(node,verbAmt,delayAmt){
    if(verbAmt){ var v=this.ctx.createGain(); v.gain.value=verbAmt; node.connect(v); v.connect(this.verbIn); }
    if(delayAmt){ var d=this.ctx.createGain(); d.gain.value=delayAmt; node.connect(d); d.connect(this.delayIn); }
  },
  osc:function(type,freq,time,dur){
    var o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, time);
    o.start(time); o.stop(time+dur+0.05); this.track(o, time+dur+0.05);
    return o;
  },
  noise:function(time,dur){
    var s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    s.start(time, Math.random()*1.5); s.stop(time+dur+0.05); this.track(s, time+dur+0.05);
    return s;
  },
  filter:function(type,freq,q){
    var f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    if(q) f.Q.value = q;
    return f;
  },

  /* ----- drums ----- */
  kick:function(time,vel){
    vel = vel || 1;
    var o = this.osc("sine", 152, time, 0.26);
    o.frequency.exponentialRampToValueAtTime(44, time+0.11);
    var g = this.env(time, 0.88*vel, 0.002, 0.26);
    o.connect(g); g.connect(this.drumBus);
    var sub = this.osc("sine", 55, time, 0.2);
    var sg = this.env(time, 0.34*vel, 0.003, 0.2);
    sub.connect(sg); sg.connect(this.drumBus);
    var click = this.noise(time, 0.02);
    var cf = this.filter("bandpass", 2600, 0.8);
    var cg = this.env(time, 0.1*vel, 0.001, 0.02);
    click.connect(cf); cf.connect(cg); cg.connect(this.drumBus);
    /* sidechain: dip the musical bus under every kick */
    this.duck.gain.setValueAtTime(0.66, time);
    this.duck.gain.linearRampToValueAtTime(1, time+0.17);
  },
  snare:function(time,vel){
    vel = vel || 1;
    var n = this.noise(time, 0.18);
    var f = this.filter("bandpass", 1850, 0.7);
    var g = this.env(time, 0.42*vel, 0.001, 0.18);
    n.connect(f); f.connect(g); g.connect(this.drumBus); this.send(g, 0.22, 0);
    var n2 = this.noise(time, 0.09);
    var f2 = this.filter("highpass", 5200);
    var g2 = this.env(time, 0.1*vel, 0.001, 0.09);
    n2.connect(f2); f2.connect(g2); g2.connect(this.drumBus);
    var body = this.osc("triangle", 196, time, 0.1);
    body.frequency.exponentialRampToValueAtTime(142, time+0.08);
    var bg = this.env(time, 0.24*vel, 0.001, 0.1);
    body.connect(bg); bg.connect(this.drumBus);
    if(vel > 0.8){ /* layered clap on the big backbeats */
      for(var i=0;i<3;i++){
        var t = time + i*0.013;
        var cn = this.noise(t, 0.12);
        var cf = this.filter("bandpass", 1250, 1.4);
        var cg = this.env(t, 0.13*vel, 0.001, i===2 ? 0.16 : 0.05);
        cn.connect(cf); cf.connect(cg); cg.connect(this.drumBus); this.send(cg, 0.3, 0);
      }
    }
  },
  hat:function(time,open,vel){
    var dur = open ? 0.24 : 0.045;
    var hp = this.filter("highpass", 7800);
    var lp = this.filter("lowpass", 12400);
    var g = this.env(time, (open?0.085:0.062)*vel, 0.001, dur);
    hp.connect(lp); lp.connect(g); g.connect(this.drumBus);
    var freqs = [587,845,1109,1479,1975,2637];
    for(var i=0;i<freqs.length;i++){
      var o = this.osc("square", freqs[i], time, dur);
      var og = this.ctx.createGain(); og.gain.value = 1/freqs.length;
      o.connect(og); og.connect(hp);
    }
  },
  tamb:function(time,vel){
    var hp = this.filter("highpass", 6800);
    var g = this.env(time, 0.045*vel, 0.002, 0.13);
    hp.connect(g); g.connect(this.drumBus); this.send(g, 0.25, 0);
    var freqs = [5233, 6593, 7840, 10465];
    for(var i=0;i<freqs.length;i++){
      var o = this.osc("square", freqs[i], time, 0.13);
      var og = this.ctx.createGain(); og.gain.value = 1/freqs.length;
      o.connect(og); og.connect(hp);
    }
  },
  crash:function(time,vel){
    var n = this.noise(time, 1.5);
    var hp = this.filter("highpass", 6200);
    var lp = this.filter("lowpass", 10800);
    var g = this.env(time, 0.13*vel, 0.002, 1.5);
    n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(this.drumBus); this.send(g, 0.35, 0);
  },

  /* ----- musical parts ----- */
  bass:function(time,midi,dur,vel){
    var freq = this.mtof(midi);
    var lp = this.filter("lowpass", 1050, 3.2);
    lp.frequency.setValueAtTime(1050, time);
    lp.frequency.exponentialRampToValueAtTime(240, time + Math.min(dur, 0.28));
    var g = this.env(time, 0.4*vel, 0.004, dur, 0.55);
    lp.connect(g); g.connect(this.musicBus);
    var saw = this.osc("sawtooth", freq, time, dur);
    saw.frequency.setValueAtTime(this.mtof(midi-3), time);
    saw.frequency.exponentialRampToValueAtTime(freq, time+0.055);
    var sg = this.ctx.createGain(); sg.gain.value = 0.55;
    saw.connect(sg); sg.connect(lp);
    var sub = this.osc("sine", freq, time, dur);
    sub.frequency.setValueAtTime(this.mtof(midi-3), time);
    sub.frequency.exponentialRampToValueAtTime(freq, time+0.055);
    var ug = this.ctx.createGain(); ug.gain.value = 0.85;
    sub.connect(ug); ug.connect(g);
  },
  brass:function(time,midis,dur,vel,attack){
    var lp = this.filter("lowpass", 2900, 0.6);
    lp.frequency.setValueAtTime(2900, time);
    lp.frequency.exponentialRampToValueAtTime(1050, time + dur);
    var g = this.env(time, 0.34*vel, attack || 0.012, dur, 0.5);
    lp.connect(g); g.connect(this.musicBus); this.send(g, 0.4, 0.14);
    var self = this;
    midis.forEach(function(m){
      [-7, 7].forEach(function(det){
        var o = self.osc("sawtooth", self.mtof(m), time, dur);
        o.detune.setValueAtTime(det-38, time);
        o.detune.linearRampToValueAtTime(det, time+0.07);
        var og = self.ctx.createGain(); og.gain.value = 1/(midis.length*2);
        o.connect(og); og.connect(lp);
      });
    });
  },
  keys:function(time,midis,vel){
    var lp = this.filter("lowpass", 2400);
    var g = this.env(time, 0.16*vel, 0.003, 0.55);
    lp.connect(g); g.connect(this.musicBus); this.send(g, 0.45, 0.1);
    var self = this;
    midis.forEach(function(m){
      var o = self.osc("sine", self.mtof(m), time, 0.55);
      var og = self.ctx.createGain(); og.gain.value = 1/midis.length;
      o.connect(og); og.connect(lp);
      var h = self.osc("triangle", self.mtof(m)*2, time, 0.3);
      var hg = self.ctx.createGain(); hg.gain.value = 0.22/midis.length;
      h.connect(hg); hg.connect(lp);
    });
  },
  chick:function(time,midis,vel){ /* muted funk-guitar chick */
    var bp = this.filter("bandpass", 1450, 1.1);
    var g = this.env(time, 0.11*vel, 0.001, 0.07);
    bp.connect(g); g.connect(this.musicBus);
    var self = this;
    midis.forEach(function(m){
      var o = self.osc("sawtooth", self.mtof(m), time, 0.07);
      var og = self.ctx.createGain(); og.gain.value = 1/midis.length;
      o.connect(og); og.connect(bp);
    });
  },
  lead:function(time,midi,dur,vel){
    var lp = this.filter("lowpass", 3400, 0.5);
    var g = this.env(time, 0.15*vel, 0.012, dur, 0.6);
    lp.connect(g); g.connect(this.musicBus); this.send(g, 0.3, 0.5);
    var o = this.osc("triangle", this.mtof(midi), time, dur);
    o.connect(lp);
    var sq = this.osc("square", this.mtof(midi-12), time, dur);
    var sg = this.ctx.createGain(); sg.gain.value = 0.16;
    sq.connect(sg); sg.connect(lp);
    var lfo = this.osc("sine", 5.6, time, dur);
    var lg = this.ctx.createGain();
    lg.gain.setValueAtTime(0.0001, time);
    lg.gain.exponentialRampToValueAtTime(7, time + Math.min(dur, 0.35));
    lfo.connect(lg); lg.connect(o.detune);
  },
  bell:function(time,midi,vel){ /* coin sparkle — soft sine partials, never harsh */
    var f = this.mtof(midi), dur = 0.42;
    var g = this.env(time, 0.11*vel, 0.001, dur);
    g.connect(this.musicBus); this.send(g, 0.55, 0.22);
    var parts = [[1,1],[2.76,0.32],[5.4,0.1]];
    for(var i=0;i<parts.length;i++){
      var o = this.osc("sine", f*parts[i][0], time, dur);
      var og = this.ctx.createGain(); og.gain.value = parts[i][1];
      o.connect(og); og.connect(g);
    }
  },
  register:function(time){ /* cash-drawer thock + two-tone ding */
    var n = this.noise(time, 0.09);
    var lp = this.filter("lowpass", 900);
    var g = this.env(time, 0.16, 0.001, 0.09);
    n.connect(lp); lp.connect(g); g.connect(this.drumBus);
    this.bell(time+0.05, 88, 0.85);
    this.bell(time+0.14, 95, 0.75);
  },

  /* ----- original synthesized chant voice (formant synthesis, no samples) -----
     "money" = nasal murmur + "muh" vowel + nasal + "nee" vowel, with a
     quieter octave-up harmony voice so it feels like a small group chant. */
  chantSyllable:function(time,midi,dur,formants,vel,glideTo){
    var src = this.osc("sawtooth", this.mtof(midi), time, dur);
    src.frequency.exponentialRampToValueAtTime(this.mtof(glideTo || midi), time+dur);
    var g = this.env(time, 0.36*vel, 0.028, dur, 0.72);
    g.connect(this.musicBus); this.send(g, 0.38, 0.16);
    for(var i=0;i<formants.length;i++){
      var bp = this.filter("bandpass", formants[i][0], formants[i][2]);
      var fg = this.ctx.createGain(); fg.gain.value = formants[i][1];
      src.connect(bp); bp.connect(fg); fg.connect(g);
    }
    var sub = this.osc("sine", this.mtof(midi), time, dur);
    var sg = this.env(time, 0.1*vel, 0.02, dur, 0.7);
    sub.connect(sg); sg.connect(this.musicBus);
    var breath = this.noise(time, dur);
    var bf = this.filter("bandpass", formants[1][0], 1.2);
    var bg = this.env(time, 0.014*vel, 0.03, dur);
    breath.connect(bf); bf.connect(bg); bg.connect(this.musicBus);
  },
  nasal:function(time,midi,dur,vel){
    var o = this.osc("sawtooth", this.mtof(midi), time, dur);
    var lp = this.filter("lowpass", 520);
    var g = this.env(time, 0.16*vel, 0.015, dur, 0.8);
    o.connect(lp); lp.connect(g); g.connect(this.musicBus);
    var s = this.osc("sine", this.mtof(midi), time, dur);
    var sg = this.env(time, 0.12*vel, 0.015, dur, 0.8);
    s.connect(sg); sg.connect(this.musicBus);
  },
  chantWord:function(time,midi,vel,long){
    var uh = [[640,1,7],[1190,0.55,9],[2390,0.22,11]];
    var ee = [[270,0.85,7],[2290,0.7,10],[3010,0.3,12]];
    var self = this;
    [[0,0,1],[12,0.014,0.42]].forEach(function(v){
      var t = time + v[1], m = midi + v[0], k = vel * v[2];
      self.nasal(t, m, 0.075, k);                                   /* m- */
      self.chantSyllable(t+0.055, m, 0.2, uh, k, m);                /* -uh */
      self.nasal(t+0.215, m+2, 0.06, k);                            /* n- */
      self.chantSyllable(t+0.26, m+2, long ? 0.42 : 0.25, ee, k, m+3); /* -ee */
    });
  },

  /* ----- arrangement: finite — chant bar + answer + final hit -----
     Short form (24 steps): chant bar, answer half-bar, final hit.
     Long form (64 steps, for the 10-second strap): the chant still plays
     once, then the groove carries the strap to its final hit. */
  scheduleStep:function(step,time){
    var sd = this.stepDur();
    if(step === this.totalSteps){ /* final hit */
      this.kick(time, 1);
      this.crash(time, 0.75);
      this.brass(time, [55,59,62,66], sd*5, 1);
      this.bass(time, 40, sd*4, 1);
      this.register(time + 0.2);
      return;
    }
    var bar = Math.floor(step/16), s = step % 16;
    var chordIdx = [0,3,2,3][bar % 4]; /* Em9 chant, D9 answer, C, D9 */
    if(s % 2 === 1) time += sd * 0.14; /* swing */
    var rnd = Math.abs(Math.sin(step*127.1) * 43758.5453) % 1;

    var roots  = [40, 40, 36, 38];
    var brassV = [[55,59,62,66],[55,59,62,66],[52,55,59,62],[54,57,60,64]];
    var keysV  = [[64,67,71,74],[64,67,71,74],[64,67,71,74],[66,69,72,76]];
    var root = roots[chordIdx];

    /* drums */
    var kickPats = [[0,10],[0,7,10],[0,8,10],[0,6,10]];
    if(kickPats[chordIdx].indexOf(s) >= 0) this.kick(time, s===0 ? 1 : 0.9);
    if(s === 4 || s === 12) this.snare(time, 1);
    if(bar % 2 === 1 && s === 6) this.snare(time, 0.45);
    if(bar % 2 === 1 && s === 7) this.snare(time, 0.68);
    var hatVel = (s%4===2) ? 1 : (s%2===0 ? 0.55 : 0.34);
    this.hat(time + (rnd-0.5)*0.004, false, hatVel * (0.9 + rnd*0.2));
    if(bar % 2 === 1 && s === 4) this.tamb(time, 0.9);
    if(s === 0 && bar === 0) this.crash(time, 0.8);
    if(s === 0 && bar === 2) this.crash(time, 0.5);

    /* funk bassline (offset from root, length in steps, velocity) */
    var bassPats = [
      {0:[0,3,1],3:[0,0.7,0.5],6:[12,1,0.8],7:[10,1,0.7],10:[0,2,0.95],12:[3,1,0.6],14:[5,1,0.7],15:[7,1,0.75]},
      {0:[0,2,1],3:[12,0.7,0.6],6:[0,1,0.8],8:[10,1,0.65],10:[12,2,0.9],13:[10,0.7,0.5],14:[7,1,0.7],15:[5,1,0.65]},
      {0:[0,3,1],3:[0,0.7,0.5],6:[12,1,0.8],7:[11,1,0.65],10:[7,2,0.9],12:[4,1,0.6],14:[7,1,0.7],15:[9,1,0.7]},
      {0:[0,2,1],3:[12,0.7,0.6],6:[10,1,0.75],8:[7,1,0.6],10:[0,2,0.95],12:[9,1,0.6],14:[10,1,0.75],15:[11,1,0.8]}
    ];
    var b = bassPats[chordIdx][s];
    if(b) this.bass(time, root + b[0], b[1]*sd*0.95, b[2]);

    /* the chant: "money money money money money" — once, then it stops */
    var chantNotes = {0:47, 3:47, 6:50, 9:52, 12:55};
    if(bar === 0 && chantNotes[s] !== undefined){
      var idx = [0,3,6,9,12].indexOf(s);
      this.chantWord(time, chantNotes[s], 0.85 + idx*0.07, s === 12);
    }

    /* brass stabs frame the chant and answer it */
    var brassHits = bar === 0 ? {0:[1.6,0.85],14:[1.6,0.8]} : {0:[2,0.9],6:[1.6,0.85]};
    var bh = brassHits[s];
    if(bh) this.brass(time, brassV[chordIdx], bh[0]*sd, bh[1]);

    /* Rhodes comping + muted guitar chicks fill the pockets */
    if(s === 2 || s === 9) this.keys(time, keysV[chordIdx], 0.62);
    if(s === 5 || s === 13) this.chick(time, [brassV[chordIdx][2]+12, brassV[chordIdx][3]+12], 0.8);

    /* lead answer in the odd bars after the chant */
    if(bar % 2 === 1){
      var leadNotes = {0:[78,2],3:[83,1],6:[81,2]};
      if(leadNotes[s]) this.lead(time, leadNotes[s][0], leadNotes[s][1]*sd*0.96, 0.9);
      if(s === 5) this.bell(time, 88, 0.5);
    }
  },

  /* build-up into the drop: coin click, riser, snare roll, brass swell, sub fall */
  intro:function(start,drop){
    this.bell(start, 88, 0.9);
    this.bell(start+0.07, 95, 0.8);
    var dur = drop - start;
    var n = this.noise(start, dur+0.1);
    var bp = this.filter("bandpass", 480, 1.1);
    bp.frequency.setValueAtTime(480, start);
    bp.frequency.exponentialRampToValueAtTime(5400, drop);
    var g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.15, drop);
    g.gain.exponentialRampToValueAtTime(0.0001, drop+0.09);
    n.connect(bp); bp.connect(g); g.connect(this.drumBus); this.send(g, 0.3, 0);
    for(var i=0;i<16;i++){
      var t = start + 0.14 + Math.pow(i/15, 1.5) * (dur - 0.24);
      this.snare(t, 0.16 + (i/15)*0.6);
    }
    this.brass(drop-0.55, [55,59,62,66], 0.55, 0.4, 0.42);
    var sub = this.osc("sine", 108, drop-0.42, 0.46);
    sub.frequency.exponentialRampToValueAtTime(36, drop);
    var sg = this.env(drop-0.42, 0.4, 0.06, 0.46);
    sub.connect(sg); sg.connect(this.drumBus);
    /* coin cascade lands with the drop */
    var cascade = [76,79,81,83,86,88];
    for(var k=0;k<cascade.length;k++) this.bell(drop + k*0.045, cascade[k], 0.65);
  },

  start:function(withIntro,longForm){
    if(this.useFile()){
      if(this.playing) return 0;
      return this.startFile(withIntro);
    }
    if(!this.init()) return 0;
    if(this.ctx.state === "suspended") this.ctx.resume();
    if(this.playing) return 0;
    this.totalSteps = longForm ? 64 : 24;
    this.playing = true; this.step = 0; this.endTime = 0;
    var now = this.ctx.currentTime;
    var dropDelay = withIntro ? 1.0 : 0.1;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(0.0001, now);
    this.master.gain.exponentialRampToValueAtTime(0.85, now + (withIntro ? 0.08 : 0.4));
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.setValueAtTime(1, now);
    this.nextTime = now + dropDelay;
    if(withIntro) this.intro(now+0.02, this.nextTime);
    else { this.bell(now+0.02, 88, 0.7); this.bell(now+0.09, 95, 0.6); }
    var self = this;
    this.timer = setInterval(function(){
      while(self.nextTime < self.ctx.currentTime + 0.16){
        if(self.step <= self.totalSteps){
          self.scheduleStep(self.step, self.nextTime);
          if(self.step === self.totalSteps) self.endTime = self.nextTime + 1.6;
        }
        self.nextTime += self.stepDur();
        self.step++;
      }
      var cutoff = self.ctx.currentTime - 0.1;
      self.voices = self.voices.filter(function(v){ return v._end > cutoff; });
      if(self.endTime && self.ctx.currentTime >= self.endTime) self.stop(0.5);
    }, 30);
    updateSoundBtn();
    return dropDelay;
  },
  stop:function(fade){
    fade = fade || 0.22;
    if(this.audioEl && this.useFile()){
      this.audioEl.pause();
      this.playing = false;
      updateSoundBtn();
      return;
    }
    if(!this.ctx){ this.playing = false; updateSoundBtn(); return; }
    this.playing = false;
    if(this.timer) clearInterval(this.timer);
    var now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(this.master.gain.value, 0.0002), now);
    this.master.gain.exponentialRampToValueAtTime(0.0001, now+fade);
    this.voices.forEach(function(v){ try{ v.stop(now+fade+0.02); }catch(e){} });
    this.voices = [];
    updateSoundBtn();
  },
  toggle:function(){ this.playing ? this.stop() : this.start(false); }
};
var soundBtn=document.getElementById("soundBtn");
function updateSoundBtn(){
  soundBtn.classList.toggle("playing",Music.playing);
  soundBtn.setAttribute("aria-pressed",Music.playing?"true":"false");
  soundBtn.setAttribute("aria-label",Music.playing?"Turn sound off":"Turn sound on");
}
soundBtn.addEventListener("click",function(){ Music.toggle(); });

/* ---------- Intro sequence ----------
   1) Each question types out slowly, one at a time, exactly once, under a
      blue stage light that glows stronger with every question.
   2) The rock-finish sound button (bottom-left, like the reference) turns
      on per-character typing clicks + the light-glow sound; tapping
      anywhere arms sound too. Browsers need that first tap for audio.
   3) Then the HERE COMES THE LUMIO strap runs a full 10+ seconds with
      falling money notes and the long-form chant groove.
   4) Only then does the gate lift and the hero / landing page arrive. */
var gate=document.getElementById("gate"),
    typeBox=document.getElementById("typeLines"),
    stripPhase=document.getElementById("stripPhase"),
    introCount=document.getElementById("introCount"),
    introBar=document.getElementById("introBar"),
    soundHint=document.getElementById("soundHint"),
    rockBtn=document.getElementById("rockSoundBtn"),
    moneyRain=document.getElementById("moneyRain");

/* strap text: identical halves so the -50% run is seamless for 10.5s */
(function fillStrap(){
  var main=document.getElementById("stripTrackMain"), i, u;
  for(i=0;i<4;i++){
    u=document.createElement("span"); u.className="strip-unit";
    u.innerHTML='HERE COMES THE <span class="lumio-word">LUMIO</span><span class="star">✦</span>';
    main.appendChild(u);
  }
})();

/* ---------- Intro SFX: typing clicks, light glow, rock knock (all synthesized) ---------- */
var Sfx={
  ctx:null, master:null, noiseBuf:null,
  init:function(){
    if(this.ctx){ if(this.ctx.state==="suspended") this.ctx.resume(); return true; }
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return false;
    this.ctx=new AC();
    var comp=this.ctx.createDynamicsCompressor();
    comp.threshold.value=-18; comp.ratio.value=6; comp.connect(this.ctx.destination);
    this.master=this.ctx.createGain(); this.master.gain.value=0.9;
    this.master.connect(comp);
    var len=this.ctx.sampleRate;
    this.noiseBuf=this.ctx.createBuffer(1,len,this.ctx.sampleRate);
    var d=this.noiseBuf.getChannelData(0);
    for(var i=0;i<len;i++) d[i]=Math.random()*2-1;
    return true;
  },
  noise:function(time,dur){
    var s=this.ctx.createBufferSource(); s.buffer=this.noiseBuf; s.loop=true;
    s.start(time,Math.random()*0.7); s.stop(time+dur+0.03); return s;
  },
  tone:function(type,f0,f1,time,dur,peak){
    var o=this.ctx.createOscillator(); o.type=type;
    o.frequency.setValueAtTime(f0,time);
    if(f1) o.frequency.exponentialRampToValueAtTime(f1,time+dur);
    var g=this.ctx.createGain();
    g.gain.setValueAtTime(0.0001,time);
    g.gain.exponentialRampToValueAtTime(peak,time+Math.min(0.02,dur*0.3));
    g.gain.exponentialRampToValueAtTime(0.0001,time+dur);
    o.connect(g); g.connect(this.master);
    o.start(time); o.stop(time+dur+0.03);
  },
  /* one mechanical keystroke; spaces softer, "?" gets the typewriter ding */
  click:function(ch){
    if(!this.ctx) return;
    var t=this.ctx.currentTime;
    if(ch===" "){ this.tone("sine",180,120,t,0.07,0.10); return; }
    /* soft mechanical thock */
    this.tone("sine",320+Math.random()*80,150,t,0.06,0.22);
    /* gentle key-top noise, low-passed so it is not harsh */
    var n=this.noise(t,0.035);
    var lp=this.ctx.createBiquadFilter(); lp.type="lowpass"; lp.frequency.value=2600;
    var g=this.ctx.createGain();
    g.gain.setValueAtTime(0.20,t);
    g.gain.exponentialRampToValueAtTime(0.0001,t+0.035);
    n.connect(lp); lp.connect(g); g.connect(this.master);
    if(ch==="?"){ this.tone("sine",1568,null,t+0.02,0.45,0.06);
                  this.tone("sine",2093,null,t+0.02,0.32,0.03); }
  },
  /* carriage-return thunk when a question finishes */
  carriage:function(){
    if(!this.ctx) return;
    var t=this.ctx.currentTime;
    this.tone("sine",150,72,t,0.18,0.4);
    var n=this.noise(t,0.07);
    var lp=this.ctx.createBiquadFilter(); lp.type="lowpass"; lp.frequency.value=1100;
    var g=this.ctx.createGain();
    g.gain.setValueAtTime(0.08,t);
    g.gain.exponentialRampToValueAtTime(0.0001,t+0.07);
    n.connect(lp); lp.connect(g); g.connect(this.master);
  },
  /* the light glowing up: soft rising hum + airy shimmer */
  glow:function(level){
    if(!this.ctx) return;
    var t=this.ctx.currentTime, base=196*(1+level*0.14);
    this.tone("sine",base,base*1.5,t,1.05,0.055);
    this.tone("sine",base*2,base*3,t+0.08,0.9,0.022);
    var n=this.noise(t,1.0);
    var bp=this.ctx.createBiquadFilter(); bp.type="bandpass"; bp.Q.value=0.9;
    bp.frequency.setValueAtTime(520,t);
    bp.frequency.exponentialRampToValueAtTime(3600,t+0.95);
    var g=this.ctx.createGain();
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(0.045,t+0.7);
    g.gain.exponentialRampToValueAtTime(0.0001,t+1.05);
    n.connect(bp); bp.connect(g); g.connect(this.master);
  },
  /* pressing the rock: a solid stone knock */
  knock:function(){
    if(!this.init()) return;
    var t=this.ctx.currentTime;
    this.tone("sine",118,54,t,0.18,0.32);
    this.tone("triangle",340,190,t,0.07,0.1);
    var n=this.noise(t,0.05);
    var lp=this.ctx.createBiquadFilter(); lp.type="lowpass"; lp.frequency.value=2400;
    var g=this.ctx.createGain();
    g.gain.setValueAtTime(0.12,t);
    g.gain.exponentialRampToValueAtTime(0.0001,t+0.05);
    n.connect(lp); lp.connect(g); g.connect(this.master);
  }
};
document.documentElement.classList.add("locked");

var LANG="en";
var L=(window.LUMIO_LANGS&&window.LUMIO_LANGS[LANG])||window.LUMIO_LANGS.en;
var QUESTIONS=L.questions;
function segHTML(segs,shown){
  var html="",pos=0;
  segs.forEach(function(sg){
    var part=shown===undefined?sg.t:shown.slice(pos,pos+sg.t.length); pos+=sg.t.length;
    if(part) html+= sg.hl?'<span class="hl">'+part+"</span>":(sg.pop?'<span class="pop">'+part+"</span>":part);
  });
  return html;
}

var introDone=false, soundArmed=false, soundMuted=false, introTimers=[], typeIv=null;
function later(fn,ms){ var id=setTimeout(fn,ms); introTimers.push(id); return id; }
function clearIntroTimers(){
  introTimers.forEach(function(id){ clearTimeout(id); }); introTimers=[];
  if(typeIv){ clearInterval(typeIv); typeIv=null; }
}

function heroIn(){
  if(window.gsap && !reduced){
    gsap.from(".hero .rise",{y:36,opacity:0,duration:0.85,stagger:0.09,ease:"power3.out",
      clearProps:"transform,opacity"});
  }
  var title=document.getElementById("heroTitle");
  if(title) title.focus({preventScroll:true});
  if(window.ScrollTrigger) later(function(){ ScrollTrigger.refresh(); },900);
}

function finishIntro(withMusic){
  if(introDone) return; introDone=true;
  clearIntroTimers();
  document.documentElement.classList.remove("locked");
  soundBtn.classList.add("on");
  if(withMusic && !soundMuted && !Music.playing) Music.start(true);
  updateSoundBtn();
  window.scrollTo(0,0);
  if(window.gsap && !reduced){
    gsap.to(gate,{yPercent:-100,opacity:0.92,filter:"blur(6px)",duration:0.95,ease:"power4.inOut",
      onComplete:function(){ gate.remove(); heroIn(); }});
  } else {
    gate.remove(); heroIn();
  }
}

/* a detailed $100-style bill, drawn as SVG so it reads as real currency
   (portrait oval, seals, serial numbers, corner numerals) while it flutters */
function billSVG(id){
  return '<svg viewBox="0 0 320 136" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
  +'<defs><linearGradient id="bp'+id+'" x1="0" y1="0" x2="1" y2="1">'
  +'<stop offset="0" stop-color="#e6ecd4"/><stop offset=".45" stop-color="#cfdcb4"/>'
  +'<stop offset=".75" stop-color="#bccda0"/><stop offset="1" stop-color="#d9e2c2"/></linearGradient>'
  +'<radialGradient id="bo'+id+'" cx=".5" cy=".42" r=".65">'
  +'<stop offset="0" stop-color="#f2f0df"/><stop offset=".7" stop-color="#d8dcbd"/>'
  +'<stop offset="1" stop-color="#aebf92"/></radialGradient></defs>'
  +'<rect x="1.5" y="1.5" width="317" height="133" rx="4" fill="url(#bp'+id+')" stroke="#5c6b4a" stroke-width="2"/>'
  +'<rect x="8" y="8" width="304" height="120" fill="none" stroke="#6d7f57" stroke-width="1.4"/>'
  +'<rect x="12.5" y="12.5" width="295" height="111" fill="none" stroke="#87996c" stroke-width=".8"/>'
  /* fine engraving lines */
  +'<g stroke="#8fa174" stroke-width=".7" opacity=".45">'
  +'<path d="M14 34 Q90 22 150 34 T306 30" fill="none"/><path d="M14 102 Q90 114 150 102 T306 106" fill="none"/>'
  +'<path d="M14 44 Q80 34 128 44" fill="none"/><path d="M192 44 Q250 34 306 42" fill="none"/>'
  +'<path d="M14 92 Q80 102 128 92" fill="none"/><path d="M192 92 Q250 102 306 94" fill="none"/></g>'
  /* corner numerals */
  +'<g font-family="Georgia,serif" font-weight="bold" fill="#43522f" text-anchor="middle">'
  +'<ellipse cx="34" cy="30" rx="21" ry="15" fill="#e9eed6" stroke="#6d7f57"/>'
  +'<ellipse cx="286" cy="30" rx="21" ry="15" fill="#e9eed6" stroke="#6d7f57"/>'
  +'<ellipse cx="34" cy="106" rx="21" ry="15" fill="#e9eed6" stroke="#6d7f57"/>'
  +'<ellipse cx="286" cy="106" rx="21" ry="15" fill="#e9eed6" stroke="#6d7f57"/>'
  +'<text x="34" y="37" font-size="19">100</text><text x="286" y="37" font-size="19">100</text>'
  +'<text x="34" y="113" font-size="19">100</text><text x="286" y="113" font-size="19">100</text></g>'
  /* headings */
  +'<text x="160" y="27" text-anchor="middle" font-family="Georgia,serif" font-size="12.5" letter-spacing="2.5" fill="#3c4a2c">FEDERAL RESERVE NOTE</text>'
  +'<text x="160" y="122" text-anchor="middle" font-family="Georgia,serif" font-size="12" letter-spacing="2" fill="#3c4a2c">ONE HUNDRED DOLLARS</text>'
  /* portrait oval with engraved-style bust */
  +'<ellipse cx="160" cy="68" rx="37" ry="46" fill="url(#bo'+id+')" stroke="#5c6b4a" stroke-width="1.6"/>'
  +'<ellipse cx="160" cy="68" rx="32.5" ry="41.5" fill="none" stroke="#87996c" stroke-width=".8"/>'
  +'<g fill="#7c8a66"><path d="M160 38c-8.5 0-14 6.4-14 15 0 6 2.4 10.6 5.6 13.4-.4 3.4-1.6 5.4-4.2 7.2-7.4 3-12.4 8.6-13.8 17.4-.5 3 .4 4.6 3.4 4.6h46c3 0 3.9-1.6 3.4-4.6-1.4-8.8-6.4-14.4-13.8-17.4-2.6-1.8-3.8-3.8-4.2-7.2C171.6 63.6 174 59 174 53c0-8.6-5.5-15-14-15z"/>'
  +'<path d="M146 50c-2.6 4-3.4 10-2 15.4 1 3.8 3.4 6.8 6 8.6-2.2-5.8-2.6-13.4-1-20.4.6-2.6-.6-4.4-3-3.6z" fill="#98a67f"/>'
  +'<path d="M174 50c2.6 4 3.4 10 2 15.4-1 3.8-3.4 6.8-6 8.6 2.2-5.8 2.6-13.4 1-20.4-.6-2.6.6-4.4 3-3.6z" fill="#98a67f"/>'
  +'<path d="M152 78l8 12 8-12 4.6 17.6H147.4z" fill="#e8ead2"/>'
  +'<path d="M160 84l-3.4 5 3.4 9 3.4-9z" fill="#43522f"/></g>'
  /* seals + big numeral */
  +'<g><circle cx="92" cy="70" r="17" fill="none" stroke="#4c6b3a" stroke-width="2"/>'
  +'<circle cx="92" cy="70" r="12.5" fill="none" stroke="#4c6b3a" stroke-width=".9"/>'
  +'<text x="92" y="76" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#4c6b3a">✦</text>'
  +'<circle cx="228" cy="70" r="15" fill="#dfe6c8" stroke="#7a8a5f" stroke-width="1.4"/>'
  +'<text x="228" y="77" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="15" fill="#5c6b4a">$</text></g>'
  /* serial numbers + signatures */
  +'<g font-family="Courier New,monospace" font-size="10.5" font-weight="bold" fill="#2f6b35">'
  +'<text x="58" y="52">LB 48291037 F</text><text x="196" y="98">LB 48291037 F</text></g>'
  +'<path d="M62 100c6-7 10 3 15-3s9 2 14-2" fill="none" stroke="#4a5a3c" stroke-width="1.3"/>'
  +'<path d="M238 44c6-7 10 3 15-3s9 2 14-2" fill="none" stroke="#4a5a3c" stroke-width="1.3"/>'
  +'<text x="160" y="46" text-anchor="middle" font-family="Georgia,serif" font-size="8" letter-spacing="1.6" fill="#5c6b4a">THE UNITED STATES OF AMERICA</text>'
  +'</svg>';
}

function makeMoneyRain(){
  moneyRain.innerHTML="";
  for(var i=0;i<20;i++){
    var note=document.createElement("span");
    var w=150+Math.random()*125; /* big bills, like the reference */
    note.className="note";
    note.innerHTML=billSVG(i);
    note.style.left=(Math.random()*92)+"vw";
    note.style.width=w+"px";
    note.style.setProperty("--sway",((Math.random()-0.5)*230)+"px");
    note.style.setProperty("--r0",((Math.random()-0.5)*55)+"deg");
    note.style.setProperty("--r1",((Math.random()-0.5)*95)+"deg");
    note.style.setProperty("--r2",((Math.random()-0.5)*95)+"deg");
    note.style.setProperty("--r3",((Math.random()-0.5)*130)+"deg");
    note.style.animationDuration=(4.2+Math.random()*3.2)+"s";
    note.style.animationDelay=(Math.random()*6.2)+"s";
    var svg=note.firstChild;
    if(svg) svg.style.animationDuration=(0.85+Math.random()*0.7)+"s";
    moneyRain.appendChild(note);
  }
}

function showStrip(){
  if(introDone) return;
  introCount.innerHTML="<b>✦</b> / 03";
  /* smooth handover: questions blur/fade out under a light flare,
     then the strap scales/fades in — no hard cut */
  gate.classList.add("to-strip");
  later(function(){
    if(introDone) return;
    gate.classList.add("strip-mode");
    later(function(){ makeMoneyRain(); },500); /* bills after strap lands */
  }, reduced?60:680);
  /* progress bar refills across the whole strap so its length reads clearly */
  introBar.style.transition="none"; introBar.style.width="0%";
  void introBar.offsetWidth;
  introBar.style.transition="width 10.5s linear"; introBar.style.width="100%";
  /* restart the strap animation cleanly, then let it run its full course */
  stripPhase.classList.remove("run");
  void stripPhase.offsetWidth;
  stripPhase.classList.add("run");
  if(soundArmed){
    
    if(!Music.playing) Music.start(true,true); /* long-form groove for the strap */
  }
  soundHint.textContent=soundArmed ? "Sound on ✦ here comes the Lumio" :
    "Tap the rock button for sound";
  later(function(){ gate.classList.add("flare"); },10100);
  later(function(){ finishIntro(false); },10700); /* 10+ seconds of strap, then the hero */
}

function typeQuestion(idx){
  if(introDone) return;
  if(idx>=QUESTIONS.length){ showStrip(); return; }
  introCount.innerHTML="<b>0"+(idx+1)+"</b> / 03";
  introBar.style.width=(idx/QUESTIONS.length*100)+"%";
  gate.style.setProperty("--glow",(0.42+idx*0.11).toFixed(2)); /* light builds up */
  
  var segs=QUESTIONS[idx], full=segs.map(function(sg){return sg.t;}).join("");
  var d=document.createElement("div"); d.className="type-line";
  typeBox.innerHTML=""; typeBox.appendChild(d); /* only ONE question on screen */
  var caret=document.createElement("span"); caret.className="caret";
  var i=0;
  typeIv=setInterval(function(){
    if(introDone){ clearInterval(typeIv); typeIv=null; return; }
    i++;
    d.innerHTML=segHTML(segs,full.slice(0,i)); d.appendChild(caret);
    if(soundArmed) Sfx.click(full.charAt(i-1));
    
    if(i>=full.length){
      clearInterval(typeIv); typeIv=null;
      
      later(function(){
        if(introDone) return;
        caret.remove();
        d.classList.add("leaving");
        later(function(){ typeQuestion(idx+1); },300);
      },780); /* hold the finished question before the next one */
    }
  },88); /* slow, deliberate typing — once through, never on loop */
}

function setSound(on){
  soundArmed=on; soundMuted=!on;
  rockBtn.classList.toggle("on",on);
  rockBtn.setAttribute("aria-pressed",on?"true":"false");
  rockBtn.setAttribute("aria-label",on?"Turn intro sound off":"Turn intro sound on");
  if(on){
    Sfx.init(); if(Sfx.ctx&&Sfx.ctx.state==="suspended") Sfx.ctx.resume();
    soundHint.textContent=gate.classList.contains("strip-mode") ?
      "Sound on ✦ here comes the Lumio" : "Sound on";
    if(gate.classList.contains("strip-mode") && !Music.playing) Music.start(true,true);
  } else {
    soundHint.textContent="Sound off — tap the rock button to bring it back";
    if(Music.playing) Music.stop();
  }
}
rockBtn.addEventListener("click",function(e){
  e.stopPropagation();
  
  setSound(!soundArmed);
});
gate.addEventListener("pointerdown",function(e){
  if(rockBtn.contains(e.target)) return;
  if(!soundArmed) setSound(true); /* tapping anywhere arms typing + glow sound */
});
/* language text */
document.documentElement.lang=LANG;
var _ht=document.getElementById("heroTitle"); if(_ht&&L.heroTitle) _ht.innerHTML=L.heroTitle;
document.querySelectorAll(".lang-switch button").forEach(function(b){
  b.classList.toggle("active",b.dataset.lang===LANG);
  b.addEventListener("click",function(){ try{localStorage.setItem("lumio-lang",b.dataset.lang);}catch(e){} location.reload(); });
});
/* sound ON by default (js/sound-config.js) — browsers may block audio until
   the first tap, so also arm on the first interaction anywhere. */
if(!window.LUMIO_SOUND||window.LUMIO_SOUND.soundOnByDefault!==false){
  setSound(true);
  var _try=setInterval(function(){ if(Sfx.ctx){ if(Sfx.ctx.state==="suspended") Sfx.ctx.resume(); else clearInterval(_try); } },400);
  setTimeout(function(){clearInterval(_try);},20000);
  document.addEventListener("pointerdown",function(){ if(!soundArmed) setSound(true); if(Sfx.ctx&&Sfx.ctx.state==="suspended") Sfx.ctx.resume(); });
}


if(false){
  finishIntro(false);
} else {
  var revealBtn=document.getElementById("revealBtn"), revealWrap=document.getElementById("revealWrap"), started=false;
  function startIntro(){
    if(started||introDone) return; started=true;
    setSound(true);
    if(Sfx.ctx&&Sfx.ctx.state==="suspended") Sfx.ctx.resume();
    if(revealBtn) revealBtn.classList.add("pressed");
    gate.classList.add("revealing");
    if(soundArmed) Sfx.knock();
    later(function(){ if(revealWrap) revealWrap.classList.add("gone"); }, reduced?40:260);
    later(function(){ gate.classList.remove("revealing"); }, reduced?80:1100);
    later(function(){ typeQuestion(0); }, reduced?120:780);
    later(function(){ finishIntro(false); },45000);
  }
  if(revealBtn) revealBtn.addEventListener("click",function(e){ e.stopPropagation(); startIntro(); });
}

/* ---------- Confetti burst (waitlist success) ---------- */
function coinBurst(){
  if(reduced) return;
  var colors=["#b8f135","#8b6cff","#38bdf8","#6ee7b7","#f4f7ef"];
  for(var i=0;i<28;i++){
    var bit=document.createElement("span");
    var size=8+Math.random()*9;
    bit.style.cssText="position:fixed;left:50%;top:62%;z-index:95;pointer-events:none;"+
      "width:"+size+"px;height:"+size+"px;background:"+colors[i%colors.length]+";"+
      "border-radius:"+(i%3===0?"50%":"3px");
    document.body.appendChild(bit);
    var dx=(Math.random()-0.5)*560, dy=-(140+Math.random()*320);
    var anim=bit.animate([
      {transform:"translate(0,0) rotate(0deg)",opacity:1},
      {transform:"translate("+dx+"px,"+(dy+420)+"px) rotate("+(Math.random()*540-270)+"deg)",opacity:0}
    ],{duration:950+Math.random()*550,easing:"cubic-bezier(.2,.8,.3,1)"});
    anim.onfinish=(function(el){ return function(){ el.remove(); }; })(bit);
  }
}

/* ---------- GSAP scroll scenes ---------- */
if(window.gsap && window.ScrollTrigger && !reduced){
  gsap.registerPlugin(ScrollTrigger);
  /* pinned flying cards */
  var cards=gsap.utils.toArray(".fly-card");
  var dots=document.querySelectorAll("#pinProgress i");
  gsap.set(cards,{yPercent:118,rotation:function(i){return i%2?7:-7;},scale:0.94});
  gsap.set(cards[0],{yPercent:0,rotation:-1.6,scale:1});
  var tl=gsap.timeline({
    scrollTrigger:{trigger:"#pinStage",start:"top top",end:"+=2600",scrub:0.7,pin:true,anticipatePin:1,
      onUpdate:function(self){
        var idx=Math.min(3,Math.round(self.progress*3));
        dots.forEach(function(d,i){ d.classList.toggle("on",i===idx); });
      }}
  });
  for(var i=1;i<cards.length;i++){
    tl.to(cards[i-1],{scale:0.92,rotation:i%2?-4.5:4.5,yPercent:-4,duration:1,ease:"power2.inOut"},i-1)
      .to(cards[i],{yPercent:0,rotation:i%2?1.6:-1.6,scale:1,duration:1,ease:"power2.inOut"},i-1);
  }
  tl.to({},{duration:0.35});
  /* section reveals */
  gsap.utils.toArray(".reveal-up").forEach(function(el){
    gsap.to(el,{opacity:1,y:0,duration:0.9,ease:"power3.out",
      scrollTrigger:{trigger:el,start:"top 86%"}});
  });
} else {
  document.querySelectorAll(".reveal-up").forEach(function(el){el.style.opacity=1;el.style.transform="none";});
  var deck=document.getElementById("flyDeck");
  deck.style.height="auto"; deck.style.display="grid"; deck.style.gap="1.2rem";
  document.querySelectorAll(".fly-card").forEach(function(c){c.style.position="relative";c.style.minHeight="300px";});
}

/* ---------- SIP calculator ---------- */
var cur="USD";
var amt=document.getElementById("sipAmt"), yrs=document.getElementById("sipYears"), ret=document.getElementById("sipRet");
function fmt(v){
  return new Intl.NumberFormat(cur==="INR"?"en-IN":(cur==="USD"?"en-US":"en-GB"),
    {style:"currency",currency:cur,maximumFractionDigits:0}).format(Math.round(v));
}
function sipFV(p,years,annual){
  var r=annual/100/12, n=years*12;
  if(r===0) return p*n;
  return p*((Math.pow(1+r,n)-1)/r)*(1+r);
}
function calc(){
  var p=+amt.value, y=+yrs.value, a=+ret.value;
  document.getElementById("sipAmtOut").textContent=fmt(p)+"/mo";
  document.getElementById("sipYearsOut").textContent=y+(y===1?" year":" years");
  document.getElementById("sipRetOut").textContent=a+"%";
  var total=sipFV(p,y,a), invested=p*y*12;
  document.getElementById("sipTotal").textContent=fmt(total);
  document.getElementById("sipInvested").textContent=fmt(invested);
  document.getElementById("sipGains").textContent=fmt(Math.max(0,total-invested));
  var delayEl=document.getElementById("sipDelay");
  if(y>5){
    var late=sipFV(p,y-5,a);
    delayEl.innerHTML="Waiting 5 years to start could cost about <b>"+fmt(total-late)+"</b> of that growth. Early beats big.";
  } else {
    delayEl.innerHTML="Stretch the years slider — watch what <b>time</b> does to the same monthly amount.";
  }
  /* chart */
  var pts=[], inv=[];
  for(var yr=0;yr<=y;yr++){ pts.push(sipFV(p,yr,a)); inv.push(p*yr*12); }
  var max=Math.max.apply(null,pts.concat([1]));
  function path(arr){
    return arr.map(function(v,i){
      var x=(i/Math.max(1,y))*396+2, yy=124-(v/max)*116;
      return (i===0?"M":"L")+x.toFixed(1)+","+yy.toFixed(1);
    }).join(" ");
  }
  document.getElementById("sipLine").setAttribute("d",path(pts));
  document.getElementById("sipInvestedLine").setAttribute("d",path(inv));
  document.getElementById("sipArea").setAttribute("d",path(pts)+" L398,128 L2,128 Z");
}
[amt,yrs,ret].forEach(function(el){ el.addEventListener("input",calc); });
var CURS=["USD","GBP","INR","EUR","AED","AUD","CAD","SGD","JPY","CHF","NZD","ZAR","NGN","PKR","BDT","LKR","NPR","PHP","IDR","MYR","THB","VND","KRW","CNY","HKD","SAR","QAR","KWD","SEK","NOK","DKK","PLN","TRY","BRL","MXN","KES","GHS","EGP"];
var curSel=document.getElementById("curSelect");
CURS.forEach(function(c){ var o=document.createElement("option"); o.value=c; o.textContent=c; curSel.appendChild(o); });
function setCur(c){
  cur=c; curSel.value=c;
  document.getElementById("curUSD").classList.toggle("on",c==="USD");
  document.getElementById("curGBP").classList.toggle("on",c==="GBP");
  if(c==="INR"||c==="PKR"||c==="BDT"||c==="LKR"||c==="NPR"||c==="NGN"||c==="KES"||c==="IDR"||c==="VND"||c==="JPY"||c==="KRW"){ amt.min=100; amt.max=50000; amt.step=100; amt.value=5000; }
  else { amt.min=5; amt.max=1000; amt.step=5; amt.value=50; }
  calc();
}
document.getElementById("curUSD").addEventListener("click",function(){setCur("USD");});
document.getElementById("curGBP").addEventListener("click",function(){setCur("GBP");});
curSel.addEventListener("change",function(){setCur(curSel.value);});
setCur("USD");

/* ---------- Story cards ---------- */
document.querySelectorAll(".story").forEach(function(card){
  card.addEventListener("click",function(){
    var open=card.classList.toggle("open");
    card.setAttribute("aria-expanded",open?"true":"false");
    card.querySelector(".open-hint").textContent=open?"Tap to close ↑":"Tap to read →";
  });
});

/* ---------- Paper trading ---------- */
var price=100, startPrice=100, history=[100], cash=10000, shares=0;
var pCanvas=document.getElementById("paperChart"), pctx=pCanvas.getContext("2d");
function fmtCoins(v){ return v.toLocaleString("en-GB",{maximumFractionDigits:0})+" coins"; }
function drawPaper(){
  var w=pCanvas.width,h=pCanvas.height;
  pctx.clearRect(0,0,w,h);
  var min=Math.min.apply(null,history),max=Math.max.apply(null,history);
  if(max-min<4){max+=2;min-=2;}
  pctx.strokeStyle="rgba(244,247,239,.08)";pctx.lineWidth=1;
  for(var g=1;g<4;g++){pctx.beginPath();pctx.moveTo(0,h*g/4);pctx.lineTo(w,h*g/4);pctx.stroke();}
  var up=history[history.length-1]>=history[0];
  pctx.beginPath();
  history.forEach(function(v,i){
    var x=(i/Math.max(1,history.length-1))*(w-24)+12;
    var y=h-16-((v-min)/(max-min))*(h-36);
    i===0?pctx.moveTo(x,y):pctx.lineTo(x,y);
  });
  pctx.strokeStyle=up?"#b8f135":"#ff7a6b";pctx.lineWidth=3.5;pctx.lineJoin="round";pctx.stroke();
  var lx=w-12, ly=h-16-((price-min)/(max-min))*(h-36);
  pctx.beginPath();pctx.arc(lx,ly,6,0,Math.PI*2);
  pctx.fillStyle=up?"#b8f135":"#ff7a6b";pctx.fill();
  pctx.lineWidth=2.5;pctx.strokeStyle="#0a0f05";pctx.stroke();
}
function paperUI(msg){
  var chg=((price-startPrice)/startPrice)*100;
  document.getElementById("paperPrice").textContent=price.toFixed(2);
  var chEl=document.getElementById("paperChange");
  chEl.textContent=(chg>=0?"▲ ":"▼ ")+Math.abs(chg).toFixed(1)+"%";
  chEl.className=chg>=0?"up":"down";
  document.getElementById("paperCash").textContent=fmtCoins(cash);
  document.getElementById("paperShares").textContent=shares;
  var value=cash+shares*price;
  document.getElementById("paperValue").textContent=fmtCoins(value);
  var pl=value-10000, plEl=document.getElementById("paperPL");
  plEl.textContent=(pl>=0?"+":"−")+fmtCoins(Math.abs(pl));
  plEl.className=pl>=0?"up":"down";
  if(msg!==undefined) document.getElementById("tradeMsg").textContent=msg;
  drawPaper();
}
setInterval(function(){
  if(document.hidden) return;
  var drift=(Math.random()-0.485)*2.6;
  price=Math.max(20,price+drift);
  history.push(price);
  if(history.length>70) history.shift();
  paperUI();
},950);
document.getElementById("buyBtn").addEventListener("click",function(){
  var cost=10*price;
  if(cash<cost){ paperUI("Not enough practice cash — sell something first."); return; }
  cash-=cost; shares+=10;
  paperUI("Bought 10 shares at "+price.toFixed(2)+". Now the hard part: not panic-selling.");
});
document.getElementById("sellBtn").addEventListener("click",function(){
  if(shares<10){ paperUI("You don't hold 10 shares yet — buy first."); return; }
  cash+=10*price; shares-=10;
  paperUI("Sold 10 shares at "+price.toFixed(2)+". Profit or lesson — both count.");
});
document.getElementById("resetBtn").addEventListener("click",function(){
  price=100;startPrice=100;history=[100];cash=10000;shares=0;
  paperUI("Fresh 10,000 practice coins. Go again, smarter.");
});
paperUI("");

/* ---------- Waitlist ---------- */
var form=document.getElementById("waitForm");
form.addEventListener("submit",function(e){
  e.preventDefault();
  var email=document.getElementById("waitEmail").value.trim();
  var err=document.getElementById("waitError");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)){
    err.textContent="That email looks off — check it and try again.";
    return;
  }
  err.textContent="";
  form.style.display="none";
  var done=document.getElementById("waitDone");
  document.getElementById("waitDoneText").textContent=
    "You're on the Lumio waitlist with "+email+". We'll write to you the moment early access opens.";
  document.getElementById("inviteText").textContent=
    "I just joined the Lumio waitlist — money explained like a friend: credit scores, SIPs, mutual funds and paper trading, in 1-minute stories. Come learn with me ✦";
  done.classList.add("show");
  coinBurst();
  if(window.gsap && !reduced) gsap.from(done,{scale:0.92,rotation:-1.5,duration:0.6,ease:"back.out(1.8)"});
});
document.getElementById("copyInvite").addEventListener("click",function(){
  var btn=this, text=document.getElementById("inviteText").textContent;
  function ok(){ btn.textContent="Copied ✓ Send it to your squad"; setTimeout(function(){btn.textContent="Copy invite for your squad";},2600); }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(ok).catch(function(){ btn.textContent="Copy failed — long-press the text above"; });
  } else { btn.textContent="Long-press the text above to copy"; }
});
})();
