// Maintain two packed instance buffers. Move the eligible prefix between tiers
// as its projected diameter crosses the switch thresholds.
export function createThinInstanceImpostorLod({source, impostor, matrices, colors, count, eligible = count, prototypeRadius,
  spriteBelow = 8, meshAbove = 11}) {
  const bands = [source, impostor].map((mesh, tierIndex) => {
    const transforms = tierIndex ? new Float32Array(count * 16) : matrices.slice(0, count * 16);
    const tints = tierIndex ? new Float32Array(count * 4) : colors.slice(0, count * 4);
    const ids = new Uint32Array(count);
    const size = tierIndex ? 0 : count;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', transforms, 16, false);
    mesh.thinInstanceSetBuffer('color', tints, 4, false);
    mesh.thinInstanceCount = size;
    mesh.isVisible = size > 0;
    return {mesh, transforms, tints, ids, size, dirtyStart:count, dirtyEnd:0};
  });
  const tier = new Uint8Array(count), slots = new Uint32Array(count), radius = new Float32Array(eligible);
  for (let i = 0; i < count; i++) bands[0].ids[i] = slots[i] = i;
  for (let i = 0; i < eligible; i++) {
    const k = i * 16;
    radius[i] = prototypeRadius * Math.max(Math.hypot(...matrices.subarray(k,k+3)),
      Math.hypot(...matrices.subarray(k+4,k+7)), Math.hypot(...matrices.subarray(k+8,k+11)));
  }
  function writeSlot(band, slot, id) {
    band.ids[slot] = id;
    slots[id] = slot;
    for (let j = 0; j < 16; j++) band.transforms[slot * 16 + j] = matrices[id * 16 + j];
    for (let j = 0; j < 4; j++) band.tints[slot * 4 + j] = colors[id * 4 + j];
    band.dirtyStart = Math.min(band.dirtyStart, slot);
    band.dirtyEnd = Math.max(band.dirtyEnd, slot + 1);
  }
  return (eye, focalPixels, orthographic) => {
    let changed = false;
    for (let i = 0; i < eligible; i++) {
      const k = i * 16, x = matrices[k+12] - eye.x, y = matrices[k+13] - eye.y, z = matrices[k+14] - eye.z;
      const limit = tier[i] ? meshAbove : spriteBelow;
      const projected = 2 * focalPixels * radius[i];
      const next = Number(projected * projected < limit * limit * (orthographic ? 1 : x*x + y*y + z*z));
      if (tier[i] === next) continue;
      const from = bands[tier[i]], to = bands[next];
      const slot = slots[i], tail = --from.size;
      // Keep each draw densely packed and touch only the slots changed by a swap.
      if (slot !== tail) writeSlot(from, slot, from.ids[tail]);
      writeSlot(to, to.size++, i);
      tier[i] = next;
      changed = true;
    }
    if (changed) for (const band of bands) {
      const {mesh, transforms, tints, size, dirtyStart} = band;
      const end = Math.min(size, band.dirtyEnd);
      mesh.thinInstanceCount = size;
      mesh.isVisible = size > 0;
      if (dirtyStart < end) {
        mesh.thinInstancePartialBufferUpdate('matrix', transforms.subarray(dirtyStart * 16, end * 16), dirtyStart * 16);
        mesh.thinInstancePartialBufferUpdate('color', tints.subarray(dirtyStart * 4, end * 4), dirtyStart * 4);
      }
      band.dirtyStart = count;
      band.dirtyEnd = 0;
    }
    return changed;
  };
}
