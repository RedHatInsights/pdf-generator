import {
  LOAD_MESSAGES_TIMEOUT,
  LoadMessages,
  loadTemplateMessages,
} from './templateMessages';

describe('loadTemplateMessages', () => {
  const messages = { title: 'Rapport' };
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it.each<[string, LoadMessages]>([
    ['a promise', () => Promise.resolve(messages)],
    ['an object', () => messages],
  ])('returns messages the template supplies as %s', async (_case, load) => {
    const loadMessages = jest.fn(load);

    await expect(loadTemplateMessages(loadMessages, 'fr')).resolves.toBe(
      messages,
    );
    expect(loadMessages).toHaveBeenCalledWith('fr');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('does not ask for English messages', async () => {
    const loadMessages = jest.fn(() => messages);

    await expect(
      loadTemplateMessages(loadMessages, 'en'),
    ).resolves.toBeUndefined();
    expect(loadMessages).not.toHaveBeenCalled();
  });

  it('has no messages for a template without loadMessages', async () => {
    await expect(
      loadTemplateMessages(undefined, 'fr'),
    ).resolves.toBeUndefined();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ['rejects', () => Promise.reject(new Error('404'))],
    [
      'throws',
      () => {
        throw new Error('boom');
      },
    ],
    ['resolves to nothing', () => Promise.resolve(undefined)],
    ['resolves to a list', () => Promise.resolve(['Rapport'])],
    ['resolves to text', () => Promise.resolve('Rapport')],
    ['is not a function', messages],
  ])(
    'renders the defaults when loadMessages %s',
    async (_case, loadMessages) => {
      await expect(
        loadTemplateMessages(loadMessages as LoadMessages, 'fr'),
      ).resolves.toBeUndefined();
      expect(consoleError).toHaveBeenCalledTimes(1);
    },
  );

  it('stops waiting for messages that never arrive', async () => {
    jest.useFakeTimers();
    try {
      const result = loadTemplateMessages(() => new Promise(() => {}), 'fr');
      await jest.advanceTimersByTimeAsync(LOAD_MESSAGES_TIMEOUT);

      await expect(result).resolves.toBeUndefined();
      expect(consoleError).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
