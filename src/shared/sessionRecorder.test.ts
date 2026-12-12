import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { HidReportView, InputFrame } from './protocol.ts';
import { SessionRecorder } from './sessionRecorder.ts';

function frame(timestampMicroseconds: number, eventCount: number): InputFrame {
  return {
    timestampMicroseconds,
    virtual: false,
    events: Array.from({ length: eventCount }, () => ({ type: 'EV_KEY', code: 'BTN_SOUTH', value: 1, label: 'A' })),
    pressed: [], gesture: [], lastCombo: null, axes: [],
  };
}

function report(receivedAtMilliseconds: number): HidReportView {
  return { receivedAtMilliseconds, reportId: 3, bytesHex: '03 08', values: [], decodeError: null };
}

describe('SessionRecorder', () => {
  it('should keep frames that carry events and every HID report', () => {
    const recorder = new SessionRecorder({ frames: 10, reports: 10 }, 500);

    recorder.addFrame(frame(1_000_000, 1));
    recorder.addFrame(frame(1_000_100, 0));
    recorder.addReport(report(1000));

    const session = recorder.export(2000, { controller: null, bluetooth: null, batteryHistory: [], buttonStats: [] });
    assert.equal(session.format, 'stadia-controller-session');
    assert.equal(session.version, 1);
    assert.equal(session.startedAtMilliseconds, 500);
    assert.equal(session.exportedAtMilliseconds, 2000);
    assert.equal(session.frames.length, 1);
    assert.equal(session.hidReports.length, 1);
    assert.deepEqual([session.droppedFrames, session.droppedReports], [0, 0]);
  });

  it('should drop the oldest entries past its limits and count them', () => {
    const recorder = new SessionRecorder({ frames: 2, reports: 1 }, 0);

    for (const time of [1, 2, 3]) {
      recorder.addFrame(frame(time, 1));
      recorder.addReport(report(time));
    }

    const session = recorder.export(10, { controller: null, bluetooth: null, batteryHistory: [], buttonStats: [] });
    assert.deepEqual(session.frames.map((entry) => entry.timestampMicroseconds), [2, 3]);
    assert.deepEqual(session.hidReports.map((entry) => entry.receivedAtMilliseconds), [3]);
    assert.deepEqual([session.droppedFrames, session.droppedReports], [1, 2]);
  });

  it('should start a fresh session on reset', () => {
    const recorder = new SessionRecorder({ frames: 2, reports: 2 }, 0);
    recorder.addFrame(frame(1, 1));

    recorder.reset(99);

    const session = recorder.export(100, { controller: null, bluetooth: null, batteryHistory: [], buttonStats: [] });
    assert.equal(session.startedAtMilliseconds, 99);
    assert.deepEqual(session.frames, []);
  });
});
