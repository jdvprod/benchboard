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
