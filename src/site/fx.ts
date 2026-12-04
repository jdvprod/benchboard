/** getfloorcall.com motion: fade sections in as they scroll into view, and play a match on the home page's hero phone.
 *  Everything is visible without this script; it only adds the movement. Respects "reduce motion". */
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.documentElement.classList.add("js");

const els = [...document.querySelectorAll<HTMLElement>(".reveal")];
if (calm || !("IntersectionObserver" in window)) els.forEach((e) => e.classList.add("in"));
else {
  const io = new IntersectionObserver((xs) => xs.forEach((x) => { if (x.isIntersecting) { x.target.classList.add("in"); io.unobserve(x.target); } }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach((e) => io.observe(e));
}

const us = document.querySelector<HTMLElement>("[data-us]"), them = document.querySelector<HTMLElement>("[data-them]"), feed = document.querySelector<HTMLElement>("[data-feed]");
if (us && them && feed && !calm) {
  const plays = ["Kill, #7 Maya C.", "Ace, #12 Sofia N.", "Block, #3 Riley P.", "Kill, #14 Ava R.", "Dig to kill, #2 Lena"];
  let a = 21, b = 20;
  const pop = (el: HTMLElement) => { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); };
  setInterval(() => {
    if (document.hidden) return;
    let text: string;
    if ((a >= 25 || b >= 25) && Math.abs(a - b) >= 2) { a = 0; b = 0; text = "New set"; }
    else if (Math.random() < 0.6) { a++; text = plays[Math.floor(Math.random() * plays.length)]; pop(us); }
    else { b++; text = "Ridgeview point"; pop(them); }
    us.textContent = String(a); them.textContent = String(b);
    const li = document.createElement("li"); li.textContent = text;
    const i = document.createElement("i"); i.textContent = `${a}–${b}`; li.appendChild(i);
    feed.prepend(li); while (feed.children.length > 4) feed.lastElementChild!.remove();
  }, 2400);
}

// ---------- the hero comes in: a word at a time, then the phone ----------
const hero = document.querySelector<HTMLElement>(".hero");
if (hero && !calm) {
  const h1 = hero.querySelector("h1");
  if (h1 && h1.childElementCount === 0) h1.innerHTML = (h1.textContent || "").split(" ").map((w, i) => `<span class="w" style="animation-delay:${0.08 + i * 0.09}s">${w}</span>`).join(" ");
  hero.classList.add("enter");
  // the phone leans toward the pointer; the cards drift the other way
  const stage = hero.querySelector<HTMLElement>(".stage"), ph = stage?.querySelector<HTMLElement>(".ph");
  if (stage && ph && matchMedia("(pointer:fine)").matches) {
    let raf = 0;
    hero.addEventListener("pointermove", (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = stage.getBoundingClientRect(), x = (e.clientX - (r.left + r.width / 2)) / r.width, y = (e.clientY - (r.top + r.height / 2)) / r.height;
        ph.style.transform = `perspective(1200px) rotateY(${(x * 10).toFixed(2)}deg) rotateX(${(-y * 8).toFixed(2)}deg)`;
        stage.style.setProperty("--px", (-x * 18).toFixed(1) + "px"); stage.style.setProperty("--py", (-y * 12).toFixed(1) + "px");
      });
    });
    hero.addEventListener("pointerleave", () => { ph.style.transform = ""; stage.style.setProperty("--px", "0px"); stage.style.setProperty("--py", "0px"); });
  }
}

// ---------- a thin progress bar in the nav as you read down the page ----------
if (!calm) {
  const bar = document.createElement("i"); bar.className = "readbar"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar);
  const set = () => { const h = document.documentElement.scrollHeight - innerHeight; bar.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`; };
  addEventListener("scroll", set, { passive: true }); set();
}

// ---------- the motion lab, live: a hitter's approach and swing, replayed the way the lab shows it ----------
// Smooth at any refresh rate (each moment is blended between the two nearest tracked frames), sharp on any screen,
// slow motion through the jump with a pause at contact, a trail behind the hitting hand, the numbers arriving as
// each phase passes, and a phase timeline along the bottom.
const mc = document.querySelector<HTMLCanvasElement>("[data-motion]");
if (mc) import("../motion/synth").then(({ synthAttack }) => import("../motion/mechanics").then(({ analyze, BONES, inches }) => {
  const FPS = 60, fr = synthAttack({ fps: FPS, flight: 0.62 }), an = analyze(fr, "attack", { heightM: 1.75 }), x = mc.getContext("2d")!;
  const n = fr.length, T = fr[n - 1].t, ph = (id: string) => an.phases.find((p) => p.id === id);
  const plant = ph("plant"), take = ph("takeoff"), contact = ph("contact"), land = ph("landing");
  const met = (id: string) => an.metrics.find((m) => m.id === id)?.text || "";
  const hand = an.hand === "L" ? [11, 13, 15, 17, 19, 21] : [12, 14, 16, 18, 20, 22], wr = hand[2], el = hand[1], sh = hand[0];
  // the pose at any moment: blended between the two nearest frames
  const pose = (t: number) => { const f = Math.max(0, Math.min(n - 1.001, t * FPS)), a = Math.floor(f), u = f - a, A = fr[a].k, B = fr[a + 1].k;
    return A.map((p, j) => { const q = B[j]; return p && q ? [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u] as [number, number] : p ? [p[0], p[1]] as [number, number] : null; }); };
  const hipX = (k: ([number, number] | null)[]) => { const a = k[23], b = k[24]; return a && b ? (a[0] + b[0]) / 2 : 0; };
  // the play script, in clip time: normal speed on the approach, a third through the air, a pause at contact
  const t0 = Math.max(0, (plant?.t ?? 0.8) - 1.1), tA = take ? take.t - 0.12 : T * 0.5, tL = land ? land.t + 0.1 : T * 0.8, tEnd = Math.min(T, (land?.t ?? T) + 0.55), tC = contact?.t ?? (tA + tL) / 2;
  const SLOW = 0.32, HOLD = 1.1, FADE = 0.45;
  const wall = (tt: number) => (tt <= tA ? tt - t0 : tA - t0 + (Math.min(tt, tL) - tA) / SLOW + (tt > tC ? HOLD : 0) + Math.max(0, tt - tL));
  const total = wall(tEnd) + FADE * 2;
  const clipAt = (w: number): { t: number; hold: number } => { // wall seconds into the loop → clip time, and how far into the contact pause
    if (w <= tA - t0) return { t: t0 + w, hold: 0 };
    const pre = tA - t0, toC = (tC - tA) / SLOW;
    if (w <= pre + toC) return { t: tA + (w - pre) * SLOW, hold: 0 };
    if (w <= pre + toC + HOLD) return { t: tC, hold: (w - pre - toC) / HOLD };
    const w2 = w - pre - toC - HOLD, toL = (tL - tC) / SLOW;
    if (w2 <= toL) return { t: tC + w2 * SLOW, hold: 0 };
    return { t: Math.min(tEnd, tL + (w2 - toL)), hold: 0 };
  };
  // the floor: where her feet are when they're down (the lowest the ankles get)
  const floorY = Math.max(...fr.flatMap((f) => [f.k[29], f.k[30], f.k[31], f.k[32], f.k[27], f.k[28]].filter((p): p is NonNullable<typeof p> => !!p).map((p) => p[1])));
  let cam: number | null = null, dpr = 1, W = 0, H = 0;
  const size = () => { dpr = Math.min(2.5, window.devicePixelRatio || 1); const r = mc.getBoundingClientRect(); W = r.width; H = r.width * (520 / 640); mc.width = Math.round(W * dpr); mc.height = Math.round(H * dpr); mc.style.height = H + "px"; };
  mc.dataset.w = String(mc.width); mc.dataset.h = String(mc.height);
  const ratio = +mc.dataset.h / +mc.dataset.w; size();
  addEventListener("resize", () => { size(); });
  const font = (wgt: number, px: number) => `${wgt} ${px}px Archivo, Inter, system-ui, sans-serif`;
  const draw = (w: number) => {
    const fadeIn = Math.min(1, w / FADE), body = w - FADE, fadeOut = Math.min(1, Math.max(0, (total - w) / FADE)), alpha = Math.min(fadeIn, fadeOut);
    const { t, hold } = clipAt(Math.max(0, Math.min(body, wall(tEnd)))), k = pose(t);
    const sc = (H * 0.74) / 1000, gy = H * 0.8, want = hipX(k);
    cam = cam == null || w < 0.05 ? want : cam + (want - cam) * 0.12;
    const ox = W * 0.44 - cam * sc, oy = gy - floorY * sc;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); x.globalAlpha = 1;
    // the floor and its lines, sliding by as the camera follows her
    x.strokeStyle = "rgba(125,180,255,.28)"; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, gy); x.lineTo(W, gy); x.stroke();
    x.fillStyle = "rgba(125,180,255,.22)"; for (let m = Math.floor((cam - 3000) / 400) * 400; m < cam + 3000; m += 400) { const sx = m * sc + ox; if (sx > -30 && sx < W + 30) x.fillRect(sx, gy + 7, 22, 2); }
    x.globalAlpha = alpha;
    // a fading trail behind the hitting hand, the last half second
    x.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy); x.lineCap = "round"; x.lineJoin = "round";
    const trail: [number, number][] = []; for (let s = 0; s <= 24 && t > tA - 0.15; s++) { const tt = t - (s / 24) * 0.5; if (tt < tA - 0.15) break; const p = pose(tt)[wr]; if (p) trail.push(p); }
    for (let s = 1; s < trail.length; s++) { x.strokeStyle = `rgba(125,180,255,${(0.55 * (1 - s / trail.length)).toFixed(3)})`; x.lineWidth = 10 * (1 - s / trail.length) + 2; x.beginPath(); x.moveTo(trail[s - 1][0], trail[s - 1][1]); x.lineTo(trail[s][0], trail[s][1]); x.stroke(); }
    // the body: bones, then joints; the hitting arm in blue
    x.shadowColor = "rgba(125,180,255,.55)"; x.shadowBlur = 10 * dpr;
    for (const [a, b] of BONES) { const p = k[a], q = k[b]; if (!p || !q) continue; const hot = hand.includes(a) && hand.includes(b);
      x.strokeStyle = hot ? "#7DB4FF" : "#E6ECF5"; x.lineWidth = hot ? 9 : 7.5; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); }
    x.shadowBlur = 0;
    const no = k[0], ls = k[11], rs = k[12];
    const lh = k[23], rh = k[24];
    if (ls && rs && lh && rh) { // the head sits on the line of the spine, above the shoulders
      const mx = (ls[0] + rs[0]) / 2, my = (ls[1] + rs[1]) / 2, hx = (lh[0] + rh[0]) / 2, hy = (lh[1] + rh[1]) / 2, len = Math.hypot(mx - hx, my - hy) || 1;
      const cx2 = mx + ((mx - hx) / len) * 62, cy2 = my + ((my - hy) / len) * 62;
      x.strokeStyle = "#E6ECF5"; x.lineWidth = 7.5; x.beginPath(); x.moveTo(mx, my); x.lineTo(mx + ((mx - hx) / len) * 30, my + ((my - hy) / len) * 30); x.stroke();
      x.fillStyle = "#E6ECF5"; x.beginPath(); x.arc(cx2, cy2, 30, 0, Math.PI * 2); x.fill(); } else if (no) { x.fillStyle = "#E6ECF5"; x.beginPath(); x.arc(no[0], no[1], 26, 0, Math.PI * 2); x.fill(); }
    for (const j of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const p = k[j]; if (!p) continue; x.fillStyle = "#0D1624"; x.beginPath(); x.arc(p[0], p[1], 7, 0, Math.PI * 2); x.fill(); x.strokeStyle = hand.includes(j) ? "#7DB4FF" : "#E6ECF5"; x.lineWidth = 3.5; x.stroke(); }
    // at contact: the arm's angle, drawn at the elbow
    if (hold > 0 || Math.abs(t - tC) < 0.02) { const S = k[sh], E = k[el], R = k[wr];
      if (S && E && R) { const a1 = Math.atan2(S[1] - E[1], S[0] - E[0]), a2 = Math.atan2(R[1] - E[1], R[0] - E[0]); let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const op = Math.min(1, hold * 4 + 0.2); x.globalAlpha = alpha * op; x.fillStyle = "rgba(125,180,255,.22)"; x.strokeStyle = "#7DB4FF"; x.lineWidth = 3; x.beginPath(); x.moveTo(E[0], E[1]); x.arc(E[0], E[1], 70, a1, a1 + d, d < 0); x.closePath(); x.fill(); x.stroke();
        x.setTransform(dpr, 0, 0, dpr, 0, 0); x.font = font(800, 15); x.fillStyle = "#fff"; x.textAlign = "left"; x.fillText(`Arm at contact ${met("reach")}`, (R[0] * sc + ox) + 14, (R[1] * sc + oy) + 4); x.globalAlpha = alpha; } }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    // the numbers, arriving as each phase passes
    const chips: string[] = []; if (plant && t >= plant.t) chips.push(`Knee at the plant ${met("load")}`); if (contact && t >= tC) chips.push(`Elbow on the draw: ${met("bow").toLowerCase()}`);
    x.font = font(600, 13); x.textAlign = "left"; chips.forEach((c, ci) => { const tw = x.measureText(c).width; x.fillStyle = "rgba(125,180,255,.14)"; x.beginPath(); x.roundRect?.(16, 16 + ci * 32, tw + 20, 24, 12); x.fill(); x.fillStyle = "#CFE0FF"; x.fillText(c, 26, 32 + ci * 32); });
    // jump height, counting up through the air
    if (take && t >= take.t) { const up = Math.min(1, (t - take.t) / Math.max(0.01, ((land?.t ?? take.t + 0.6) - take.t) * 0.55)), v = (an.jump || 0) * (1 - Math.pow(1 - up, 3));
      x.textAlign = "right"; x.font = font(800, Math.round(W * 0.075)); x.fillStyle = "#fff"; x.fillText(`${inches(v)} in`, W - 18, 16 + W * 0.07); x.font = font(600, 13); x.fillStyle = "#9AA8BC"; x.fillText("jump height", W - 18, 36 + W * 0.07); }
    // the phase timeline, with the playhead
    const tx0 = 18, tx1 = W - 18, ty = H - 26, at = (tt: number) => tx0 + ((tt - t0) / (tEnd - t0)) * (tx1 - tx0);
    x.strokeStyle = "rgba(230,236,245,.18)"; x.lineWidth = 3; x.lineCap = "round"; x.beginPath(); x.moveTo(tx0, ty); x.lineTo(tx1, ty); x.stroke();
    x.strokeStyle = "#7DB4FF"; x.beginPath(); x.moveTo(tx0, ty); x.lineTo(at(t), ty); x.stroke();
    x.font = font(600, 11); x.textAlign = "center";
    let lastX = -1e9;
    for (const p of [plant, take, contact, land]) { if (!p) continue; const px = at(p.t), on = t >= p.t; if (px - lastX < 56) continue; lastX = px; x.fillStyle = on ? "#7DB4FF" : "rgba(230,236,245,.35)"; x.beginPath(); x.arc(px, ty, 4, 0, Math.PI * 2); x.fill(); x.fillStyle = on ? "#E6ECF5" : "rgba(230,236,245,.45)"; x.fillText(p.label, px, ty + 18); }
    x.fillStyle = "#fff"; x.beginPath(); x.arc(at(t), ty, 5.5, 0, Math.PI * 2); x.fill();
    if (t > tA && t < tL) { x.textAlign = "left"; x.font = font(700, 11); x.fillStyle = "rgba(230,236,245,.6)"; x.fillText(hold > 0 ? "PAUSED AT CONTACT" : "SLOW MOTION", tx0, ty - 12); }
    x.globalAlpha = 1;
  };
  void ratio;
  if (calm) { draw(FADE + wall(tC) + HOLD * 0.6); return; }
  let start = 0, seen = false;
  new IntersectionObserver((xs) => { seen = xs[0].isIntersecting; }).observe(mc);
  const tick = (now: number) => { if (seen) { if (!start) start = now; const w = ((now - start) / 1000) % total; draw(w); } else start = 0; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));
