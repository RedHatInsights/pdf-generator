import { useIntl } from 'react-intl';
import messages from '../../locales/Messages';

// 24-hour clock in every locale, to read correctly next to "UTC".
const TIMESTAMP_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
};

const HeaderDate = () => {
  const intl = useIntl();
  return (
    <div
      style={{
        marginLeft: 'auto',
      }}
    >
      <p>
        {intl.formatMessage(messages.preparedAt, {
          timestamp: intl.formatDate(Date.now(), TIMESTAMP_FORMAT),
        })}
      </p>
    </div>
  );
};

export default HeaderDate;
