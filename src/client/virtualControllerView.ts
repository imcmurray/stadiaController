// 🖱️ Makes the live diagram an on-screen controller: press buttons with the mouse or touch,
// Shift-click to latch a button (so a mouse can hold combos), and drag the sticks.
import type { ClientMessage } from '../shared/clientMessages.ts';
import { isStadiaButton, type StadiaButton } from '../shared/stadiaLayout.ts';
import { element } from './dom.ts';

type Stick = 'left' | 'right';

const diagram = element<SVGSVGElement>('#diagram');
const enabledToggle = element<HTMLInputElement>('#virtual-enabled');
const releaseAllButton = element<HTMLButtonElement>('#virtual-release');

const momentary = new Map<number, StadiaButton>();
const latched = new Set<StadiaButton>();
const sticks: Record<Stick, { x: number; y: number }> = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
const draggingSticks = new Map<number, { stick: Stick; startX: number; startY: number; moved: boolean }>();
const DRAG_THRESHOLD = 4;

let send: (message: ClientMessage) => void = () => {
  throw new Error('On-screen controller used before initializeVirtualController');
};
let lastSent = '';
let sendScheduled = false;

function heldButtons(): StadiaButton[] {
  return [...new Set([...latched, ...momentary.values()])];
}

function scheduleSend(): void {
  if (sendScheduled) return;
  sendScheduled = true;
  requestAnimationFrame(() => {
    sendScheduled = false;
    const message: ClientMessage = { type: 'virtualInput', buttons: heldButtons(), sticks: structuredClone(sticks) };
    const serialized = JSON.stringify(message);
    if (serialized !== lastSent) {
      lastSent = serialized;
      send(message);
    }
  });
}

function renderLatched(): void {
  for (const node of diagram.querySelectorAll<SVGElement>('[data-button]')) {
    const button = node.dataset['button'] ?? '';
    node.classList.toggle('latched', isStadiaButton(button) && latched.has(button));
  }
  releaseAllButton.disabled = latched.size === 0;
}

function toggleLatch(button: StadiaButton): void {
  if (latched.has(button)) latched.delete(button);
  else latched.add(button);
  renderLatched();
  scheduleSend();
}

function svgPoint(event: PointerEvent): DOMPoint {
  const matrix = diagram.getScreenCTM();
  if (matrix === null) {
    throw new Error('Diagram is not rendered');
  }
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

function moveStick(stick: Stick, event: PointerEvent): void {
  const well = element<SVGCircleElement>(`[data-stick="${stick}"] .stick-well`, diagram);
  const point = svgPoint(event);
  const radius = Number(well.getAttribute('r'));
  let x = (point.x - Number(well.getAttribute('cx'))) / radius;
  let y = (point.y - Number(well.getAttribute('cy'))) / radius;
  const length = Math.hypot(x, y);
  if (length > 1) {
    x /= length;
    y /= length;
  }
  sticks[stick] = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
  scheduleSend();
}

function onPointerDown(event: PointerEvent): void {
  if (!enabledToggle.checked) return;
  const target = (event.target as Element).closest<SVGElement>('[data-button]');
  const button = target?.dataset['button'];
  if (target === null || button === undefined || !isStadiaButton(button)) return;
  event.preventDefault();
  if (event.shiftKey) {
    toggleLatch(button);
    return;
  }
  target.setPointerCapture(event.pointerId);
  const knob = target.dataset['knob'];
  if (knob === 'left' || knob === 'right') {
    draggingSticks.set(event.pointerId, { stick: knob, startX: event.clientX, startY: event.clientY, moved: false });
    return;
  }
  momentary.set(event.pointerId, button);
  scheduleSend();
}

function onPointerMove(event: PointerEvent): void {
  const drag = draggingSticks.get(event.pointerId);
  if (drag === undefined) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return;
  drag.moved = true;
  moveStick(drag.stick, event);
}

// 🔘 A knob that was tapped rather than dragged clicks the stick (L3 / R3) briefly.
function onPointerEnd(event: PointerEvent): void {
  const drag = draggingSticks.get(event.pointerId);
  if (drag !== undefined) {
    draggingSticks.delete(event.pointerId);
    if (drag.moved) {
      sticks[drag.stick] = { x: 0, y: 0 };
      scheduleSend();
    } else {
      const button: StadiaButton = drag.stick === 'left' ? 'l3' : 'r3';
      momentary.set(event.pointerId, button);
      scheduleSend();
      setTimeout(() => {
        momentary.delete(event.pointerId);
        scheduleSend();
      }, 120);
    }
    return;
  }
  if (momentary.delete(event.pointerId)) {
    scheduleSend();
  }
}

export function releaseAll(): void {
  momentary.clear();
  latched.clear();
  draggingSticks.clear();
  sticks.left = { x: 0, y: 0 };
  sticks.right = { x: 0, y: 0 };
  renderLatched();
  scheduleSend();
}

export function resendVirtualInputAfterReconnect(): void {
  lastSent = '';
  if (heldButtons().length > 0) scheduleSend();
}

export function initializeVirtualController(sender: (message: ClientMessage) => void): void {
  send = sender;
  diagram.addEventListener('pointerdown', onPointerDown);
  diagram.addEventListener('pointermove', onPointerMove);
  diagram.addEventListener('pointerup', onPointerEnd);
  diagram.addEventListener('pointercancel', onPointerEnd);
  releaseAllButton.addEventListener('click', releaseAll);
  enabledToggle.addEventListener('change', () => {
    diagram.classList.toggle('interactive', enabledToggle.checked);
    if (!enabledToggle.checked) releaseAll();
  });
  diagram.classList.toggle('interactive', enabledToggle.checked);
  renderLatched();
}
