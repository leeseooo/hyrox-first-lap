// Upcoming HYROX races in South Korea and Asia-Pacific, copied from the official event pages
// on hyrox.com (Find My Race, then each event page). Names, venues and dates are as the pages
// state them; the time zone is the IANA zone of the venue's city. Youth-only events are left
// out. Check the pages again and bump VERIFIED_AT when the season list changes.
import { dateIn } from '../training/dates.js';

export const VERIFIED_AT = '2026-12-10';
export const FIND_MY_RACE = 'https://hyrox.com/find-my-race/';

const page = (slug) => `https://hyrox.com/event/${slug}/`;

export const RACES = [
  {
    id: 'incheon-2027',
    name: 'BYD HYROX Incheon',
    country: 'KR',
    city: 'Incheon',
    venue: 'Songdo Convensia Convention Center',
    start: '2027-05-13',
    end: '2027-05-16',
    timeZone: 'Asia/Seoul',
    url: page('hyrox-incheon'),
  },
  {
    id: 'melbourne-2026',
    name: 'BYD HYROX Melbourne',
    country: 'AU',
    city: 'Melbourne',
    venue: 'Melbourne Convention and Exhibition Centre',
    start: '2026-12-09',
    end: '2026-12-13',
    timeZone: 'Australia/Melbourne',
    url: page('hyrox-melbourne'),
  },
  {
    id: 'kuala-lumpur-2026',
    name: 'AirAsia HYROX Kuala Lumpur',
    country: 'MY',
    city: 'Kuala Lumpur',
    venue: 'Malaysia International Trade and Exhibition Centre (MITEC)',
    start: '2026-12-10',
    end: '2026-12-13',
    timeZone: 'Asia/Kuala_Lumpur',
    url: page('hyrox-kuala-lumpur'),
  },
  {
    id: 'hong-kong-2027',
    name: 'AIA HYROX Hong Kong',
    country: 'HK',
    city: 'Hong Kong',
    venue: 'Asiaworld-Expo',
    start: '2027-01-07',
    end: '2027-01-10',
    timeZone: 'Asia/Hong_Kong',
    url: page('hyrox-hong-kong'),
  },
  {
    id: 'noida-2027',
    name: 'Muscleblaze Hyrox Noida',
    country: 'IN',
    city: 'Greater Noida',
    venue: 'IEML (India Expo Mart)',
    start: '2027-01-16',
    end: '2027-01-17',
    timeZone: 'Asia/Kolkata',
    url: page('hyrox-noida'),
  },
  {
    id: 'osaka-2027',
    name: 'BYD HYROX Osaka',
    country: 'JP',
    city: 'Osaka',
    venue: 'INTEX Osaka',
    start: '2027-01-21',
    end: '2027-01-25',
    timeZone: 'Asia/Tokyo',
    url: page('byd-hyrox-osaka'),
  },
  {
    id: 'auckland-2027',
    name: 'BYD HYROX Auckland',
    country: 'NZ',
    city: 'Auckland',
    venue: 'Auckland Showgrounds',
    start: '2027-02-04',
    end: '2027-02-07',
    timeZone: 'Pacific/Auckland',
    url: page('hyrox-auckland'),
  },
  {
    id: 'bangkok-2027',
    name: 'BYD HYROX Bangkok',
    country: 'TH',
    city: 'Bangkok',
    venue: 'Bangkok International Trade & Exhibition Centre (BITEC)',
    start: '2027-02-11',
    end: '2027-02-14',
    timeZone: 'Asia/Bangkok',
    url: page('hyrox-bangkok'),
  },
  {
    id: 'hanoi-2027',
    name: 'AIA HYROX Hanoi',
    country: 'VN',
    city: 'Hanoi',
    venue: 'Vietnam Exposition Center',
    start: '2027-03-06',
    end: '2027-03-07',
    timeZone: 'Asia/Ho_Chi_Minh',
    url: page('hyrox-hanoi'),
  },
  {
    id: 'taipei-2027',
    name: 'HYROX Taipei',
    country: 'TW',
    city: 'Taipei',
    venue: 'Taipei Nangang Exhibition Centre, Hall 1',
    start: '2027-03-12',
    end: '2027-03-14',
    timeZone: 'Asia/Taipei',
    url: page('hyrox-taipei'),
  },
  {
    id: 'brisbane-2027',
    name: 'BYD HYROX Brisbane',
    country: 'AU',
    city: 'Brisbane',
    venue: 'Brisbane Convention & Exhibition Centre',
    start: '2027-03-31',
    end: '2027-04-05',
    timeZone: 'Australia/Brisbane',
    url: page('hyrox-brisbane'),
  },
  {
    id: 'nagoya-2027',
    name: 'JR Central HYROX Nagoya',
    country: 'JP',
    city: 'Nagoya',
    venue: 'Port Messe Nagoya Exhibition Hall',
    start: '2027-04-16',
    end: '2027-04-18',
    timeZone: 'Asia/Tokyo',
    url: page('hyrox-nagoya'),
  },
  {
    id: 'bengaluru-2027',
    name: 'Hyrox Bengaluru',
    country: 'IN',
    city: 'Bengaluru',
    venue: 'Bangalore International Exhibition Centre (BIEC) Hall 4',
    start: '2027-05-19',
    end: '2027-05-23',
    timeZone: 'Asia/Kolkata',
    url: page('hyrox-bengaluru'),
  },
  {
    id: 'world-championships-hong-kong-2027',
    name: 'PUMA HYROX World Championships Hong Kong',
    country: 'HK',
    city: 'Hong Kong',
    venue: 'Asiaworld-Expo',
    start: '2027-06-10',
    end: '2027-06-13',
    timeZone: 'Asia/Hong_Kong',
    url: page('puma-hyrox-world-championships-hong-kong'),
  },
];

export const HOME_COUNTRY = 'KR';

export const raceById = (id) => RACES.find((race) => race.id === id) ?? null;

// Every calendar day of the race, start to end.
export function raceDays(race) {
  const days = [];
  for (let day = race.start; day <= race.end;) {
    days.push(day);
    const [y, m, d] = day.split('-').map(Number);
    day = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  return days;
}

// Races not yet over in their own time zone, Korea first, then by start date.
export function upcomingRaces(now = new Date(), races = RACES) {
  return races
    .filter((race) => dateIn(race.timeZone, now) <= race.end)
    .sort(
      (a, b) =>
        (b.country === HOME_COUNTRY) - (a.country === HOME_COUNTRY) ||
        a.start.localeCompare(b.start),
    );
}
