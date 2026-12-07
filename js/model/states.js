// Wahoo workout states and what each means here.
const STATES = {
  loading: { label: 'Loading' },
  none: { label: 'Not started' },
  in_progress: { label: 'Live', badge: 'live', underway: true },
  paused: { label: 'Paused', badge: 'paused', underway: true },
  completed: { label: 'Ended', badge: 'ended', over: true },
  expired: { label: 'Expired', badge: 'expired', over: true },
};

export const describeState = (state) => STATES[state] || { label: state };
