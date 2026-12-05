/* ==========================================================
   Laser-engraving intro.
   Raster-engraves the logo line by line (like a real laser
   engraver), then vector-cuts the diagonal "cut line" slash,
   cools, and reveals the site.

   Plays only on the homepage, once per browser session.
   Add ?intro to the URL to force it to replay.
   ========================================================== */
(function () {
  var root = document.documentElement;
  var overlay = document.getElementById('intro');
  if (!overlay) return;
  if (!root.classList.contains('intro') || !window.CLC_LOGO) {
    overlay.parentNode.removeChild(overlay);
    root.classList.remove('intro');
    root.classList.add('ready');
    return;
  }
  try { sessionStorage.setItem('clc-intro-seen', '1'); } catch (e) {}

  var D = window.CLC_LOGO;
  var canvas = overlay.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  var statusEl = overlay.querySelector('.intro-status');
  var skipBtn = overlay.querySelector('.skip');

  // timeline (ms)
  var T_RASTER = 2000, T_CUT = 600, T_COOL = 700;
  var PASSES = 46;

  var img = new Image();
  var finished = false, raf = 0, t0 = 0, last = 0;
  var dpr, W, H, L, scale, body, passes, ls;
  var sparks = [], smoke = [], trail = [];
  var lastStatus = '';

  /* ---------------- helpers ---------------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function easeInOut(t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function rand(a, b) { return a + Math.random() * (b - a); }

  function edgeAt(e, t) {
    for (var i = 0; i < e.length - 1; i++) {
      if (t >= e[i][0] && t <= e[i + 1][0]) {
        var k = (t - e[i][0]) / (e[i + 1][0] - e[i][0]);
        return e[i][1] + (e[i + 1][1] - e[i][1]) * k;
      }
    }
    return 0;
  }
  var A = D.slashA, B = D.slashB;
  var sdx = B[0] - A[0], sdy = B[1] - A[1], slen = Math.hypot(sdx, sdy);
  var snx = -sdy / slen, sny = sdx / slen;

  // polygon (image px) covering the slash from its tip up to tc (0..1)
  function slashPoly(tc, pad) {
    var pts = [], n = Math.max(2, Math.ceil(tc * 48)), i, t, s;
    for (i = 0; i <= n; i++) {
      t = tc * i / n; s = edgeAt(D.left, t) - pad;
      pts.push([A[0] + sdx * t + snx * s, A[1] + sdy * t + sny * s]);
    }
    for (i = n; i >= 0; i--) {
      t = tc * i / n; s = edgeAt(D.right, t) + pad;
      pts.push([A[0] + sdx * t + snx * s, A[1] + sdy * t + sny * s]);
    }
    return pts;
  }
  function tracePoly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  }
  // image px -> screen px
  function sx(x) { return L.x + x * scale; }
  function sy(y) { return L.y + y * scale; }

  // is there ink under this screen point? (uses the pre-baked mask)
  function inkAt(x, y) {
    var u = (x - L.x) / L.w, v = (y - L.y) / L.h;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    var m = D.mask, gx = Math.floor(u * m.w), gy = Math.floor(v * m.h);
    var nib = parseInt(m.rows[gy].charAt(gx >> 2), 16);
    return ((nib >> (3 - (gx & 3))) & 1) === 1;
  }
  function rowHasInk(v0, v1) {
    var m = D.mask, a = Math.floor(v0 * m.h), b = Math.min(m.h - 1, Math.floor(v1 * m.h));
    for (var r = a; r <= b; r++) if (/[1-9a-f]/.test(m.rows[r])) return true;
    return false;
  }

  /* ---------------- layout ---------------- */
  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);

    var ratio = D.w / D.h;
    var lw = Math.min(W * 0.72, 390, H * 0.5 * ratio);
    var lh = lw / ratio;
    L = { x: (W - lw) / 2, y: (H - lh) / 2 - Math.min(20, H * 0.03), w: lw, h: lh };
    scale = lw / D.w;

    // the logo minus its slash — the slash gets "cut" separately at the end
    body = body || document.createElement('canvas');
    body.width = Math.max(1, Math.round(lw * dpr)); body.height = Math.max(1, Math.round(lh * dpr));
    var b = body.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, body.width, body.height);
    b.drawImage(img, 0, 0, body.width, body.height);
    b.globalCompositeOperation = 'destination-out';
    b.setTransform(body.width / D.w, 0, 0, body.height / D.h, 0, 0);
    tracePoly(b, slashPoly(1, 1.3));
    b.fill();

    // raster passes; blank rows go faster, like a real machine skipping empty lines
    ls = L.h / PASSES;
    passes = []; var total = 0, i;
    for (i = 0; i < PASSES; i++) {
      var w = rowHasInk(i / PASSES, (i + 1) / PASSES) ? 1 : 0.28;
      passes.push({ w: w, start: total }); total += w;
    }
    for (i = 0; i < PASSES; i++) { passes[i].start /= total; passes[i].w /= total; }
  }

  /* ---------------- particles ---------------- */
  function emitSparks(x, y, n, power) {
    for (var i = 0; i < n && sparks.length < 500; i++) {
      var ang = rand(-Math.PI * .95, -Math.PI * .05);
      var sp = rand(60, 260) * power;
      sparks.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, age: 0, max: rand(220, 650) });
    }
  }
  function emitSmoke(x, y) {
    if (smoke.length > 60) return;
    smoke.push({ x: x + rand(-3, 3), y: y, vx: rand(-8, 8), vy: rand(-38, -22), age: 0, max: rand(900, 1500), r: rand(4, 7) });
  }
  function stepParticles(dt) {
    var i, p;
    for (i = sparks.length - 1; i >= 0; i--) {
      p = sparks[i]; p.age += dt * 1000;
      if (p.age > p.max) { sparks.splice(i, 1); continue; }
      p.vy += 620 * dt; p.vx *= 0.985;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (i = smoke.length - 1; i >= 0; i--) {
      p = smoke[i]; p.age += dt * 1000;
      if (p.age > p.max) { smoke.splice(i, 1); continue; }
      p.x += (p.vx + Math.sin(p.age / 180) * 6) * dt; p.y += p.vy * dt; p.r += 14 * dt;
    }
  }
  function drawParticles() {
    var i, p, k;
    for (i = 0; i < smoke.length; i++) {
      p = smoke[i]; k = p.age / p.max;
      var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.2);
      g.addColorStop(0, 'rgba(70,72,90,' + (0.09 * (1 - k)) + ')');
      g.addColorStop(1, 'rgba(70,72,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineCap = 'round';
    for (i = 0; i < sparks.length; i++) {
      p = sparks[i]; k = p.age / p.max;
      ctx.strokeStyle = 'hsla(' + (44 - 34 * k) + ',100%,' + (62 - 18 * k) + '%,' + (1 - k) + ')';
      ctx.lineWidth = 1.6 - k;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022); ctx.stroke();
    }
  }

  /* ---------------- laser head ---------------- */
  function drawLaser(x, y, firing, intensity) {
    var g;
    if (firing) {
      var flick = rand(0.85, 1.15) * intensity;
      // blue-violet bloom (diode lasers are ~445nm — conveniently on-brand)
      g = ctx.createRadialGradient(x, y, 0, x, y, 30 * flick);
      g.addColorStop(0, 'rgba(80,70,255,.55)');
      g.addColorStop(.35, 'rgba(60,55,240,.22)');
      g.addColorStop(1, 'rgba(60,55,240,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 30 * flick, 0, Math.PI * 2); ctx.fill();
      // burning-material glow
      g = ctx.createRadialGradient(x, y, 0, x, y, 10 * flick);
      g.addColorStop(0, 'rgba(255,214,150,1)');
      g.addColorStop(.5, 'rgba(255,140,50,.6)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 10 * flick, 0, Math.PI * 2); ctx.fill();
      // white-hot core
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x, y, 2.6 * flick, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(70,60,255,.45)';
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawMachine(x, y, alpha) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // gantry rail
    ctx.strokeStyle = 'rgba(5,10,99,.10)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); ctx.stroke();
    // carriage tick
    ctx.strokeStyle = 'rgba(5,10,99,.28)';
    ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x, y - 7); ctx.moveTo(x, y + 7); ctx.lineTo(x, y + 14); ctx.stroke();
    ctx.restore();
  }

  function drawFrame(alpha) {
    if (alpha <= 0) return;
    var p = 16, c = 16, x0 = L.x - p, y0 = L.y - p, x1 = L.x + L.w + p, y1 = L.y + L.h + p;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = 'rgba(11,27,163,.45)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + c); ctx.lineTo(x0, y0); ctx.lineTo(x0 + c, y0);
    ctx.moveTo(x1 - c, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + c);
    ctx.moveTo(x1, y1 - c); ctx.lineTo(x1, y1); ctx.lineTo(x1 - c, y1);
    ctx.moveTo(x0 + c, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - c);
    ctx.stroke();
    ctx.restore();
  }

  function setStatus(s) {
    if (s !== lastStatus && statusEl) { statusEl.textContent = s; lastStatus = s; }
  }

  /* ---------------- frame ---------------- */
  function frame(now) {
    if (finished) return;
    if (!t0) { t0 = now; last = now; }
    var e = now - t0, dt = Math.min(0.05, (now - last) / 1000); last = now;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';

    var frameAlpha = clamp(e / 300, 0, 1) * (1 - clamp((e - T_RASTER - T_CUT) / 400, 0, 1));
    drawFrame(frameAlpha);

    if (e < T_RASTER) {
      /* ---- 1. raster engrave ---- */
      var p = e / T_RASTER, i = 0;
      while (i < PASSES - 1 && passes[i + 1].start <= p) i++;
      var f = clamp((p - passes[i].start) / passes[i].w, 0, 1);
      var fwd = i % 2 === 0;
      var lx = L.x - 10 + (fwd ? f : 1 - f) * (L.w + 20);
      var rowY = L.y + i * ls, ly = rowY + ls / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(L.x - 2, L.y - 2, L.w + 4, i * ls + 2);
      if (fwd) ctx.rect(L.x - 2, rowY, lx - L.x + 2, ls); else ctx.rect(lx, rowY, L.x + L.w + 2 - lx, ls);
      ctx.clip();
      ctx.drawImage(body, L.x, L.y, L.w, L.h);
      // fresh lines glow hot, then cool to brand blue
      ctx.globalCompositeOperation = 'source-atop';
      var hg = ctx.createLinearGradient(0, ly - ls * 4.5, 0, ly + ls / 2);
      hg.addColorStop(0, 'rgba(255,110,30,0)');
      hg.addColorStop(.6, 'rgba(255,130,40,.35)');
      hg.addColorStop(1, 'rgba(255,226,180,.95)');
      ctx.fillStyle = hg; ctx.fillRect(L.x - 2, ly - ls * 4.5, L.w + 4, ls * 5.5);
      ctx.restore();

      var firing = inkAt(lx, ly) || inkAt(lx, ly - ls * .3) || inkAt(lx, ly + ls * .3);
      if (firing) {
        emitSparks(lx, ly, Math.random() < .7 ? 2 : 1, .7);
        if (Math.random() < .35) emitSmoke(lx, ly);
      }
      stepParticles(dt); drawParticles();
      drawMachine(lx, ly, 1);
      drawLaser(lx, ly, firing, 1);
      setStatus('Engraving  ' + Math.round(p * 100) + '%');

    } else if (e < T_RASTER + T_CUT) {
      /* ---- 2. vector-cut the slash ---- */
      var q = (e - T_RASTER) / T_CUT, tc = easeInOut(q);
      var cool = clamp(1 - q * 1.6, 0, 1);

      ctx.drawImage(body, L.x, L.y, L.w, L.h);
      if (cool > 0) { // residual heat on the last engraved lines
        ctx.save(); ctx.globalCompositeOperation = 'source-atop';
        var rg = ctx.createLinearGradient(0, L.y + L.h - ls * 7, 0, L.y + L.h);
        rg.addColorStop(0, 'rgba(255,110,30,0)'); rg.addColorStop(1, 'rgba(255,170,90,' + (.8 * cool) + ')');
        ctx.fillStyle = rg; ctx.fillRect(L.x, L.y + L.h - ls * 7, L.w, ls * 7);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(L.x, L.y); ctx.scale(scale, scale);
      tracePoly(ctx, slashPoly(tc, 1.6)); ctx.clip();
      ctx.drawImage(img, 0, 0, D.w, D.h);
      ctx.globalCompositeOperation = 'source-atop';
      var tx = A[0] + sdx * tc, ty = A[1] + sdy * tc;
      var back = Math.max(0, tc - .35);
      var cg = ctx.createLinearGradient(A[0] + sdx * back, A[1] + sdy * back, tx, ty);
      cg.addColorStop(0, 'rgba(255,120,40,0)'); cg.addColorStop(1, 'rgba(255,230,190,.95)');
      ctx.fillStyle = cg; ctx.fillRect(0, 0, D.w, D.h);
      ctx.restore();

      var cx = sx(tx), cy = sy(ty);
      trail.push({ x: cx, y: cy, t: e });
      emitSparks(cx, cy, 4, 1.15);
      if (Math.random() < .5) emitSmoke(cx, cy);
      stepParticles(dt);
      drawTrail(e);
      drawParticles();
      drawLaser(cx, cy, true, 1.25);
      setStatus('Cutting the line');

    } else {
      /* ---- 3. cool down, polish, reveal ---- */
      var r = (e - T_RASTER - T_CUT) / T_COOL;
      ctx.drawImage(img, L.x, L.y, L.w, L.h);
      // light sheen sweeping across the finished engraving
      var sw = clamp(r * 1.25, 0, 1);
      if (sw > 0 && sw < 1) {
        ctx.save(); ctx.globalCompositeOperation = 'source-atop';
        var bx = L.x - L.w * .5 + sw * L.w * 2;
        var sg = ctx.createLinearGradient(bx - 90, L.y, bx + 90, L.y + L.h * .4);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.5, 'rgba(160,175,255,.55)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg; ctx.fillRect(L.x, L.y, L.w, L.h);
        ctx.restore();
      }
      stepParticles(dt); drawTrail(e); drawParticles();
      setStatus('Crafted with precision');
      if (r >= 1) { finish(); return; }
    }
    raf = requestAnimationFrame(frame);
  }

  function drawTrail(now) {
    ctx.save(); ctx.lineCap = 'round';
    for (var i = trail.length - 1; i > 0; i--) {
      var a = 1 - (now - trail[i].t) / 420;
      if (a <= 0) { trail.splice(0, i); break; }
      ctx.strokeStyle = 'rgba(80,70,255,' + (a * .28) + ')'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,225,175,' + a + ')'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- lifecycle ---------------- */
  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    overlay.classList.add('out');
    root.classList.add('ready');
    setTimeout(function () {
      root.classList.remove('intro');
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 750);
    window.removeEventListener('resize', layout);
    document.removeEventListener('keydown', onKey);
  }
  function onKey(ev) { if (ev.key === 'Escape') finish(); }

  skipBtn && skipBtn.addEventListener('click', finish);
  document.addEventListener('keydown', onKey);
  setTimeout(finish, T_RASTER + T_CUT + T_COOL + 4000); // safety net

  img.onload = function () {
    layout();
    window.addEventListener('resize', layout);
    raf = requestAnimationFrame(frame);
  };
  img.onerror = finish;
  img.src = 'assets/logo.png';
})();
