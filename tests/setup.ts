import '@testing-library/jest-dom';

// Provider clients are mocked in email tests, but the application now validates
// that the selected transport has credentials before attempting a send.
process.env.EMAIL_TRANSPORT = 'mailhub';
process.env.MAILHUB_API_KEY ||= 'mh_test';
