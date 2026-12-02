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

// ---------- the motion lab, live: a hitter's skeleton jumps and swings, with the numbers measured ----------
const mc = document.querySelector<HTMLCanvasElement>("[data-motion]");
if (mc) import("../motion/synth").then(({ synthAttack }) => import("../motion/mechanics").then(({ analyze, BONES, inches }) => {
  const fr = synthAttack({ fps: 60, flight: 0.62 }), an = analyze(fr, "attack", { heightM: 1.75 }), x = mc.getContext("2d")!;
  const W = mc.width, H = mc.height, sc = (H * 0.8) / 1000, gy = H * 0.92;
  // the camera follows her hips; the floor marks slide by so the run reads
  const hipX = (i: number) => { const a = fr[i].k[23], b = fr[i].k[24]; return a && b ? (a[0] + b[0]) / 2 : 0; };
  const plant = an.phases.find((p) => p.id === "plant"), contact = an.phases.find((p) => p.id === "contact");
  const draw = (i: number) => {
    const f = fr[i], k = f.k, cx = hipX(i), ox = W * 0.42 - cx * sc, oy = gy - 900 * sc; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
    x.strokeStyle = "rgba(125,180,255,.4)"; x.lineWidth = 2; x.beginPath(); x.moveTo(0, gy); x.lineTo(W, gy); x.stroke();
    x.fillStyle = "rgba(125,180,255,.35)"; for (let m = Math.floor((cx - 2000) / 300) * 300; m < cx + 2000; m += 300) { const sx = m * sc + ox; if (sx > -10 && sx < W + 10) x.fillRect(sx, gy + 6, 26, 3); }
    x.setTransform(sc, 0, 0, sc, ox, oy);
    const lw = 14;
    x.lineCap = "round"; x.shadowColor = "rgba(125,180,255,.9)"; x.shadowBlur = 18;
    for (const [a, b] of BONES) { const p = k[a], q = k[b]; if (!p || !q) continue; const hot = [12, 14, 16].includes(a) && [12, 14, 16].includes(b);
      x.strokeStyle = hot ? "#7DB4FF" : "#E8EEF6"; x.lineWidth = hot ? lw * 1.3 : lw; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); }
    const no = k[0]; if (no) { x.fillStyle = "#E8EEF6"; x.beginPath(); x.arc(no[0], no[1] - 14, 34, 0, 7); x.fill(); }
    x.shadowBlur = 0;
    const lab = (t: string, px: number, py: number) => { x.font = "800 44px Archivo, sans-serif"; x.fillStyle = "#7DB4FF"; x.fillText(t, px, py); };
    if (plant && Math.abs(i - plant.i) < 14) { const kn = k[25] || k[26]; if (kn) lab(`Plant · ${an.metrics.find((m) => m.id === "load")?.text}`, kn[0] + 40, kn[1]); }
    if (contact && Math.abs(i - contact.i) < 14) { const w = k[16]; if (w) lab(`Contact · ${an.metrics.find((m) => m.id === "reach")?.text}`, w[0] + 40, w[1] + 10); }
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.font = "800 64px Archivo, sans-serif"; x.fillStyle = "#fff"; x.textAlign = "right";
    const air = an.phases.find((p) => p.id === "takeoff"), land = an.phases.find((p) => p.id === "landing");
    if (air && land && i >= air.i) { x.fillText(`${inches(an.jump || 0)} in`, W - 24, 70); x.font = "600 18px Archivo, sans-serif"; x.fillStyle = "#9AA8BC"; x.fillText("jump height", W - 24, 96); }
    x.textAlign = "left";
  };
  if (calm) { draw(contact?.i || 0); return; }
  let i = 0, last = 0, seen = false;
  new IntersectionObserver((xs) => { seen = xs[0].isIntersecting; }).observe(mc);
  const tick = (now: number) => { if (seen && now - last > 33) { last = now; draw(i); i = (i + 1) % fr.length; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));
