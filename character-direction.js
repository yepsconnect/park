const PI = Math.PI;

// Native side and diagonal drawings face screen-right. A positive camera-to-
// heading angle puts the character's forward direction on screen-left.
export function characterView(cameraYaw, heading, moving, phase = 0) {
  const angle = Math.atan2(Math.sin(cameraYaw - heading), Math.cos(cameraYaw - heading));
  const abs = Math.abs(angle);
  const flip = angle > 0;
  const frame = Math.floor(phase * 4) % 4;
  let name;
  if (!moving) {
    if (abs < PI / 8) name = 'idle-0-2.png';
    else if (abs < 3 * PI / 8) name = 'diagonal-0-1.png';
    else if (abs < 5 * PI / 8) return {name: angle < 0 ? 'idle-0-1.png' : 'idle-0-3.png', flip:false};
    else if (abs < 7 * PI / 8) name = 'diagonal-0-0.png';
    else name = 'idle-0-0.png';
    return {name, flip: name.startsWith('diagonal') && flip};
  }
  if (abs < PI / 8) name = `walk-2-${frame}.png`;
  else if (abs < 3 * PI / 8) name = `walk-front-diagonal-0-${frame}.png`;
  else if (abs < 5 * PI / 8) name = `walk-1-${frame}.png`;
  else if (abs < 7 * PI / 8) name = `walk-3-${frame}.png`;
  else name = `walk-0-${frame}.png`;
  return {name, flip: flip && abs > PI / 8 && abs < 7 * PI / 8};
}
