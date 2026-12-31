const KEY = 'bv_state_v1';

const defaultState = {
  completed: [],
  currentIndex: 0,
  finalUnlocked: false,
  muted: false,
  quality: 'auto',
};

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaultState };
    return { ...defaultState, ...JSON.parse(raw) };
  } catch {
    return { ...defaultState };
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}

export function markCompleted(state, stationId) {
  if (!state.completed.includes(stationId)) {
    state.completed.push(stationId);
    saveState(state);
  }
}

export function resetState() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  return { ...defaultState };
}
