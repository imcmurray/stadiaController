import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { injectToken, upgradeRejection } from './security.ts';

const expected = { port: 5177, token: 'secret-token', allowedHosts: ['127.0.0.1', 'localhost'] };

describe('upgradeRejection', () => {
  it('should accept a same-origin upgrade carrying the token', () => {
    assert.equal(upgradeRejection({ host: '127.0.0.1:5177', origin: 'http://127.0.0.1:5177', url: '/ws?token=secret-token' }, expected), null);
    assert.equal(upgradeRejection({ host: 'localhost:5177', origin: 'http://localhost:5177', url: '/ws?token=secret-token' }, expected), null);
  });

  it('should reject a page from another origin (cross-site WebSocket hijacking)', () => {
    assert.equal(
      upgradeRejection({ host: '127.0.0.1:5177', origin: 'https://evil.example', url: '/ws?token=secret-token' }, expected),
      'Origin "https://evil.example" does not match http://127.0.0.1:5177',
    );
  });

  it('should reject an unexpected Host header (DNS rebinding)', () => {
    assert.equal(
      upgradeRejection({ host: 'evil.example:5177', origin: 'http://evil.example:5177', url: '/ws?token=secret-token' }, expected),
      'Host "evil.example:5177" is not allowed',
    );
  });

  it('should reject a missing or wrong token', () => {
    assert.equal(upgradeRejection({ host: '127.0.0.1:5177', origin: 'http://127.0.0.1:5177', url: '/ws' }, expected), 'Missing or invalid token');
    assert.equal(upgradeRejection({ host: '127.0.0.1:5177', origin: 'http://127.0.0.1:5177', url: '/ws?token=nope' }, expected), 'Missing or invalid token');
  });

  it('should reject a request without an Origin header', () => {
    assert.equal(upgradeRejection({ host: '127.0.0.1:5177', origin: undefined, url: '/ws?token=secret-token' }, expected), 'Missing Origin header');
  });
});

describe('injectToken', () => {
  it('should fill the token meta tag', () => {
    assert.equal(
      injectToken('<meta name="stadia-token" content="">', 'abc'),
      '<meta name="stadia-token" content="abc">',
    );
  });

  it('should throw when the page has no token placeholder', () => {
    assert.throws(() => injectToken('<html></html>', 'abc'), /token placeholder/);
  });
});
