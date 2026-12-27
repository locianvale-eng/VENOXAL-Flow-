import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import {
  findClientFile,
  readClient,
  readToken,
  saveToken,
  startLogin,
  forgetToken,
} from './auth';

test('reads a Desktop OAuth client and stores a Drive token locally', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-drive-'));
  fs.writeFileSync(path.join(dir, 'client_secret_test.json'), JSON.stringify({
    installed: { client_id: 'drive-client', client_secret: 'drive-secret' },
  }));

  assert.equal(readClient(dir)?.clientId, 'drive-client');
  assert.equal(findClientFile(dir), path.join(dir, 'client_secret_test.json'));

  saveToken({ access_token: 'access', refresh_token: 'refresh', expires_at: 1234 }, dir);
  assert.deepEqual(readToken(dir), { access_token: 'access', refresh_token: 'refresh', expires_at: 1234 });
  assert.equal(forgetToken(dir), true);
  assert.equal(readToken(dir), null);
});

test('refuses a Web OAuth client and creates a Drive PKCE consent URL', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-drive-web-'));
  fs.writeFileSync(path.join(dir, 'client_secret_test.json'), JSON.stringify({
    web: { client_id: 'web-client', client_secret: 'web-secret' },
  }));
  assert.throws(() => readClient(dir), /Desktop app/);

  const login = startLogin({
    clientId: 'desktop-client',
    clientSecret: 'desktop-secret',
    file: path.join(dir, 'client.json'),
  }, 'http://127.0.0.1:3000');
  assert.match(login.url, /accounts\.google\.com\/o\/oauth2/);
  assert.match(login.url, /drive\.file/);
  assert.match(login.url, /code_challenge_method=S256/);
  assert.match(login.url, /redirect_uri=http/);
});
