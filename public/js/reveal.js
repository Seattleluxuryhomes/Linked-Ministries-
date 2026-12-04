/* reveal.js — the front's sections ease up into place as a person scrolls to them. Only what starts below the first screen waits, so
   nothing a person already sees ever blinks, and with no script everything simply shows. A person who asks their phone for less motion
   gets none: the sections are there from the start. Nothing loops, nothing is stored, nothing is sent. */
const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const parts = [...document.querySelectorAll(".reveal")];
if (!still && "IntersectionObserver" in window) {
  const io = new IntersectionObserver((seen) => {
    for (const s of seen) if (s.isIntersecting) { s.target.classList.add("in"); io.unobserve(s.target); }
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 });
  for (const el of parts) {
    if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add("waiting"); io.observe(el); }
  }
}
