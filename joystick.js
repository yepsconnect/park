// A captured pointer can travel outside the base without losing the stick.
// A second finger remains available for the camera.
export function createJoystick(base) {
  const state = {x:0, y:0, pointerId:null};
  const knob = base.querySelector('.joystick-knob');
  const deadZone = .12;
  function update(event) {
    const rect = base.getBoundingClientRect();
    const radius = rect.width * .32;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / radius);
    const scale = distance > 0 ? Math.min(distance, radius) / distance : 0;
    knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    const speed = Math.max(0, (strength - deadZone) / (1 - deadZone));
    state.x = distance > 0 ? dx / distance * speed : 0;
    state.y = distance > 0 ? dy / distance * speed : 0;
  }
  function reset() {
    const id = state.pointerId;
    state.pointerId = null;
    state.x = state.y = 0;
    knob.style.transform = 'translate(0px, 0px)';
    base.classList.remove('active');
    if (id !== null && base.hasPointerCapture(id)) base.releasePointerCapture(id);
  }
  base.addEventListener('pointerdown', event => {
    if (state.pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    state.pointerId = event.pointerId;
    base.setPointerCapture(event.pointerId);
    base.classList.add('active');
    update(event);
  });
  base.addEventListener('pointermove', event => {
    if (event.pointerId !== state.pointerId) return;
    event.preventDefault();
    update(event);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    base.addEventListener(type, event => { if (event.pointerId === state.pointerId) reset(); });
  }
  return {state, reset};
}
