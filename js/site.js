/* Shared controls (rev 9, "mariyaholic-98"). Powers the PC-98 Bayer-dither sky with star parallax, CRT phosphor
   window entrances, 3-zone Edge-safe OS taskbar across all pages, panoramic bento desktop with 4px snap-drag,
   window shading, and animated FLIP re-tiling, DOS command launcher ([/] or Ctrl+K), CRT image viewer,
   synthesized FM sound & DESKTOP.MID chip player, FLUORITE.EYE click-to-play, and live app sketches/sequences. */
(() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motionOn = () => root.dataset.motion === 'on';
  const live = () => motionOn() && !reduced.matches;

  const wantBoot = new URLSearchParams(location.search).has('boot') && live();
  root.classList.toggle('boot', wantBoot);
  if (!wantBoot) { try { localStorage.setItem('mh98-booted', '1'); } catch (e) { /* private mode */ } }

  /* PC-98 Bayer-dithered palette-cycling sky + 3-layer starfield with subtle pointer parallax. */
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      canvas.className = 'desktop'; canvas.setAttribute('aria-hidden', 'true');
      document.body.append(canvas); root.classList.add('desk-live');
      const css = getComputedStyle(root);
      const col = n => { const h = css.getPropertyValue(`--c${n}`).trim().slice(1); return 0xff000000 | parseInt(h.slice(4, 6), 16) << 16 | parseInt(h.slice(2, 4), 16) << 8 | parseInt(h.slice(0, 2), 16); };
      const LEVELS = [[col(1), col(2)], [col(2), col(2)], [col(2), col(3)]];
      const N = 64, BAND = [1, 1, 2, 2, 2, 1, 1];
      const STAR = [col(3), col(4), col(5), col(6), col(7)], SPEED = [1 / 42, 1 / 21, 1 / 10], PARALLAX = [1, 2.5, 5];
      const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      let seed = 98;
      const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const ALL = Array.from({ length: 700 }, () => {
        const layer = rand() < .5 ? 0 : rand() < .6 ? 1 : 2;
        return { fx: rand(), fy: rand(), layer, lv: layer === 2 && rand() < .15 ? 4 : layer + 1 };
      });
      let W, H, img, px, cell, stars, t = 0, stepTick = 0, moving = false, mx = 0, my = 0, tx = 0, ty = 0, rt;
      const layout = () => {
        W = Math.max(1, Math.ceil(innerWidth / 2)); H = Math.max(1, Math.ceil(innerHeight / 2));
        canvas.width = W; canvas.height = H; canvas.style.width = W * 2 + 'px'; canvas.style.height = H * 2 + 'px';
        img = ctx.createImageData(W, H); px = new Uint32Array(img.data.buffer); cell = new Uint8Array(W * H);
        for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
          const f = (x + y * 1.5) / 6 + 2.5 * Math.sin(y / 23) + 2 * Math.sin(x / 41) + BAYER[(y & 3) * 4 + (x & 3)] / 16;
          cell[i] = (Math.floor(f) % N + N) % N * 2 + ((x + y) & 1);
        }
        stars = ALL.slice(0, Math.round(W * H / 2100)).map(s => ({ ...s, x: s.fx * W, y: Math.floor(s.fy * H), tw: false }));
      };
      const dot = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = c; };
      const draw = () => {
        const lut = new Uint32Array(N * 2);
        for (let p = 0; p < N; p++) {
          const k = (p - t % N + N) % N, lv = moving && k < BAND.length ? BAND[k] : 0;
          lut[p * 2] = LEVELS[lv][0]; lut[p * 2 + 1] = LEVELS[lv][1];
        }
        for (let i = 0; i < px.length; i++) px[i] = lut[cell[i]];
        for (const s of stars) {
          const par = moving ? PARALLAX[s.layer] : 0;
          const x = ((Math.floor(s.x + mx * par) % W) + W) % W, y = ((Math.floor(s.y + my * par) % H) + H) % H;
          const lv = s.tw ? s.lv - 1 : s.lv;
          if (lv === 4) [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dx, dy]) => dot(x + dx, y + dy, STAR[1]));
          dot(x, y, STAR[lv]);
        }
        ctx.putImageData(img, 0, 0);
      };
      layout(); draw();
      addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && live()) { tx = (e.clientX / Math.max(1, innerWidth) - .5) * -2; ty = (e.clientY / Math.max(1, innerHeight) - .5) * -2; } }, { passive: true });
      setInterval(() => {
        if (document.hidden) return;
        if (live()) {
          moving = true; stepTick++; mx += (tx - mx) * .25; my += (ty - my) * .25;
          if (stepTick % 3 === 0) t++;
          for (const s of stars) { s.x -= SPEED[s.layer]; if (s.x < 0) s.x += W; if (stepTick % 3 === 0) s.tw = Math.random() < .04; }
          draw();
        } else if (moving) { moving = false; mx = my = 0; stars.forEach(s => { s.tw = false; }); draw(); }
      }, 130);
      addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); draw(); }, 180); });
    }
  } catch (e) {
    document.querySelector('canvas.desktop')?.remove(); root.classList.remove('desk-live');
  }

  /* CRT phosphor window wake entrances: boots home windows in cascade, scroll-reveals inner-page windows. */
  const allWins = [...document.querySelectorAll('main .win')];
  if (allWins.length && live() && 'IntersectionObserver' in window) {
    const enterWin = (w, delayMs) => {
      w.classList.remove('win-ready'); if (delayMs) w.style.setProperty('--win-d', `${delayMs}ms`);
      w.classList.add('win-enter');
      w.addEventListener('animationend', () => { w.classList.remove('win-enter'); w.style.removeProperty('--win-d'); }, { once: true });
    };
    const isDesk = Boolean(document.querySelector('.desk')), vh = innerHeight || 800; let bootIdx = 0;
    const winIo = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      winIo.unobserve(e.target);
      if (live()) enterWin(e.target, 0); else e.target.classList.remove('win-ready');
    }), { rootMargin: '0px 0px -6% 0px' });
    allWins.forEach(w => {
      if (isDesk || w.getBoundingClientRect().top < vh * .96) enterWin(w, Math.min(bootIdx++ * 42, 250));
      else { w.classList.add('win-ready'); winIo.observe(w); }
    });
  }

  /* Assemble 3-zone unbreakable OS taskbar (.footer.shell-ready) across EVERY page (fixes Edge wrapping). */
  const foot = document.querySelector('.footer');
  let tasksNav = foot?.querySelector('.tasks'), tray = null, tileBtn = null;
  const revealTask = btn => {
    if (!tasksNav || !btn || tasksNav.scrollWidth <= tasksNav.clientWidth + 1) return;
    const left = btn.offsetLeft - tasksNav.offsetLeft, right = left + btn.offsetWidth;
    if (left < tasksNav.scrollLeft) tasksNav.scrollLeft = Math.max(0, left - 6);
    else if (right > tasksNav.scrollLeft + tasksNav.clientWidth) tasksNav.scrollLeft = right - tasksNav.clientWidth + 6;
  };
  if (foot) {
    const footNav = foot.querySelector('nav:not(.tasks)');
    if (!tasksNav) {
      tasksNav = document.createElement('nav'); tasksNav.className = 'tasks'; tasksNav.setAttribute('aria-label', 'Windows');
      allWins.forEach((w, i) => {
        if (!w.id) w.id = `win-${i + 1}`;
        const raw = (w.dataset.win || w.id).split('·')[0].split('\\').pop() || w.dataset.win || `WIN ${i + 1}`;
        const a = document.createElement('a');
        a.href = `#${w.id}`; a.dataset.for = w.id; a.textContent = raw.trim().replace(/\.[A-Z0-9]+$/i, '').slice(0, 12);
        tasksNav.append(a);
      });
      foot.insertBefore(tasksNav, footNav);
    }
    tray = document.createElement('div'); tray.className = 'tray';
    if (document.querySelector('.desk')) {
      tileBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'sound tile-btn', hidden: true, textContent: 'TILE' });
      tray.append(tileBtn);
    }
    if (footNav) tray.append(footNav);
    foot.append(tray); foot.classList.add('shell-ready');
  }

  /* Two-operator FM sound & four-voice chip music (DESKTOP.MID), off by default, zero external audio files. */
  let toggleSoundBtn = null, toggleMusicBtn = null;
  const sfx = (() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return () => {};
    let on = false, musicOn = false, ac = null, out = null, noise = null;
    try { on = localStorage.getItem('mh98-sound') === 'on'; musicOn = localStorage.getItem('mh98-music') === 'on'; } catch (e) { /* stays off */ }
    const start = () => {
      if (!ac) {
        ac = new AC(); out = ac.createGain(); out.gain.value = .16; out.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate * .2, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return ac.state === 'suspended' ? ac.resume() : Promise.resolve();
    };
    const fm = (f, at, dur, { ratio = 2, index = 1.5, wave = 'sine', vol = 1 } = {}) => {
      const t = ac.currentTime + at, car = ac.createOscillator(), mod = ac.createOscillator(), depth = ac.createGain(), env = ac.createGain();
      car.type = wave; car.frequency.value = f; mod.frequency.value = f * ratio;
      depth.gain.setValueAtTime(index * f, t); depth.gain.exponentialRampToValueAtTime(index * f * .2 + 1, t + dur);
      env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(.001, t + dur);
      mod.connect(depth).connect(car.frequency); car.connect(env).connect(out);
      car.start(t); mod.start(t); car.stop(t + dur + .02); mod.stop(t + dur + .02);
    };
    const hiss = (at, dur, vol, hz) => {
      const t = ac.currentTime + at, src = ac.createBufferSource(), bp = ac.createBiquadFilter(), env = ac.createGain();
      src.buffer = noise; bp.type = 'bandpass'; bp.frequency.value = hz; bp.Q.value = 2;
      env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(.001, t + dur);
      src.connect(bp).connect(env).connect(out); src.start(t); src.stop(t + dur + .02);
    };
    const note = n => 440 * 2 ** ((n - 69) / 12);
    const SOUNDS = {
      chime: () => [72, 76, 79, 84].forEach((n, i) => fm(note(n), i * .07, .3, { index: 2 })),
      open: () => { fm(note(84), 0, .06); fm(note(91), .05, .09); },
      shade: () => { fm(note(91), 0, .05); fm(note(84), .045, .07); },
      tick: () => hiss(0, .016, .28, 3200),
      link: () => { fm(note(88), 0, .08, { ratio: 3 }); fm(note(93), .07, .14, { ratio: 3 }); },
      post: () => fm(2000, 0, .12, { wave: 'square', index: 0, vol: .3 }),
      seek: () => [0, .05, .1, .19].forEach((at, i) => hiss(at, .03, .5, 700 + i * 250)),
      key: () => { hiss(0, .012, .4, 2600); hiss(.04, .012, .35, 3000); },
      miss: () => { fm(note(64), 0, .12, { wave: 'square', index: .5, vol: .4 }); fm(note(57), .14, .26, { wave: 'square', index: .5, vol: .4 }); },
      menu: n => fm(note(n), 0, .045, { index: .8, vol: .35 }),
      icon: () => fm(note(67), 0, .05, { ratio: 3.5, index: 2.5, vol: .4 }),
      cta: () => { fm(note(91), 0, .04, { index: 1, vol: .3 }); fm(note(96), .035, .06, { index: 1, vol: .3 }); },
      btn: () => hiss(0, .01, .25, 4200),
    };
    const play = (name, arg) => {
      if (!on || !ac || ac.state !== 'running') return;
      SOUNDS[name]?.(arg);
      if (duck) { const t = ac.currentTime; duck.gain.setTargetAtTime(.45, t, .01); duck.gain.setTargetAtTime(1, t + .12, .08); }
    };

    const DESKTOP = {
      name: 'DESKTOP.MID', bpm: 90,
      chords: 'Cmaj7 Am7 Fmaj7 G Cmaj7 Am7 Fmaj7 G Dm7 Em7 Fmaj7 G Dm7 Em7 Fmaj7 G',
      lead: [
        'E5 - G5 - B5 - A5 G5', 'E5 - - - C5 - D5 E5', 'F5 - A5 - C6 - B5 A5', 'G5 - - - . . D5 E5',
        'E5 - G5 - B5 - D6 C6', 'B5 - A5 - G5 - E5 -', 'F5 - E5 F5 A5 - G5 F5', 'G5 - - - - - . .',
        'A5 - - F5 E5 - D5 -', 'G5 - - E5 D5 - B4 -', 'C5 - D5 - E5 - F5 -', 'G5 - A5 - B5 - D6 -',
        'C6 - - A5 G5 - F5 -', 'E5 - - D5 E5 - G5 -', 'A5 - - - G5 - F5 E5', 'D5 - - - - - . .'],
      kick: 'x......x..x.....', snare: '....x.......x...', fill: '....x.......xxxx', hat: 'x.x.x.x.x.x.x.x.',
    };
    const CHORDS = { Cmaj7: [60, 64, 67, 71], Am7: [57, 60, 64, 67], Fmaj7: [53, 57, 60, 64], G: [55, 59, 62, 67], Dm7: [50, 53, 57, 60], Em7: [52, 55, 59, 62] };
    const BASS = { 0: [0, 3], 6: [12, 2], 8: [7, 2], 10: [0, 2], 14: [12, 2] };
    const midi = tok => { const m = /^([A-G])(#?)(\d)$/.exec(tok); return 12 * (+m[3] + 1) + 'C D EF G A B'.indexOf(m[1]) + (m[2] ? 1 : 0); };
    let level = null, duck = null, waves = null, timer = null, step = 0, next = 0, hush = false;
    try { step = +sessionStorage.getItem('mh98-music-at') || 0; } catch (e) { /* from top */ }
    const song = DESKTOP, chords = song.chords.split(' ').map(c => CHORDS[c]), lead = song.lead.map(b => b.split(' '));
    const STEP = 60 / song.bpm / 4, TOTAL = chords.length * 16;
    const pulse = d => {
      const re = new Float32Array(64), im = new Float32Array(64);
      for (let k = 1; k < 64; k++) { re[k] = Math.sin(2 * Math.PI * k * d) / (k * Math.PI); im[k] = (1 - Math.cos(2 * Math.PI * k * d)) / (k * Math.PI); }
      return ac.createPeriodicWave(re, im);
    };
    const voice = (wave, n, t, dur, vol) => {
      const o = ac.createOscillator(), g = ac.createGain();
      if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
      o.frequency.value = note(n);
      g.gain.setValueAtTime(vol, t); g.gain.linearRampToValueAtTime(vol * .6, t + Math.min(.08, dur / 2));
      g.gain.setValueAtTime(vol * .6, t + dur - .01); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(g).connect(duck); o.start(t); o.stop(t + dur + .02);
    };
    const drum = (t, kind) => {
      if (kind === 'kick') {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
        g.gain.setValueAtTime(.9, t); g.gain.exponentialRampToValueAtTime(.001, t + .14);
        o.connect(g).connect(duck); o.start(t); o.stop(t + .16); return;
      }
      const src = ac.createBufferSource(), hp = ac.createBiquadFilter(), g = ac.createGain(), len = kind === 'hat' ? .03 : .1;
      src.buffer = noise; hp.type = 'highpass'; hp.frequency.value = kind === 'hat' ? 7000 : 1500;
      g.gain.setValueAtTime(kind === 'hat' ? .18 : .45, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
      src.connect(hp).connect(g).connect(duck); src.start(t); src.stop(t + len + .02);
    };
    const book = (s, t) => {
      const bar = s >> 4, i = s & 15, chord = chords[bar];
      for (let k = 0; k < 3; k++) voice(waves.arp, chord[(s * 3 + k) % chord.length], t + k * STEP / 3, STEP / 3, .16);
      if (BASS[i]) voice('triangle', chord[0] - 12 + BASS[i][0], t, BASS[i][1] * STEP - .01, .8);
      const tok = i % 2 ? null : lead[bar][i / 2];
      if (tok && tok !== '-' && tok !== '.') {
        let len = 1; while (lead[bar][i / 2 + len] === '-') len++;
        voice(waves.lead, midi(tok), t, len * 2 * STEP - .02, .38);
      }
      if (song.kick[i] === 'x') drum(t, 'kick');
      if ((bar % 8 === 7 ? song.fill : song.snare)[i] === 'x') drum(t, 'snare');
      if (song.hat[i] === 'x') drum(t, 'hat');
    };
    const pump = () => { while (next < ac.currentTime + .15) { book(step, next); next += STEP; step = (step + 1) % TOTAL; } };
    const playMusic = () => {
      if (timer || hush || !musicOn || !ac || ac.state !== 'running' || document.hidden || root.classList.contains('boot')) return;
      if (!level) { level = ac.createGain(); level.gain.value = .8; level.connect(out); waves = { lead: pulse(.25), arp: pulse(.125) }; }
      duck = ac.createGain(); duck.connect(level);
      step &= ~3; next = ac.currentTime + .05; pump(); timer = setInterval(pump, 25);
    };
    const stopMusic = () => {
      if (!timer) return;
      clearInterval(timer); timer = null;
      const old = duck, t = ac.currentTime; old.gain.cancelScheduledValues(t); old.gain.setTargetAtTime(0, t, .02);
      setTimeout(() => old.disconnect(), 300); duck = null;
    };
    document.addEventListener('visibilitychange', () => (document.hidden ? stopMusic() : playMusic()));
    addEventListener('mh98-booted', playMusic);
    addEventListener('mh98-quiet', () => { hush = true; stopMusic(); });
    addEventListener('mh98-loud', () => { hush = false; playMusic(); });
    addEventListener('pagehide', () => { try { sessionStorage.setItem('mh98-music-at', String(step)); } catch (e) { /* from top */ } });

    const wake = () => start().then(playMusic);
    if (on || musicOn) {
      wake();
      const once = () => { wake(); removeEventListener('pointerdown', once, true); removeEventListener('keydown', once, true); };
      addEventListener('pointerdown', once, true); addEventListener('keydown', once, true);
    }
    const toggle = (label, key, get, set, onText, turnedOn, turnedOff) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'sound'; btn.dataset.toggle = key;
      btn.innerHTML = `${label}<span aria-hidden="true"></span>`;
      const show = () => { btn.setAttribute('aria-pressed', String(get())); btn.lastChild.textContent = get() ? onText : ': OFF'; };
      show();
      btn.addEventListener('click', () => {
        set(!get()); show();
        try { localStorage.setItem(key, get() ? 'on' : 'off'); } catch (e) { /* session only */ }
        if (get()) start().then(turnedOn); else turnedOff();
      });
      tray.insertBefore(btn, tray.querySelector('nav'));
      return btn;
    };
    if (tray) {
      toggleSoundBtn = toggle('SOUND', 'mh98-sound', () => on, v => { on = v; }, ': ON', () => play('chime'), () => {});
      toggleMusicBtn = toggle('MUSIC', 'mh98-music', () => musicOn, v => { musicOn = v; }, ': MID', () => { hush = false; playMusic(); }, stopMusic);
    }
    document.addEventListener('click', e => {
      const a = e.target.closest('a[href]');
      if (!a || !on || !ac || ac.state !== 'running' || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.target || a.hasAttribute('download') || a.origin !== location.origin || a.closest('.tasks')) return;
      play('link');
    });
    if (document.body.dataset.page === '404') addEventListener('load', () => setTimeout(() => play('miss'), 300));

    const HOVER = [['.wordmark, .site-nav a, .site-header .path', 'menu'], ['.icons a', 'icon'], ['.primary-link, .text-link, .yt', 'cta'], ['.tasks a, .footer .sound', 'btn']];
    const SCALE = [79, 84, 86, 88, 91, 93, 96];
    let over = null, last = 0;
    document.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse') return;
      const hit = HOVER.map(([sel, name]) => [e.target.closest(sel), name]).find(([el]) => el) || [null];
      if (hit[0] === over) return;
      over = hit[0];
      if (!over || performance.now() - last < 140) return;
      last = performance.now();
      const menu = [...document.querySelectorAll('.wordmark, .site-nav a, .site-header .path')];
      play(hit[1], SCALE[Math.min(Math.max(0, menu.indexOf(over)), SCALE.length - 1)]);
    });
    return play;
  })();

  /* FLUORITE.EYE YouTube facade: shows the PC-98 CRT card immediately and mounts YouTube on click. */
  const ytLink = document.querySelector('a[data-yt]');
  if (ytLink) {
    const openYt = e => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); ytLink.removeEventListener('click', openYt);
      const KEY = `mh98-yt-${ytLink.dataset.yt}`;
      let saved = { t: 0 };
      try { saved = { ...saved, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (err) { /* from start */ }
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (err) { /* visit only */ } };
      const box = document.createElement('div'), spot = document.createElement('div');
      box.className = 'yt-box'; box.append(spot); ytLink.replaceWith(box);
      let player = null, tickId = null;
      const fail = () => { clearInterval(tickId); if (box.isConnected) box.replaceWith(ytLink); dispatchEvent(new Event('mh98-loud')); };
      const mount = () => {
        player = new YT.Player(spot, {
          host: 'https://www.youtube-nocookie.com', videoId: ytLink.dataset.yt, width: '100%', height: '100%',
          playerVars: { autoplay: 1, start: Math.floor(saved.t), rel: 0, playsinline: 1, origin: location.origin },
          events: {
            onReady: () => { player.getIframe().title = ytLink.dataset.title || 'YouTube video'; player.playVideo(); },
            onError: fail,
            onStateChange: ev => {
              if (ev.data === 1) dispatchEvent(new Event('mh98-quiet'));
              else if (ev.data === 2) dispatchEvent(new Event('mh98-loud'));
              else if (ev.data === 0) { saved = { t: 0 }; dispatchEvent(new Event('mh98-loud')); }
              save();
            },
          },
        });
        tickId = setInterval(() => { if (player?.getPlayerState?.() === 1) { saved.t = player.getCurrentTime(); save(); } }, 1000);
      };
      if (window.YT?.Player) mount();
      else {
        window.onYouTubeIframeAPIReady = mount;
        const api = document.createElement('script');
        api.src = 'https://www.youtube.com/iframe_api'; api.onerror = fail;
        document.head.append(api);
      }
    };
    ytLink.addEventListener('click', openYt);
  }

  /* Optional ?boot BIOS sequence (callable via ?boot or DOS command launcher). */
  const boot = () => {
    if (document.querySelector('.boot-screen')) return;
    const scr = document.createElement('div');
    scr.className = 'boot-screen'; scr.setAttribute('aria-hidden', 'true');
    document.body.append(scr);
    const dir = (document.querySelector('.site-header .path')?.textContent || '').replace(/^A:\\|>$/g, '');
    const cmd = dir ? `CD \\${dir}` : 'DESKTOP';
    const head = ['mariyaholic-98 system  rev 9', ''], mem = 'Memory test   640 KB  OK', pal = 'Palette       16 colours  OK';
    const done = [...head, mem, pal, 'Font          Monaspace Krypton  OK', ''];
    const frames = [0, 160, 320, 480, 640].map(kb => [...head, `Memory test   ${String(kb).padStart(3)} KB`]);
    frames.push([...head, mem], [...head, mem, pal], done);
    const typing = frames.length;
    for (let n = 0; n < cmd.length; n += 2) frames.push([...done, 'A:\\>' + cmd.slice(0, n)]);
    const typed = frames.length;
    for (let n = 0; n < 3; n++) frames.push([...done, 'A:\\>' + cmd]);
    let f = 0;
    const show = () => {
      scr.textContent = frames[f].join('\n') + (f >= typing && f % 2 === 0 ? '_' : '');
      if (f === 0) sfx('post'); else if (f === 1) sfx('seek'); else if (f > typing && f <= typed) sfx('key');
    };
    const keys = ['keydown', 'wheel'];
    const end = () => {
      if (!scr.isConnected) return;
      clearInterval(timer); scr.remove(); root.classList.remove('boot'); dispatchEvent(new Event('mh98-booted'));
      keys.forEach(e => removeEventListener(e, end, true));
      try { localStorage.setItem('mh98-booted', '1'); } catch (e) { /* private mode */ }
    };
    show();
    const timer = setInterval(() => { if (++f >= frames.length) end(); else show(); }, 75);
    keys.forEach(e => addEventListener(e, end, { capture: true, passive: true }));
    scr.addEventListener('click', end);
  };
  if (wantBoot) {
    if (!document.hidden) boot();
    else {
      const shown = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', shown); boot(); } };
      document.addEventListener('visibilitychange', shown);
    }
  }

  /* Home panoramic bento desktop (>= 1200px): 4px snap-dragging, right-corner window shading, bounded z-index,
     and animated FLIP re-tiling via the taskbar TILE button. Inner pages get scroll-spy taskbar highlighting. */
  const desk = document.querySelector('.desk');
  let retileDesk = null;
  if (desk) {
    const wide = matchMedia('(min-width:1200px)');
    const wins = [...desk.querySelectorAll('.win[id]')];
    const tasks = [...document.querySelectorAll('.tasks a')];
    const stack = [...wins];
    let dragged = false, resizeTimer, baseDeskH = 0;
    const syncTileBtn = () => { if (tileBtn) tileBtn.hidden = !(wide.matches && (dragged || wins.some(w => w.classList.contains('shaded')))); };
    const syncDeskHeight = () => {
      if (!desk.classList.contains('pinned')) return;
      const maxBottom = wins.reduce((m, x) => Math.max(m, x.offsetTop + x.offsetHeight + 24), baseDeskH);
      desk.style.height = Math.ceil(maxBottom) + 'px';
    };
    const clampDesk = () => {
      if (!wide.matches || !desk.classList.contains('pinned')) return;
      const maxW = Math.max(240, desk.clientWidth - 24);
      wins.forEach(w => {
        if (w.offsetWidth > maxW) w.style.width = maxW + 'px';
        const maxX = Math.max(0, desk.clientWidth - w.offsetWidth - 12);
        const curX = parseFloat(w.style.left) || w.offsetLeft;
        if (curX > maxX) w.style.left = Math.max(0, Math.round(maxX / 4) * 4) + 'px';
      });
      syncDeskHeight();
    };
    const unpin = () => {
      desk.classList.remove('pinned'); desk.style.height = '';
      wins.forEach(w => { w.style.left = w.style.top = w.style.width = w.style.height = ''; });
    };
    const pin = () => {
      unpin();
      if (!wide.matches) { syncTileBtn(); return; }
      desk.classList.add('measuring');
      const d = desk.getBoundingClientRect();
      const spots = wins.map(w => { const r = w.getBoundingClientRect(); return [Math.round(r.left - d.left), Math.round(r.top - d.top), Math.round(r.width), Math.ceil(r.height)]; });
      desk.classList.remove('measuring');
      baseDeskH = Math.ceil(d.height);
      desk.style.height = baseDeskH + 'px';
      wins.forEach((w, i) => {
        w.style.left = spots[i][0] + 'px'; w.style.top = spots[i][1] + 'px'; w.style.width = spots[i][2] + 'px';
        if (!w.classList.contains('shaded')) {
          w.dataset.fullH = spots[i][3] + 'px';
          w.style.height = w.dataset.fullH;
        }
      });
      desk.classList.add('pinned'); syncDeskHeight(); syncTileBtn();
    };
    retileDesk = () => {
      const d = desk.getBoundingClientRect();
      const from = wins.map(w => { const r = w.getBoundingClientRect(); return [r.left - d.left, r.top - d.top, r.width]; });
      dragged = false;
      wins.forEach(w => { clearTimeout(w._flipTimer); w.classList.remove('shaded', 'flip-anim'); });
      tasks.forEach(b => b.classList.remove('is-shaded'));
      pin();
      if (wide.matches && live()) {
        const to = wins.map(w => [parseFloat(w.style.left), parseFloat(w.style.top), parseFloat(w.style.width)]);
        wins.forEach((w, i) => { w.style.left = from[i][0] + 'px'; w.style.top = from[i][1] + 'px'; w.style.width = from[i][2] + 'px'; });
        void desk.offsetWidth;
        wins.forEach((w, i) => {
          w.classList.add('flip-anim');
          w.style.left = to[i][0] + 'px'; w.style.top = to[i][1] + 'px'; w.style.width = to[i][2] + 'px';
          w._flipTimer = setTimeout(() => w.classList.remove('flip-anim'), 360);
        });
      }
      sfx('chime'); syncTileBtn();
    };
    tileBtn?.addEventListener('click', retileDesk);
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(pin);
    addEventListener('load', () => { if (!dragged && wide.matches) pin(); });
    wide.addEventListener('change', () => { dragged = false; wins.forEach(w => w.classList.remove('shaded')); tasks.forEach(b => b.classList.remove('is-shaded')); pin(); });
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (!dragged) pin(); else clampDesk(); }, 150);
    });

    const front = (w, { quiet = false, ping = false } = {}) => {
      if (!w) return;
      if (!quiet && !w.classList.contains('top')) sfx('open');
      const idx = stack.indexOf(w); if (idx >= 0) stack.splice(idx, 1); stack.push(w);
      stack.forEach((x, i) => { x.style.zIndex = String(10 + i); x.classList.toggle('top', x === w); });
      tasks.forEach(b => {
        const hit = b.dataset.for === w.id; b.classList.toggle('on', hit);
        if (hit) { b.setAttribute('aria-current', 'location'); revealTask(b); } else b.removeAttribute('aria-current');
      });
      if (ping && live()) { w.classList.remove('win-ping'); void w.offsetWidth; w.classList.add('win-ping'); }
    };
    const toggleShade = w => {
      const shaded = w.classList.toggle('shaded');
      w.style.height = shaded ? '' : (w.dataset.fullH || '');
      tasks.forEach(b => { if (b.dataset.for === w.id) b.classList.toggle('is-shaded', shaded); });
      sfx(shaded ? 'shade' : 'open');
      if (!dragged && wide.matches) pin(); else { syncDeskHeight(); syncTileBtn(); }
    };
    wins.forEach(w => {
      w.addEventListener('pointerdown', e => {
        front(w);
        const rect = w.getBoundingClientRect();
        if (e.clientY - rect.top > 30 || e.button !== 0 || e.target.closest('a, button')) return;
        if (wide.matches && rect.right - e.clientX <= 30) { e.preventDefault(); toggleShade(w); return; }
        if (!desk.classList.contains('pinned')) return;
        e.preventDefault();
        const startX = e.clientX, startY = e.clientY, sx = startX - w.offsetLeft, sy = startY - w.offsetTop;
        let lx = startX, ly = startY, movingWin = false;
        try { w.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
        const move = ev => {
          if (!movingWin && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
          if (!movingWin) { movingWin = true; dragged = true; w.classList.add('dragging'); syncTileBtn(); }
          const snap = v => Math.round(v / 4) * 4;
          const nextX = snap(Math.max(0, Math.min(Math.max(0, desk.clientWidth - w.offsetWidth - 12), ev.clientX - sx)));
          const nextY = snap(Math.max(0, ev.clientY - sy));
          w.style.left = nextX + 'px'; w.style.top = nextY + 'px';
          syncDeskHeight();
          if (Math.hypot(ev.clientX - lx, ev.clientY - ly) >= 24) { lx = ev.clientX; ly = ev.clientY; sfx('tick'); }
        };
        const up = () => {
          w.classList.remove('dragging');
          try { if (w.hasPointerCapture?.(e.pointerId)) w.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
          removeEventListener('pointermove', move); removeEventListener('pointerup', up);
          removeEventListener('pointercancel', up); removeEventListener('blur', up);
          syncDeskHeight();
        };
        addEventListener('pointermove', move); addEventListener('pointerup', up);
        addEventListener('pointercancel', up); addEventListener('blur', up);
      });
      w.addEventListener('dblclick', e => { if (wide.matches && e.clientY - w.getBoundingClientRect().top <= 30 && !e.target.closest('a, button')) toggleShade(w); });
      w.addEventListener('focusin', () => front(w, { quiet: true }));
    });
    const jumpTo = (w, quiet) => {
      if (!w) return null;
      if (w.classList.contains('shaded')) {
        w.classList.remove('shaded'); w.style.height = w.dataset.fullH || '';
        tasks.forEach(b => { if (b.dataset.for === w.id) b.classList.remove('is-shaded'); });
        if (!dragged && wide.matches) pin(); else { syncDeskHeight(); syncTileBtn(); }
      }
      front(w, { quiet, ping: !quiet }); return w;
    };
    const fromHash = quiet => jumpTo(location.hash && wins.find(x => '#' + x.id === location.hash), quiet);
    document.querySelectorAll('.tasks a, .icons a[href^="#w-"]').forEach(b => b.addEventListener('click', e => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const w = wins.find(x => x.id === (b.dataset.for || b.getAttribute('href')?.slice(1)));
      if (w) jumpTo(w, false);
    }));
    addEventListener('hashchange', () => fromHash(false));
    if (wins.length && !fromHash(true)) front(wins[0], { quiet: true });
  } else if (allWins.length && tasksNav) {
    const tasks = [...tasksNav.querySelectorAll('a')];
    const mark = w => {
      allWins.forEach(x => x.classList.toggle('top', x === w));
      tasks.forEach(b => {
        const hit = b.dataset.for === w.id; b.classList.toggle('on', hit);
        if (hit) { b.setAttribute('aria-current', 'location'); revealTask(b); } else b.removeAttribute('aria-current');
      });
    };
    tasks.forEach(b => b.addEventListener('click', () => {
      const w = document.getElementById(b.dataset.for);
      if (w) { mark(w); sfx('open'); if (live()) { w.classList.remove('win-ping'); void w.offsetWidth; w.classList.add('win-ping'); } }
    }));
    const visible = new Set();
    const pickSpy = () => {
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 24) { mark(allWins[allWins.length - 1]); return; }
      const pool = visible.size ? [...visible] : allWins;
      const hit = pool.slice().sort((a, b) => Math.abs(a.getBoundingClientRect().top - 76) - Math.abs(b.getBoundingClientRect().top - 76))[0];
      if (hit) mark(hit);
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => {
        es.forEach(e => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
        pickSpy();
      }, { rootMargin: '-56px 0px -35% 0px' });
      allWins.forEach(w => io.observe(w));
    }
    let spyTick = false;
    addEventListener('scroll', () => {
      if (spyTick) return; spyTick = true;
      requestAnimationFrame(() => { spyTick = false; pickSpy(); });
    }, { passive: true });
    mark(allWins.find(w => '#' + w.id === location.hash) || allWins[0]);
  }

  /* PC-98 DOS Command Palette (click A:\> [/] in header, press /, or press Ctrl+K) + CRT Image Viewer. */
  const pathBtn = document.querySelector('.site-header .path');
  const isEditable = el => {
    const node = el instanceof Element ? el : null;
    if (!node) return false;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)) return true;
    const ce = node.closest('[contenteditable]');
    return Boolean(ce && ce.isContentEditable);
  };
  const openCmd = () => {
    if (document.querySelector('.cmd-backdrop')) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sfx('open');
    const routes = [
      ['Home Desktop', 'A:\\>', '/index.html'], ['Portfolio & Works', 'A:\\WORKS>', '/works.html'],
      ['Papers & Lean 4 Preprints (7)', 'PAPERS', '/papers/'], ['Cygnus // Live Observatory', 'LIVE TESS', '/cygnus-live.html'],
      ['Programs (MH Ticker, Yozora, Tachyon, Kirameki...)', 'A:\\PROGRAMS>', '/programs.html'],
      ['Media Triad Page (Yozora · Kirameki · Omoi)', 'SUITE 01', '/triad.html'],
      ['Disk & Search Suite Page (Tachyon · Arkos)', 'SUITE 02', '/shimatsu.html'],
      ['Yozora', 'PRODUCT PAGE ↗', 'https://mariyaholic.github.io/yozora/'],
      ['Kirameki', 'PRODUCT PAGE ↗', 'https://mariyaholic.github.io/kirameki/'],
      ['Tachyon', 'PRODUCT PAGE ↗', 'https://mariyaholic.github.io/tachyon/'],
      ['Arkos', 'PRODUCT PAGE ↗', 'https://mariyaholic.github.io/arkos/'],
      ['MH Ticker', 'PRODUCT PAGE ↗', 'https://mariyaholic.github.io/mh-ticker/'],
      ['Starfire Hearth', 'PLAY ↗', 'https://mariyaholic.github.io/starfire_hearth_v2/'],
      ['Tachyon v1.2.1 · NTFS Filename Launcher', 'SHOWCASE', '/shimatsu.html#tachyon'],
      ['Arkos v0.2.0 · Volume Snapshot & Treemap', 'SHOWCASE', '/shimatsu.html#arkos'],
      ['Kirameki · Direct2D + mpv YouTube Player', 'SHOWCASE', '/triad.html#kirameki'],
      ['Omoi · Local History & Playback Catalogue', 'SHOWCASE', '/triad.html#omoi'],
      ['CSV Viewer & Parquet Viewer', 'SHOWCASE', '/shimatsu.html#viewers'],
      ['Lean 4 Proofs (lean-fc-proofs)', 'FORMAL MATH', '/works.html#lean-proofs'],
      ['Marketplace (Games & MT5 Tools)', 'A:\\MARKET>', '/marketplace.html'], ['Starfire Hearth (Details & Captures)', 'SHOWCASE', '/hearth.html'],
      ['Arcade × 13 Browser Games', 'ARCADE', '/arcade.html'], ['Serigraph Gallery (38 Series · 74 Plates)', 'GALLERY', '/gallery/'],
      ['Documentation Hub (12 Guides)', 'DOCS', '/docs/'], ['About Maria', 'A:\\ABOUT>', '/about.html'],
      ['How I Work (Taste)', 'WORKFLOW', '/taste.html'], ['Usage Telemetry', 'TOKENS', '/usage.html'],
      ['Master Portfolio Index', 'SITEMAP', '/sitemap.html'],
    ].map(([t, hint, url]) => ({ label: `GOTO · ${t}`, hint, run: () => { location.href = url; } }));
    const items = [
      ...allWins.map(w => ({ label: `WIN · ${w.dataset.win || w.id}`, hint: 'THIS PAGE', run: () => { location.hash = w.id; w.scrollIntoView({ behavior: live() ? 'smooth' : 'auto' }); } })),
      ...routes,
      ...(retileDesk ? [{ label: 'CMD · Tile & Reset Desktop Windows', hint: 'TILE', run: retileDesk }] : []),
      ...(toggleSoundBtn ? [{ label: 'CMD · Toggle FM Sound Effects', hint: 'SOUND', run: () => toggleSoundBtn.click() }] : []),
      ...(toggleMusicBtn ? [{ label: 'CMD · Toggle DESKTOP.MID Chip Music', hint: 'MUSIC', run: () => toggleMusicBtn.click() }] : []),
      { label: 'CMD · Replay BIOS POST Memory Test', hint: 'BOOT', run: boot },
    ];
    const bd = document.createElement('div');
    bd.className = 'cmd-backdrop';
    bd.innerHTML = '<div class="cmd-modal" role="dialog" aria-modal="true" aria-label="DOS Command Launcher"><div class="cmd-bar"><span>COMMAND.COM · QUICK JUMP</span><span>ESC TO CLOSE</span></div><div class="cmd-input-row"><span>A:\\&gt;</span><input class="cmd-input" type="text" placeholder="Type page, window, or command (tile, sound, music, boot)..." autocomplete="off"></div><ul class="cmd-list" role="listbox"></ul></div>';
    document.body.append(bd);
    const inp = bd.querySelector('.cmd-input'), list = bd.querySelector('.cmd-list');
    let filtered = items, sel = 0;
    const onDocKey = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    };
    const close = () => {
      document.removeEventListener('keydown', onDocKey, true);
      bd.remove();
      (prevFocus?.isConnected ? prevFocus : pathBtn)?.focus?.({ preventScroll: true });
    };
    const render = () => {
      list.innerHTML = '';
      filtered.forEach((it, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === sel));
        li.innerHTML = `<span>${it.label}</span><small>${it.hint}</small>`;
        li.addEventListener('click', () => { close(); it.run(); }); list.append(li);
      });
      list.children[sel]?.scrollIntoView({ block: 'nearest' });
    };
    inp.addEventListener('input', () => {
      const q = inp.value.trim().toLowerCase();
      filtered = q ? items.filter(it => (it.label + ' ' + it.hint).toLowerCase().includes(q)) : items;
      sel = 0; sfx('key'); render();
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' && filtered.length) { e.preventDefault(); sel = (sel + 1) % filtered.length; sfx('tick'); render(); }
      else if (e.key === 'ArrowUp' && filtered.length) { e.preventDefault(); sel = (sel - 1 + filtered.length) % filtered.length; sfx('tick'); render(); }
      else if (e.key === 'Enter' && filtered[sel]) { e.preventDefault(); const fn = filtered[sel].run; close(); fn(); }
    });
    document.addEventListener('keydown', onDocKey, true);
    bd.addEventListener('click', e => { if (e.target === bd) close(); });
    render(); inp.focus();
  };
  if (pathBtn) {
    pathBtn.removeAttribute('aria-hidden'); pathBtn.setAttribute('role', 'button'); pathBtn.tabIndex = 0;
    pathBtn.title = 'Open DOS Command Launcher (/ or Ctrl+K)';
    pathBtn.addEventListener('click', openCmd);
    pathBtn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCmd(); } });
  }
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.repeat) return;
    const typing = isEditable(e.target) || isEditable(document.activeElement);
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      if (typing) return;
      e.preventDefault(); e.stopPropagation(); openCmd();
    } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !document.querySelector('.cmd-backdrop, .loupe-backdrop, .boot-screen')) {
      e.preventDefault(); e.stopPropagation(); openCmd();
    }
  }, true);

  /* CRT Image Lightbox (VIEW.EXE) on standalone framed plates & captures. */
  document.addEventListener('click', e => {
    const img = e.target.closest('.art-frame img, .captures img, .thumbs img, .pic img');
    if (!img || img.closest('a') || document.querySelector('.loupe-backdrop')) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sfx('open');
    const name = (img.getAttribute('src') || 'IMAGE.PIC').split('/').pop().toUpperCase();
    const bd = document.createElement('div');
    bd.className = 'loupe-backdrop';
    bd.innerHTML = `<figure class="loupe-win" role="dialog" aria-modal="true" aria-label="${name}"><header><span>VIEW.EXE · ${name}</span><button type="button">CLOSE [ESC]</button></header><img src="${img.src}" alt=""></figure>`;
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      bd.remove();
      prevFocus?.focus?.({ preventScroll: true });
    };
    const onKey = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } };
    bd.addEventListener('click', ev => { if (ev.target === bd || ev.target.closest('button')) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(bd);
    bd.querySelector('button')?.focus({ preventScroll: true });
  });

  /* App sketches (programs, home) & step sequences (method, evidence, privacy, efficiency). */
  const sketches = [...document.querySelectorAll('[data-sketch]')];
  if (sketches.length) {
    const $$ = sel => [...document.querySelectorAll(sel)];
    const set = (key, text, cls) => $$(`[data-k="${key}"]`).forEach(el => { el.textContent = text; if (cls) el.className = cls; });
    const money = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const quotes = {
      XAU: { base: 4153.73, d: 2, w: 8, step: 1.6 }, XAG: { base: 56.59, d: 3, w: 9, step: .06 },
      BTC: { base: 81219, d: 0, w: 6, step: 60 }, DOW: { base: 52048, d: 0, w: 6, step: 18 },
      SPX: { base: 7743.75, d: 2, w: 8, step: 1.5 }, NAS: { base: 29801.5, d: 2, w: 9, step: 7 },
    };
    Object.values(quotes).forEach(x => { x.v = x.base; });
    const prev = 4141.33, BARS = '▁▂▃▄▅▆▇█';
    const spark = [4141, 4141, 4143, 4143, 4141, 4143, 4146, 4146, 4149, 4146, 4149, 4151, 4149, 4151, 4151, 4153, 4151, 4153, 4153, 4155, 4153, 4153, 4155];
    let age = 0, flashed = [];
    const tickQuotes = () => {
      flashed.forEach(el => { el.className = 'st1'; }); flashed = [];
      const names = Object.keys(quotes).filter(() => Math.random() < .35);
      if (Math.random() < .7) names.push('XAU');
      new Set(names).forEach(name => {
        const x = quotes[name], was = x.v;
        x.v += x.step * (Math.random() * 2 - 1) - (x.v - x.base) * .08;
        const up = x.v >= was;
        $$(`[data-q="${name}"]`).forEach(el => { el.textContent = money(x.v, x.d).padStart(x.w); el.className = up ? 'up' : 'dn'; flashed.push(el); });
        if (name === 'XAU') {
          age = 0; spark.push(x.v); spark.shift();
          const lo = Math.min(...spark), hi = Math.max(...spark);
          set('spark', spark.map(v => BARS[Math.round((v - lo) / (hi - lo || 1) * 7)]).join(''));
          const ch = x.v - prev, sg = ch < 0 ? '-' : '+';
          set('chg', `${(sg + Math.abs(ch).toFixed(2)).padStart(6)} ${(sg + Math.abs(ch / prev * 100).toFixed(2) + '%').padStart(7)}`, ch < 0 ? 'dn' : 'up');
        }
      });
      set('age', `${String(age).padStart(2)}s old`); age++;
      const now = new Date();
      set('clock', `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
    };
    const songs = [
      { src: 'SPOTIFY', title: 'Song title', artist: 'by the artist', album: 'on the album', dur: 220, btn: '[ Listen on Spotify ]', art: ['░▒▓▓▒░', '▒▓██▓▒'], c: 'ln' },
      { src: 'APPLE MUSIC', title: 'Another song', artist: 'by someone else', album: 'on a different album', dur: 178, btn: '[ Listen on Apple Music ]', art: ['▓▒░░▒▓', '░▒▓▓▒░'], c: 'kp' },
      { src: 'YOUTUBE MUSIC', title: 'A third song', artist: 'by a third artist', album: 'on a single', dur: 195, btn: '', art: ['▒░▓▓░▒', '▓█▒▒█▓'], c: 'lbl' },
    ];
    let song = 0, at = 72, artIn = 0;
    const clock = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`.padStart(5);
    const tickSong = () => {
      at += 10;
      if (at > songs[song].dur) {
        song = (song + 1) % songs.length; at = 0; artIn = 2;
        const s = songs[song];
        set('src', s.src.padEnd(13)); set('title', s.title.padEnd(22)); set('artist', s.artist.padEnd(22)); set('album', s.album.padEnd(22));
        set('t1', clock(s.dur).trim()); set('btn', s.btn.padEnd(25));
        set('art1', '      ', 'ax'); set('art2', '  ··  ', 'ax');
      } else if (artIn && !--artIn) {
        const s = songs[song]; set('art1', s.art[0], s.c); set('art2', s.art[1], s.c);
      }
      const filled = Math.round(at / songs[song].dur * 13);
      set('t0', clock(at)); set('barA', '━'.repeat(filled)); set('barB', '─'.repeat(13 - filled));
    };
    const seen = new Set();
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => es.forEach(e => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))));
      sketches.forEach(el => io.observe(el));
    }
    const hasTicker = sketches.some(el => el.dataset.sketch === 'ticker');
    const hasSong = sketches.some(el => el.dataset.sketch === 'discord');
    setInterval(() => {
      if (document.hidden || !seen.size || !live()) return;
      if (hasTicker) tickQuotes();
      if (hasSong) tickSong();
    }, 1000);
  }

  document.querySelectorAll('[data-sequence]').forEach(sequence => {
    const targets = [...sequence.querySelectorAll('[data-sequence-target]')];
    const steps = [...sequence.querySelectorAll('[data-sequence-step]')];
    const status = sequence.querySelector('[data-sequence-status]');
    const play = sequence.querySelector('[data-sequence-play]');
    const bars = sequence.dataset.sequence === 'bars';
    const labels = (steps.length ? steps : targets).map((item, i) => item.dataset.sequenceLabel || item.textContent.trim() || `Step ${i + 1}`);
    let timer = null, index = 0;
    const stop = () => { if (timer) clearInterval(timer); timer = null; if (play) play.disabled = false; };
    const select = next => {
      index = Math.max(0, Math.min(next, targets.length - 1));
      targets.forEach((target, i) => target.classList.toggle('is-active', i === index));
      steps.forEach((step, i) => step.setAttribute('aria-current', String(i === index)));
      if (status && !bars) status.textContent = `${labels[index]} · step ${index + 1} of ${targets.length}`;
      const pulse = sequence.querySelector('.trace-pulse, .receipt-pulse');
      const circle = targets[index]?.querySelector('circle');
      if (pulse && circle) { pulse.setAttribute('cx', circle.getAttribute('cx')); pulse.setAttribute('cy', circle.getAttribute('cy')); }
    };
    const replayBars = () => {
      if (live()) { sequence.classList.remove('is-playing'); void sequence.offsetWidth; sequence.classList.add('is-playing'); }
      if (status) status.textContent = live() ? 'Measured local inventory · bars replaying' : 'Measured local inventory · motion paused';
    };
    const playSequence = () => {
      stop(); if (bars) { replayBars(); return; }
      if (!targets.length) return;
      if (!live()) { select(targets.length - 1); return; }
      if (play) play.disabled = true; select(0);
      timer = setInterval(() => {
        if (!live()) { stop(); select(targets.length - 1); return; }
        if (index >= targets.length - 1) { stop(); return; }
        select(index + 1);
      }, 760);
    };
    steps.forEach((step, i) => step.addEventListener('click', () => { stop(); select(i); }));
    play?.addEventListener('click', playSequence);
    if (targets.length && !bars) select(0);
  });
})();
