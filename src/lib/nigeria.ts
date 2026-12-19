export interface NigerianStateOption {
  state: string;
  cities: string[];
}

export const NIGERIA_LOCATIONS: NigerianStateOption[] = [
  {
    state: 'Lagos',
    cities: [
      'Ikeja',
      'Lekki',
      'Victoria Island',
      'Surulere',
      'Yaba',
      'Ajah',
      'Ikoyi',
      'Gbagada',
      'Ikorodu',
      'Festac',
      'Ogba',
      'Alimosho',
    ],
  },
  {
    state: 'Abuja (FCT)',
    cities: ['Wuse', 'Garki', 'Maitama', 'Gwarinpa', 'Kubwa', 'Jabi', 'Lugbe', 'Asokoro', 'Utako'],
  },
  {
    state: 'Rivers',
    cities: ['Port Harcourt', 'Obio-Akpor', 'GRA Phase 2', 'Eleme', 'Bonny'],
  },
  {
    state: 'Oyo',
    cities: ['Ibadan', 'Bodija', 'Akobo', 'Ogbomosho', 'Oyo Town'],
  },
  {
    state: 'Kano',
    cities: ['Kano Municipal', 'Nassarawa', 'Tarauni', 'Fagge', 'Wudil'],
  },
  {
    state: 'Ogun',
    cities: ['Abeokuta', 'Sango Ota', 'Mowe', 'Sagamu', 'Ijebu Ode'],
  },
  {
    state: 'Enugu',
    cities: ['Enugu North', 'Independence Layout', 'New Haven', 'Nsukka', 'Uwani'],
  },
  {
    state: 'Anambra',
    cities: ['Awka', 'Onitsha', 'Nnewi', 'Ekwulobia'],
  },
  {
    state: 'Delta',
    cities: ['Asaba', 'Warri', 'Effurun', 'Ughelli', 'Sapele'],
  },
  {
    state: 'Edo',
    cities: ['Benin City', 'GRA Benin', 'Ekpoma', 'Auchi'],
  },
  {
    state: 'Kaduna',
    cities: ['Kaduna North', 'Barnawa', 'Sabon Tasha', 'Zaria'],
  },
  {
    state: 'Abia',
    cities: ['Aba', 'Umuahia', 'Ohafia'],
  },
  {
    state: 'Akwa Ibom',
    cities: ['Uyo', 'Eket', 'Ikot Ekpene'],
  },
  {
    state: 'Cross River',
    cities: ['Calabar', 'Ikom', 'Ogoja'],
  },
  {
    state: 'Imo',
    cities: ['Owerri', 'Orlu', 'Okigwe'],
  },
  {
    state: 'Kwara',
    cities: ['Ilorin', 'Offa', 'Omu-Aran'],
  },
  {
    state: 'Osun',
    cities: ['Osogbo', 'Ile-Ife', 'Ilesa'],
  },
  {
    state: 'Ondo',
    cities: ['Akure', 'Ondo Town', 'Owo'],
  },
  {
    state: 'Plateau',
    cities: ['Jos', 'Bukuru', 'Pankshin'],
  },
  {
    state: 'Benue',
    cities: ['Makurdi', 'Gboko', 'Otukpo'],
  },
  {
    state: 'Adamawa',
    cities: ['Yola', 'Jimeta', 'Mubi'],
  },
  {
    state: 'Bauchi',
    cities: ['Bauchi', 'Azare'],
  },
  {
    state: 'Bayelsa',
    cities: ['Yenagoa', 'Ogbia'],
  },
  {
    state: 'Borno',
    cities: ['Maiduguri', 'Biu'],
  },
  {
    state: 'Ebonyi',
    cities: ['Abakaliki', 'Afikpo'],
  },
  {
    state: 'Ekiti',
    cities: ['Ado-Ekiti', 'Ikere-Ekiti'],
  },
  {
    state: 'Gombe',
    cities: ['Gombe', 'Kaltungo'],
  },
  {
    state: 'Jigawa',
    cities: ['Dutse', 'Hadejia'],
  },
  {
    state: 'Katsina',
    cities: ['Katsina', 'Funtua', 'Daura'],
  },
  {
    state: 'Kebbi',
    cities: ['Birnin Kebbi', 'Argungu'],
  },
  {
    state: 'Kogi',
    cities: ['Lokoja', 'Okene', 'Kabba'],
  },
  {
    state: 'Nasarawa',
    cities: ['Lafia', 'Karu', 'Keffi'],
  },
  {
    state: 'Niger',
    cities: ['Minna', 'Suleja', 'Bida'],
  },
  {
    state: 'Sokoto',
    cities: ['Sokoto', 'Tambuwal'],
  },
  {
    state: 'Taraba',
    cities: ['Jalingo', 'Wukari'],
  },
  {
    state: 'Yobe',
    cities: ['Damaturu', 'Potiskum'],
  },
  {
    state: 'Zamfara',
    cities: ['Gusau', 'Kaura Namoda'],
  },
];

export const ALL_STATES = NIGERIA_LOCATIONS.map((entry) => entry.state);

export function getCitiesForState(stateName: string): string[] {
  return NIGERIA_LOCATIONS.find((s) => s.state === stateName)?.cities ?? [];
}

/**
 * Normalizes Nigerian phone numbers into E.164 (+234XXXXXXXXXX) format.
 * Accepts: +2348031234567, 2348031234567, 08031234567, 8031234567, with spaces/dashes.
 */
export function normalizeNigerianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s()-]/g, '');
  if (/^\+234[789][01]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^234[789][01]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[789][01]\d{8}$/.test(cleaned)) {
    return `+234${cleaned.slice(1)}`;
  }
  if (/^[789][01]\d{8}$/.test(cleaned)) {
    return `+234${cleaned}`;
  }
  return null;
}

export function formatNigerianPhoneDisplay(e164: string | null | undefined): string {
  if (!e164) return '';
  if (/^\+234\d{10}$/.test(e164)) {
    return `+234 ${e164.slice(4, 7)} ${e164.slice(7, 10)} ${e164.slice(10)}`;
  }
  return e164;
}
