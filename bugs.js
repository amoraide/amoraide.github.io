// Lets the bugs from Swarm 503 wander behind the top of the home page. They run from a finger or mouse.
// Only decoration: it is hidden from screen readers, takes no clicks, and is gone with less motion or more contrast.
const SHAPES = {
  fast: 'M0-11 10 8H-10Z',
  tough: 'M12 0 6 10.4H-6L-12 0-6-10.4H6Z',
  // The second part is a hole.
  splitter: 'M-9-9H9V9H-9ZM-3-3V3H3V-3Z',
};
const REACH = 150; // How close a finger or mouse can come, in pixels.
const FADE = 40; // Bugs start to fade this far from text. Narrow screens use less, as they have few gaps.
const FAINT = 0.12; // How visible a bug is behind text. From 0.16 the words get too hard to read.
const TOP_SPEED = 620;

const svg = (tag, attributes) => {
  const made = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  return made;
};
const between = (low, high) => low + Math.random() * (high - low);

const main = document.querySelector('main');
const field = svg('svg', { class: 'bugs', 'aria-hidden': true });
const calm = [matchMedia('(prefers-reduced-motion: reduce)'), matchMedia('(prefers-contrast: more)')];
let bugs = [];
let lines = [];
let width = 0;
let height = 0;
let fade = FADE;
let pointer = null;
let onScreen = true;
let frame = 0;
let before = 0;

function makeBug() {
  const names = Object.keys(SHAPES);
  const kind = names[Math.floor(Math.random() * names.length)];
  const shape = svg('path', { class: kind, d: SHAPES[kind] });
  field.append(shape);
  return {
    shape,
    x: between(0, width),
    y: between(0, height),
    speedX: 0,
    speedY: 0,
    heading: between(0, 2 * Math.PI),
    pace: between(14, 34),
    angle: between(0, 360),
    spin: between(-25, 25),
  };
}

// Finds where the words are, and fills the space above the first section.
function measure() {
  width = document.documentElement.clientWidth;
  height = main.querySelector('section').getBoundingClientRect().top + scrollY;
  fade = Math.min(FADE, width / 26);
  field.setAttribute('width', width);
  field.setAttribute('height', height);
  const words = document.createRange();
  lines = [...main.children]
    .filter((part) => part.tagName !== 'SECTION')
    .flatMap((part) => {
      words.selectNodeContents(part);
      return [...words.getClientRects()].map((line) => ({
        left: line.left,
        right: line.right,
        top: line.top + scrollY,
        bottom: line.bottom + scrollY,
      }));
    });
  const wanted = Math.round(Math.min(48, Math.max(14, (width * height) / 10000)));
  while (bugs.length < wanted) bugs.push(makeBug());
  for (const { shape } of bugs.splice(wanted)) shape.remove();
}

// Pushes a bug away from the finger or mouse, harder the closer it is.
function push(bug, seconds) {
  const awayX = bug.x - pointer.x;
  const awayY = bug.y - pointer.y;
  const distance = Math.hypot(awayX, awayY) || 1;
  if (distance >= REACH) return;
  const strength = (4200 * (1 - distance / REACH) * seconds) / distance;
  bug.speedX += awayX * strength;
  bug.speedY += awayY * strength;
  bug.heading = Math.atan2(awayY, awayX);
}

function turn(bug, heading, speedX, speedY) {
  Object.assign(bug, { heading: heading + between(-1, 1), speedX, speedY });
}

function run(bug, seconds) {
  bug.heading += between(-2, 2) * seconds;
  if (pointer) push(bug, seconds);
  // Bounce off the edges, so scared bugs do not line up along them.
  if (bug.x < 0) turn(bug, 0, Math.abs(bug.speedX), bug.speedY);
  if (bug.x > width) turn(bug, Math.PI, -Math.abs(bug.speedX), bug.speedY);
  if (bug.y < 0) turn(bug, Math.PI / 2, bug.speedX, Math.abs(bug.speedY));
  if (bug.y > height - 14) turn(bug, -Math.PI / 2, bug.speedX, -Math.abs(bug.speedY));

  const slow = Math.min(1, TOP_SPEED / (Math.hypot(bug.speedX, bug.speedY) || 1)) * Math.exp(-2.5 * seconds);
  bug.speedX *= slow;
  bug.speedY *= slow;
  bug.x = Math.min(width + 15, Math.max(-15, bug.x + (bug.speedX + Math.cos(bug.heading) * bug.pace) * seconds));
  bug.y = Math.min(height - 12, Math.max(-15, bug.y + (bug.speedY + Math.sin(bug.heading) * bug.pace) * seconds));
  bug.angle += (bug.spin + bug.speedX) * seconds;
}

function draw({ shape, x, y, angle }) {
  let room = fade;
  for (const { left, right, top, bottom } of lines) {
    room = Math.min(room, Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)) - 14);
  }
  shape.setAttribute('opacity', (FAINT + (0.85 - FAINT) * (Math.max(0, room) / fade)).toFixed(2));
  shape.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
}

function step(now) {
  const seconds = Math.min(0.05, (now - before) / 1000);
  before = now;
  for (const bug of bugs) {
    run(bug, seconds);
    draw(bug);
  }
  frame = requestAnimationFrame(step);
}

// Runs only when it can be seen, to save battery.
function update() {
  const root = document.documentElement.dataset;
  const wanted = root.motion !== 'less' && root.contrast !== 'more' && !calm.some(({ matches }) => matches);
  field.toggleAttribute('hidden', !wanted);
  cancelAnimationFrame(frame);
  if (!wanted || !onScreen) return;
  before = performance.now();
  frame = requestAnimationFrame(step);
}

const follow = (event) => {
  pointer = { x: event.pageX, y: event.pageY };
};
const forget = () => {
  pointer = null;
};
addEventListener('pointermove', follow);
addEventListener('pointerdown', (event) => {
  follow(event);
  // A quick tap is over before the bugs would notice, so it gives them one big push.
  for (const bug of bugs) push(bug, 0.15);
});
addEventListener('pointercancel', forget);
addEventListener('pointerup', (event) => event.pointerType !== 'mouse' && forget());
document.documentElement.addEventListener('pointerleave', forget);

document.body.prepend(field);
measure();
new ResizeObserver(measure).observe(main);
new IntersectionObserver(([entry]) => {
  onScreen = entry.isIntersecting;
  update();
}).observe(field);
new MutationObserver(update).observe(document.documentElement, { attributeFilter: ['data-motion', 'data-contrast'] });
for (const query of calm) query.addEventListener('change', update);
update();
