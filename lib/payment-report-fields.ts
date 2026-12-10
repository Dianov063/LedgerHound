/** Client-safe payment intake contract; no server/runtime dependencies. */
export type PaymentRail =
  | 'zelle'
  | 'cashapp'
  | 'venmo'
  | 'paypal'
  | 'apple_cash'
  | 'chime'
  | 'wise'
  | 'revolut'
  | 'iban'
  | 'bank_account'
  | 'phone'
  | 'email'
  | 'social_handle'
  | 'marketplace_profile'
  | 'other';

export type NonCryptoScamCategory =
  | 'non_delivery_goods'
  | 'fake_service'
  | 'deposit_advance_fee'
  | 'rental_scam'
  | 'ticket_scam'
  | 'marketplace_scam'
  | 'employment_scam'
  | 'other';

export type EvidenceType =
  | 'payment_receipt'
  | 'chat_screenshot'
  | 'invoice'
  | 'delivery_promise'
  | 'marketplace_listing'
  | 'other';

export const SALE_CHANNELS = [
  'facebook_marketplace',
  'instagram',
  'tiktok',
  'craigslist',
  'offerup',
  'nextdoor',
  'telegram',
  'discord',
  'direct_website',
  'text_message',
  'other',
] as const;

export type SaleChannel = typeof SALE_CHANNELS[number];

export const REPORT_DESTINATIONS = [
  'payment_provider',
  'bank_or_card_issuer',
  'marketplace',
  'ftc',
  'state_attorney_general',
  'ic3',
] as const;

export type ReportDestination = typeof REPORT_DESTINATIONS[number];



export type ScamCategory = NonCryptoScamCategory;


export const VALID_RAILS: PaymentRail[] = [
  'zelle',
  'cashapp',
  'venmo',
  'paypal',
  'apple_cash',
  'chime',
  'wise',
  'revolut',
  'iban',
  'bank_account',
  'phone',
  'email',
  'social_handle',
  'marketplace_profile',
  'other',
];

export const VALID_CATEGORIES: NonCryptoScamCategory[] = [
  'non_delivery_goods',
  'fake_service',
  'deposit_advance_fee',
  'rental_scam',
  'ticket_scam',
  'marketplace_scam',
  'employment_scam',
  'other',
];

export const VALID_EVIDENCE: EvidenceType[] = [
  'payment_receipt',
  'chat_screenshot',
  'invoice',
  'delivery_promise',
  'marketplace_listing',
  'other',
];

export const PAYMENT_RAIL_OPTIONS: { value: PaymentRail; label: string }[] = [
  { value: 'zelle', label: 'Zelle' },
  { value: 'cashapp', label: 'Cash App' },
  { value: 'venmo', label: 'Venmo' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'apple_cash', label: 'Apple Cash' },
  { value: 'chime', label: 'Chime' },
  { value: 'wise', label: 'Wise' },
  { value: 'revolut', label: 'Revolut' },
  { value: 'iban', label: 'IBAN' },
  { value: 'bank_account', label: 'Bank account' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'social_handle', label: 'Social handle' },
  { value: 'marketplace_profile', label: 'Marketplace profile' },
  { value: 'other', label: 'Other' },
];

export const CATEGORY_OPTIONS: { value: ScamCategory; label: string }[] = [
  { value: 'non_delivery_goods', label: 'Goods not delivered' },
  { value: 'fake_service', label: 'Fake service' },
  { value: 'deposit_advance_fee', label: 'Deposit / advance fee' },
  { value: 'rental_scam', label: 'Rental scam' },
  { value: 'ticket_scam', label: 'Ticket scam' },
  { value: 'marketplace_scam', label: 'Marketplace scam' },
  { value: 'employment_scam', label: 'Employment scam' },
  { value: 'other', label: 'Other' },
];

export const SALE_CHANNEL_OPTIONS: { value: SaleChannel; label: string }[] = [
  { value: 'facebook_marketplace', label: 'Facebook Marketplace' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'craigslist', label: 'Craigslist' },
  { value: 'offerup', label: 'OfferUp' },
  { value: 'nextdoor', label: 'Nextdoor' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'discord', label: 'Discord' },
  { value: 'direct_website', label: 'Website' },
  { value: 'text_message', label: 'Text message' },
  { value: 'other', label: 'Other' },
];

export const REPORT_DESTINATION_OPTIONS: { value: ReportDestination; label: string }[] = [
  { value: 'payment_provider', label: 'Payment app' },
  { value: 'bank_or_card_issuer', label: 'Bank or card issuer' },
  { value: 'marketplace', label: 'Marketplace' },
  { value: 'ftc', label: 'FTC' },
  { value: 'state_attorney_general', label: 'State attorney general' },
  { value: 'ic3', label: 'IC3' },
];

export const ISO_COUNTRY_CODES = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS',
  'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN',
  'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE',
  'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM',
  'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM',
  'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC',
  'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK',
  'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG',
  'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS',
  'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO',
  'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
] as const;

export const PROVIDER_RECOVERY: Partial<Record<PaymentRail, { instruction: string; href: string; linkLabel: string }>> = {
  zelle: {
    instruction: 'Contact the bank or credit union that provides your Zelle service immediately.',
    href: 'https://www.zellepay.com/safety-education/zeller-safety-101',
    linkLabel: 'Zelle safety guidance',
  },
  cashapp: {
    instruction: 'Open the payment, choose Report an Issue, then I was scammed.',
    href: 'https://cash.app/outsmart-scams',
    linkLabel: 'Cash App scam reporting',
  },
  venmo: {
    instruction: 'Open Venmo support from the app and report the payment and recipient profile.',
    href: 'https://help.venmo.com/cs/contact-us',
    linkLabel: 'Contact Venmo',
  },
  paypal: {
    instruction: 'Open a dispute in the PayPal Resolution Center if the transaction is eligible.',
    href: 'https://www.paypal.com/disputes/',
    linkLabel: 'PayPal Resolution Center',
  },
  apple_cash: {
    instruction: 'Review the transaction and contact an Apple Cash Specialist at Green Dot Bank.',
    href: 'https://support.apple.com/en-us/117946',
    linkLabel: 'Apple Cash transaction help',
  },
  chime: {
    instruction: 'Contact Chime support and report the Pay Anyone transfer.',
    href: 'https://help.chime.com/can-i-file-a-dispute-for-a-pay-anyone-transfer-b7e0ebd3',
    linkLabel: 'Chime Pay Anyone help',
  },
};

export const REPORT_LIMITS = { identifierMin: 3, identifierMax: 320, descriptionMin: 80, descriptionMax: 5000, detailsMin: 3, files: 5, fileBytes: 10 * 1024 * 1024, payloadBytes: 100000 } as const;
