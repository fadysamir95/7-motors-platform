import { deleteFile, fileExists, putFile, readRemoteFile, remoteStorageEnabled } from './file-store';

describe('file store (remote mode)', () => {
  const realFetch = global.fetch;
  const env = { ...process.env };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co/';
    process.env.SUPABASE_SERVICE_KEY = 'service-key-for-tests';
    process.env.SUPABASE_BUCKET = 'media';
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...env };
  });

  it('is on only when both the URL and the key are set', () => {
    expect(remoteStorageEnabled()).toBe(true);
    delete process.env.SUPABASE_SERVICE_KEY;
    expect(remoteStorageEnabled()).toBe(false);
  });

  it('uploads to the bucket path with the key in the headers and no upsert', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await putFile('parts', 'a.png', Buffer.from('x'), 'image/png');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://proj.supabase.co/storage/v1/object/media/parts/a.png');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer service-key-for-tests');
    expect(init.headers['Content-Type']).toBe('image/png');
    expect(init.headers['x-upsert']).toBe('false');
  });

  it('fails the upload when the store refuses, so no address is saved without a file', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    await expect(putFile('parts', 'a.png', Buffer.from('x'), 'image/png')).rejects.toThrow('403');
  });

  it('reads a file, and answers null when it is missing', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
    expect((await readRemoteFile('vehicles', 'a.jpg'))?.length).toBe(3);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    expect(await readRemoteFile('vehicles', 'a.jpg')).toBeNull();
  });

  it('checks existence with HEAD and never throws on a network error', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true });
    expect(await fileExists('vehicles', 'a.jpg')).toBe(true);
    expect(fetchMock.mock.calls[0][1].method).toBe('HEAD');
    fetchMock.mockRejectedValueOnce(new Error('network'));
    expect(await fileExists('vehicles', 'a.jpg')).toBe(false);
  });

  it('delete ignores a missing file and an unreachable store', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'));
    await expect(deleteFile('parts', 'a.png')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });
});
