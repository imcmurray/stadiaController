import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chooseMediaPlayer } from './systemActions.ts';

describe('chooseMediaPlayer', () => {
  it('should prefer a playing player, then a paused one, then any', () => {
    assert.equal(chooseMediaPlayer([
      { name: 'org.mpris.MediaPlayer2.vlc', status: 'Paused' },
      { name: 'org.mpris.MediaPlayer2.spotify', status: 'Playing' },
    ]), 'org.mpris.MediaPlayer2.spotify');
    assert.equal(chooseMediaPlayer([
      { name: 'org.mpris.MediaPlayer2.a', status: 'Stopped' },
      { name: 'org.mpris.MediaPlayer2.b', status: 'Paused' },
    ]), 'org.mpris.MediaPlayer2.b');
    assert.equal(chooseMediaPlayer([{ name: 'org.mpris.MediaPlayer2.a', status: 'Stopped' }]), 'org.mpris.MediaPlayer2.a');
  });

  it('should explain when no media player is running', () => {
    assert.throws(() => chooseMediaPlayer([]), /No media player is running/);
  });
});
