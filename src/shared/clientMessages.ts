// 📨 Messages the browser sends to the server, validated at the WebSocket boundary.

export const MAXIMUM_RUMBLE_MILLISECONDS = 10_000;

export type ClientMessage =
  | { type: 'rumble'; strong: number; weak: number; durationMilliseconds: number }
  | { type: 'stopRumble' }
  | { type: 'refreshGatt' };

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
    default:
      throw new Error(`Unknown client message type ${JSON.stringify(message['type'])}`);
  }
}
