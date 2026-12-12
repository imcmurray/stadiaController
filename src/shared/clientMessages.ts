// 📨 Messages the browser sends to the server, validated at the WebSocket boundary.

import { MAXIMUM_RUMBLE_MILLISECONDS } from './limits.ts';
import { isStadiaButton, type StadiaButton } from './stadiaLayout.ts';

export { MAXIMUM_RUMBLE_MILLISECONDS };

export type ClientMessage =
  | { type: 'rumble'; strong: number; weak: number; durationMilliseconds: number }
  | { type: 'stopRumble' }
  | { type: 'refreshGatt' }
  | { type: 'saveActionConfig'; config: Record<string, unknown> }
  | { type: 'runRule'; ruleId: string }
  | { type: 'virtualInput'; buttons: StadiaButton[]; sticks: { left: { x: number; y: number }; right: { x: number; y: number } } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function magnitude(message: Record<string, unknown>, key: string): number {
  const value = message[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${key} must be a number between 0 and 1, received ${JSON.stringify(value)}`);
  }
  return value;
}

export function parseClientMessage(text: string): ClientMessage {
  const message: unknown = JSON.parse(text);
  if (!isRecord(message)) {
    throw new Error('Client message must be a JSON object');
  }
  switch (message['type']) {
    case 'rumble': {
      const duration = message['durationMilliseconds'];
      if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > MAXIMUM_RUMBLE_MILLISECONDS) {
        throw new Error(`durationMilliseconds must be an integer between 1 and ${MAXIMUM_RUMBLE_MILLISECONDS}, received ${JSON.stringify(duration)}`);
      }
      return { type: 'rumble', strong: magnitude(message, 'strong'), weak: magnitude(message, 'weak'), durationMilliseconds: duration };
    }
    case 'stopRumble':
      return { type: 'stopRumble' };
    case 'refreshGatt':
      return { type: 'refreshGatt' };
    case 'saveActionConfig': {
      const config = message['config'];
      if (!isRecord(config)) {
        throw new Error('config must be an object');
      }
      return { type: 'saveActionConfig', config };
    }
    case 'virtualInput': {
      const buttons = message['buttons'];
      if (!Array.isArray(buttons)) {
        throw new Error('buttons must be an array');
      }
      buttons.forEach((button: unknown, index) => {
        if (typeof button !== 'string' || !isStadiaButton(button)) {
          throw new Error(`buttons[${index}] ${JSON.stringify(button)} is not a Stadia button`);
        }
      });
      const sticks = message['sticks'];
      if (!isRecord(sticks)) {
        throw new Error('sticks must be an object');
      }
      const position = (stick: 'left' | 'right') => {
        const value = sticks[stick];
        if (!isRecord(value)) {
          throw new Error(`sticks.${stick} must be an object`);
        }
        const coordinate = (axis: 'x' | 'y') => {
          const number = value[axis];
          if (typeof number !== 'number' || !Number.isFinite(number) || number < -1 || number > 1) {
            throw new Error(`sticks.${stick}.${axis} must be a number between -1 and 1`);
          }
          return number;
        };
        return { x: coordinate('x'), y: coordinate('y') };
      };
      return { type: 'virtualInput', buttons: [...new Set(buttons as StadiaButton[])], sticks: { left: position('left'), right: position('right') } };
    }
    case 'runRule': {
      const ruleId = message['ruleId'];
      if (typeof ruleId !== 'string' || ruleId === '') {
        throw new Error('ruleId must be a non-empty string');
      }
      return { type: 'runRule', ruleId };
    }
    default:
      throw new Error(`Unknown client message type ${JSON.stringify(message['type'])}`);
  }
}
