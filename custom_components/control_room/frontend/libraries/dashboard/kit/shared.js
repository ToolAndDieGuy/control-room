// One clock and one watcher of what's in sight, shared by every card on the page.

const minute = new Set();
let timer = null;

function tick() {
  timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
  for (const fn of [...minute]) fn();
}

/** Call fn as each minute begins; returns a function that stops it. */
export function onMinute(fn) {
  minute.add(fn);
  if (!timer) timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
  return () => {
    minute.delete(fn);
    if (!minute.size) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

const watched = new WeakMap();
let eye = null;

/** Tell fn(true | false) as the element comes into sight (or nearly) and leaves it; returns a function that stops. */
export function onSight(el, fn) {
  if (typeof IntersectionObserver === "undefined") {
    fn(true);
    return () => {};
  }
  eye ??= new IntersectionObserver((entries) => entries.forEach((entry) => watched.get(entry.target)?.(entry.isIntersecting)), {
    rootMargin: "300px 0px",
  });
  watched.set(el, fn);
  eye.observe(el);
  return () => {
    watched.delete(el);
    eye.unobserve(el);
  };
}
