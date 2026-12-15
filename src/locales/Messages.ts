import { defineMessages } from 'react-intl';

export default defineMessages({
  preparedAt: {
    id: 'preparedAt',
    description:
      'Header of every PDF page. {timestamp} is the date and time the document was generated, in UTC.',
    defaultMessage: 'Prepared: {timestamp} UTC',
  },
});
