const PET_BASE_WIDTH = 192;
const PET_BASE_HEIGHT = 208;
const INFO_PANEL_WIDTH = 204;
const INFO_PANEL_HEIGHT = 140;
const INFO_BUBBLE_SIZE = 42;
const INFO_SIDE_GAP = 0;
const INFO_BUBBLE_OVERLAP = 24;
const EXPANDED_EXTRA_WIDTH = INFO_PANEL_WIDTH + INFO_SIDE_GAP;
const EXPANDED_MIN_HEIGHT = 204;
const PET_ACTION_SIDE = 'left';

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function normalizeScale(value) {
  const scale = Number(value);
  return Number.isFinite(scale) ? clamp(scale, 0.5, 2) : 1;
}

function getPetSize(scale) {
  const normalizedScale = normalizeScale(scale);
  return {
    width: Math.round(PET_BASE_WIDTH * normalizedScale),
    height: Math.round(PET_BASE_HEIGHT * normalizedScale)
  };
}

function normalizeWorkArea(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    x: Math.round(Number(source.x) || 0),
    y: Math.round(Number(source.y) || 0),
    width: Math.max(1, Math.round(Number(source.width) || 1)),
    height: Math.max(1, Math.round(Number(source.height) || 1))
  };
}

function clampAnchor(anchor, workArea, petSize) {
  const area = normalizeWorkArea(workArea);
  const source = anchor && typeof anchor === 'object' ? anchor : {};
  const requestedX = Number.isFinite(Number(source.x)) ? Math.round(Number(source.x)) : area.x;
  const requestedY = Number.isFinite(Number(source.y)) ? Math.round(Number(source.y)) : area.y;
  return {
    x: clamp(requestedX, area.x - petSize.width + 40, area.x + area.width - 40),
    y: clamp(requestedY, area.y - petSize.height + 40, area.y + area.height - 10)
  };
}

function chooseSide() {
  return PET_ACTION_SIDE;
}

function computePetSurfaceLayout(options) {
  const config = options && typeof options === 'object' ? options : {};
  const area = normalizeWorkArea(config.workArea);
  const petSize = config.petSize && Number.isFinite(Number(config.petSize.width)) && Number.isFinite(Number(config.petSize.height))
    ? { width: Math.round(Number(config.petSize.width)), height: Math.round(Number(config.petSize.height)) }
    : getPetSize(config.scale);
  const anchor = clampAnchor(config.anchor, area, petSize);
  const mode = config.mode === 'expanded' ? 'expanded' : 'collapsed';

  if (mode === 'collapsed') {
    return Object.freeze({
      mode,
      side: chooseSide(anchor, area, petSize),
      anchor: Object.freeze(anchor),
      window: Object.freeze({ x: anchor.x, y: anchor.y, width: petSize.width, height: petSize.height }),
      pet: Object.freeze({ x: 0, y: 0, width: petSize.width, height: petSize.height }),
      action: null,
      panel: null
    });
  }

  const side = chooseSide(anchor, area, petSize);
  const surfaceWidth = petSize.width + EXPANDED_EXTRA_WIDTH;
  const surfaceHeight = Math.max(petSize.height, EXPANDED_MIN_HEIGHT);
  const desiredWindowY = anchor.y - Math.round((surfaceHeight - petSize.height) / 2);
  const minimumWindowY = anchor.y + petSize.height - surfaceHeight;
  const maximumWindowY = anchor.y;
  const screenAlignedY = clamp(desiredWindowY, area.y, area.y + area.height - surfaceHeight);
  const windowY = clamp(screenAlignedY, minimumWindowY, maximumWindowY);
  const windowX = side === 'right' ? anchor.x : anchor.x - EXPANDED_EXTRA_WIDTH;
  const petX = side === 'right' ? 0 : EXPANDED_EXTRA_WIDTH;
  const petY = anchor.y - windowY;
  const groupHeight = INFO_BUBBLE_SIZE + 8 + INFO_PANEL_HEIGHT;
  const groupY = clamp(
    Math.round(petY + ((petSize.height - groupHeight) / 2)),
    6,
    Math.max(6, surfaceHeight - groupHeight - 6)
  );
  const panelX = side === 'right' ? petSize.width + INFO_SIDE_GAP : 0;
  const actionX = side === 'right'
    ? petSize.width - INFO_BUBBLE_OVERLAP
    : EXPANDED_EXTRA_WIDTH - INFO_BUBBLE_SIZE + INFO_BUBBLE_OVERLAP;

  return Object.freeze({
    mode,
    side,
    anchor: Object.freeze(anchor),
    window: Object.freeze({ x: windowX, y: windowY, width: surfaceWidth, height: surfaceHeight }),
    pet: Object.freeze({ x: petX, y: petY, width: petSize.width, height: petSize.height }),
    action: Object.freeze({ x: actionX, y: groupY, size: INFO_BUBBLE_SIZE }),
    panel: Object.freeze({
      x: panelX,
      y: groupY + INFO_BUBBLE_SIZE + 8,
      width: INFO_PANEL_WIDTH,
      height: INFO_PANEL_HEIGHT
    })
  });
}

module.exports = {
  PET_BASE_WIDTH,
  PET_BASE_HEIGHT,
  INFO_PANEL_WIDTH,
  INFO_PANEL_HEIGHT,
  EXPANDED_EXTRA_WIDTH,
  PET_ACTION_SIDE,
  normalizeScale,
  getPetSize,
  clampAnchor,
  chooseSide,
  computePetSurfaceLayout
};
