import { getMessageCatalog } from './messageCatalogs';

// Mocked so Phrase deliveries do not change what these tests see.
jest.mock('./zh-cn.json', () => ({ preparedAt: '编制时间：{timestamp} UTC' }), {
  virtual: true,
});
jest.mock(
  './ko.json',
  () => {
    throw new Error("Cannot find module './ko.json'");
  },
  { virtual: true },
);

describe('getMessageCatalog', () => {
  it('loads a delivered catalog by its lower-case file name', async () => {
    await expect(getMessageCatalog('zh-CN')).resolves.toEqual({
      preparedAt: '编制时间：{timestamp} UTC',
    });
  });

  it('has no messages for a locale without a catalog', async () => {
    await expect(getMessageCatalog('ko')).resolves.toEqual({});
  });
});
