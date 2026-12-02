const getHeaderDate = () => {
  const date = new Date();
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return `${day} ${date.toLocaleString('en-us', {
    month: 'short',
    timeZone: 'UTC',
  })} ${year} ${date.toLocaleString('en-us', {
    hour: '2-digit',
    hour12: false,
    minute: 'numeric',
    timeZone: 'UTC',
  })} UTC`;
};

export default getHeaderDate;
