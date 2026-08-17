const PET_BASE_WIDTH = 192;
const PET_BASE_HEIGHT = 208;
const PANEL_WIDTH = 244;
const INFO_PANEL_HEIGHT = 174;
const CHEST_PANEL_HEIGHT = 332;
const INFO_BUBBLE_SIZE = 42;
const PANEL_ACTION_GAP = 8;
const BUBBLE_PET_GAP = 14;
const ACTION_ARC_ANGLE = 145;
const TALK_BUBBLE_WIDTH = 220;
const TALK_BUBBLE_HEIGHT = 56;
const TALK_BUBBLE_LEFT = 32;
const EXPANDED_EXTRA_WIDTH = PANEL_WIDTH + PANEL_ACTION_GAP + INFO_BUBBLE_SIZE + BUBBLE_PET_GAP;
const EXPANDED_MIN_HEIGHT = CHEST_PANEL_HEIGHT + 12;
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
      actions: null,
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
  const panelX = side === 'right' ? petSize.width + PANEL_ACTION_GAP + INFO_BUBBLE_SIZE + BUBBLE_PET_GAP : 0;
  const bubbleRadiusX = (petSize.width / 2) + (INFO_BUBBLE_SIZE / 2) + BUBBLE_PET_GAP;
  const angleRadians = (ACTION_ARC_ANGLE * Math.PI) / 180;
  const bubbleRadius = bubbleRadiusX / Math.abs(Math.cos(angleRadians));
  const petCenterX = petX + (petSize.width / 2);
  const petCenterY = petY + (petSize.height / 2);
  function actionAt(angle) {
    const radians = (angle * Math.PI) / 180;
    return Object.freeze({
      x: Math.round(petCenterX + (Math.cos(radians) * bubbleRadius) - (INFO_BUBBLE_SIZE / 2)),
      y: Math.round(petCenterY + (Math.sin(radians) * bubbleRadius) - (INFO_BUBBLE_SIZE / 2)),
      size: INFO_BUBBLE_SIZE,
      angle,
      radius: Math.round(bubbleRadius)
    });
  }
  const actions = Object.freeze({
    info: actionAt(-ACTION_ARC_ANGLE),
    chest: actionAt(ACTION_ARC_ANGLE)
  });
  const infoPanelY = clamp(
    Math.round(petCenterY - (INFO_PANEL_HEIGHT / 2)),
    6,
    Math.max(6, surfaceHeight - INFO_PANEL_HEIGHT - 6)
  );
  const chestPanelY = clamp(
    Math.round(petY + (petSize.height / 2) - (CHEST_PANEL_HEIGHT / 2)),
    6,
    Math.max(6, surfaceHeight - CHEST_PANEL_HEIGHT - 6)
  );
  const infoPanel = Object.freeze({
    x: panelX,
    y: infoPanelY,
    width: PANEL_WIDTH,
    height: INFO_PANEL_HEIGHT
  });

  return Object.freeze({
    mode,
    side,
    anchor: Object.freeze(anchor),
    window: Object.freeze({ x: windowX, y: windowY, width: surfaceWidth, height: surfaceHeight }),
    pet: Object.freeze({ x: petX, y: petY, width: petSize.width, height: petSize.height }),
    action: actions.info,
    actions,
    talk: Object.freeze({
      x: TALK_BUBBLE_LEFT,
      y: clamp(Math.round(petCenterY - (TALK_BUBBLE_HEIGHT / 2)), 6, surfaceHeight - TALK_BUBBLE_HEIGHT - 6),
      width: TALK_BUBBLE_WIDTH,
      height: TALK_BUBBLE_HEIGHT,
      placement: 'left'
    }),
    panel: infoPanel,
    infoPanel,
    chestPanel: Object.freeze({
      x: panelX,
      y: chestPanelY,
      width: PANEL_WIDTH,
      height: CHEST_PANEL_HEIGHT
    })
  });
}

module.exports = {
  PET_BASE_WIDTH,
  PET_BASE_HEIGHT,
  PANEL_WIDTH,
  INFO_PANEL_HEIGHT,
  CHEST_PANEL_HEIGHT,
  BUBBLE_PET_GAP,
  ACTION_ARC_ANGLE,
  TALK_BUBBLE_WIDTH,
  TALK_BUBBLE_HEIGHT,
  EXPANDED_EXTRA_WIDTH,
  PET_ACTION_SIDE,
  normalizeScale,
  getPetSize,
  clampAnchor,
  chooseSide,
  computePetSurfaceLayout
};
