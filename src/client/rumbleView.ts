// 📳 Rumble test controls: motor strengths, a timed rumble, a pulse pattern and an emergency stop.
import type { ClientMessage } from '../shared/clientMessages.ts';
import type { RumbleState } from '../shared/protocol.ts';
import { element } from './dom.ts';

const PULSE_COUNT = 3;
const PULSE_ON_MILLISECONDS = 180;
const PULSE_OFF_MILLISECONDS = 140;

const strongInput = element<HTMLInputElement>('#rumble-strong');
const weakInput = element<HTMLInputElement>('#rumble-weak');
const strongValue = element<HTMLOutputElement>('#rumble-strong-value');
const weakValue = element<HTMLOutputElement>('#rumble-weak-value');
const durationSelect = element<HTMLSelectElement>('#rumble-duration');
const startButton = element<HTMLButtonElement>('#rumble-start');
const pulseButton = element<HTMLButtonElement>('#rumble-pulse');
const stopButton = element<HTMLButtonElement>('#rumble-stop');
const status = element<HTMLParagraphElement>('#rumble-status');
const card = element<HTMLElement>('.rumble-card');

let pulseTimers: ReturnType<typeof setTimeout>[] = [];

function cancelPulse(): void {
  pulseTimers.forEach(clearTimeout);
  pulseTimers = [];
}

function magnitudes(): { strong: number; weak: number } {
  return { strong: Number(strongInput.value) / 100, weak: Number(weakInput.value) / 100 };
}

export function initializeRumble(send: (message: ClientMessage) => void): void {
  const showValues = () => {
    strongValue.value = `${strongInput.value}%`;
    weakValue.value = `${weakInput.value}%`;
  };
  strongInput.addEventListener('input', showValues);
  weakInput.addEventListener('input', showValues);
  showValues();

  startButton.addEventListener('click', () => {
    cancelPulse();
    send({ type: 'rumble', ...magnitudes(), durationMilliseconds: Number(durationSelect.value) });
  });
  pulseButton.addEventListener('click', () => {
    cancelPulse();
    for (let pulse = 0; pulse < PULSE_COUNT; pulse += 1) {
      pulseTimers.push(setTimeout(() => {
        send({ type: 'rumble', ...magnitudes(), durationMilliseconds: PULSE_ON_MILLISECONDS });
      }, pulse * (PULSE_ON_MILLISECONDS + PULSE_OFF_MILLISECONDS)));
    }
  });
  stopButton.addEventListener('click', () => {
    cancelPulse();
    send({ type: 'stopRumble' });
  });
}

export function renderRumble(state: RumbleState): void {
  card.dataset['active'] = String(state.active);
  for (const control of [strongInput, weakInput, durationSelect, startButton, pulseButton, stopButton]) {
    control.disabled = !state.available;
  }
  if (!state.available) {
    status.textContent = `Unavailable: ${state.reason ?? 'unknown reason'}`;
    return;
  }
  status.textContent = state.active
    ? `📳 Running · strong ${Math.round(state.strong * 100)}% · weak ${Math.round(state.weak * 100)}%`
    : 'Motors idle';
}
