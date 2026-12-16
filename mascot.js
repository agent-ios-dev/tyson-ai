const cards = [...document.querySelectorAll(".mascot")];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const poses = ["idle", "blink", "thinking", "listening", "speaking", "happy"];
const sources = Object.fromEntries(poses.map(pose => [
  pose, new URL("./assets/tyson-" + pose + ".webp", import.meta.url).href
]));

for (const src of Object.values(sources)) {
  const image = new Image();
  image.src = src;
}

let state = "idle";
let frame = "idle";
let timer;

function show(pose) {
  frame = pose;
  for (const card of cards) {
    card.dataset.pose = state;
    const image = card.querySelector("img");
    if (image.src !== sources[pose]) image.src = sources[pose];
  }
}

function animate() {
  if (motion.matches || document.hidden) return;
  if (state === "idle") {
    const next = frame === "blink" ? "idle" : "blink";
    timer = setTimeout(() => {
      show(next);
      animate();
    }, next === "blink" ? 2800 + Math.random() * 2600 : 155);
  }
  if (state === "speaking") {
    timer = setTimeout(() => {
      show(frame === "speaking" ? "idle" : "speaking");
      animate();
    }, frame === "speaking" ? 230 : 140);
  }
}

function restart() {
  clearTimeout(timer);
  show(state);
  animate();
}

export function setMascot(pose) {
  if (state === pose) return;
  state = pose;
  restart();
}

motion.addEventListener("change", restart);
document.addEventListener("visibilitychange", restart);
restart();
